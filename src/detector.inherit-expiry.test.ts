import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const MINUTE = 60 * 1000;

describe("inherited bid expiry", () => {
  const clicks: any[] = [];

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T10:00:00Z"));
    window.TS = { token: "token" };
    window.addEventListener("topsort", (e) => {
      if ((e as any).detail.type === "Click") {
        clicks.push((e as any).detail);
      }
    });
    document.body.innerHTML = `
      <div id="banner" data-ts-resolved-bid="banner-bid"></div>
      <div id="p1" data-ts-product="p1" data-ts-resolved-bid="inherit"></div>
      <div id="p2" data-ts-product="p2" data-ts-resolved-bid="inherit"></div>
      <div id="p3" data-ts-product="p3" data-ts-resolved-bid="inherit"></div>
    `;
    await import("./detector");
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test("sends inherited clicks only within 30 minutes of the last sponsored click", () => {
    const click = (id: string) => document.getElementById(id)?.click();

    // No sponsored click yet: nothing to inherit, so nothing is sent.
    click("p1");
    expect(clicks).toHaveLength(0);

    click("banner");
    vi.advanceTimersByTime(20 * MINUTE);
    // Within the window: inherits the banner bid. This click must not restart the window.
    click("p2");
    vi.advanceTimersByTime(11 * MINUTE);
    // 31 minutes after the banner click: expired.
    click("p3");

    expect(clicks).toMatchObject([
      { bid: "banner-bid", product: undefined },
      { bid: "banner-bid", additionalProduct: "p2" },
    ]);
  });
});
