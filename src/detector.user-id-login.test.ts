import { afterEach, beforeEach, expect, test, vi } from "vitest";

// A site that calls setUserId on login must not split one user's events across two IDs: purchases
// are attributed to earlier clicks and impressions by the same user ID.

beforeEach(() => {
  vi.useFakeTimers();
  document.cookie = "tsuid=anonymous-id";
  window.TS = { token: "token" };
});

afterEach(() => {
  vi.useRealTimers();
});

test("events before and after setUserId keep the existing user ID", async () => {
  const events: any[] = [];
  window.addEventListener("topsort", (e) => {
    events.push((e as any).detail);
  });
  document.body.innerHTML = `
    <div id="ad" data-ts-product="product-login" data-ts-resolved-bid="bid-login"></div>
  `;
  await import("./detector");

  window.TS.setUserId?.("customer-1");
  vi.advanceTimersByTime(1000);
  document.getElementById("ad")?.click();
  const purchase = document.createElement("div");
  purchase.dataset.tsAction = "purchase";
  purchase.dataset.tsItems = '[{"product":"product-login","price":"10","quantity":1}]';
  document.body.appendChild(purchase);
  await vi.advanceTimersByTimeAsync(0);

  expect(events.map((e) => e.type)).toEqual(["Render", "Impression", "Click", "Purchase"]);
  for (const event of events) {
    expect(event.uid).toBe("anonymous-id");
  }
  expect(window.TS.getUserId?.()).toBe("anonymous-id");
});
