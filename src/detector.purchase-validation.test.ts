import { expect, test, vi } from "vitest";

test("invalid purchase items are left out and reported", async () => {
  const discards: [string, number][] = [];
  window.TS = {
    token: "token",
    onEventsDiscarded: (reason, count) => {
      discards.push([reason, count]);
      // A failing callback must not break detection.
      if (discards.length === 1) throw new Error("listener failure");
    },
  };
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const events: any[] = [];
  window.addEventListener("topsort", (e) => {
    events.push((e as any).detail);
  });
  document.body.innerHTML = `
    <div data-ts-action="purchase" data-ts-items='[{"product":'></div>
    <div data-ts-product="product-after-broken-json" data-ts-resolved-bid="bid-1"></div>
    <div data-ts-action="purchase" data-ts-items='[
      {"product":"paid", "price": 10, "quantity": 1},
      {"product":"gift", "price": 0, "quantity": 1},
      {"product":"no-price", "quantity": 1},
      {"product":"negative-price", "price": -5, "quantity": 1},
      {"product":"fractional-quantity", "price": 10, "quantity": 1.5},
      {"product":"", "price": 10, "quantity": 1},
      {"product":"numeric-strings", "price": "23.99", "quantity": "2"},
      {"product": 123, "price": 5, "quantity": 1},
      {"product":"no-quantity", "price": 5},
      {"product": 12345678901234567890, "price": 5, "quantity": 1},
      {"product":"infinite-price", "price": 1e400, "quantity": 1},
      {"product":"infinite-string-price", "price": "Infinity", "quantity": 1}
    ]'></div>
    <div data-ts-action="purchase" data-ts-items='[{"price": 5, "quantity": 1}]'></div>
    <div id="all-invalid" data-ts-action="purchase" data-ts-items='[{"product":"no-price", "quantity": 1}]'></div>
    <div data-ts-action="purchase" data-ts-items='[{"product":"gift-only", "price": 0, "quantity": 1}]'></div>
    <div data-ts-action="purchase" data-ts-items='[]'></div>
  `;
  await import("./detector");

  expect(events.map((e) => e.type)).toEqual(["Render", "Purchase"]);
  expect(events[0].product).toBe("product-after-broken-json");
  expect(events[1].items).toEqual([
    { product: "paid", price: 10, quantity: 1 },
    { product: "numeric-strings", price: 23.99, quantity: 2 },
    { product: "123", price: 5, quantity: 1 },
    { product: "no-quantity", price: 5 },
  ]);
  expect("quantity" in events[1].items[3]).toBe(false);
  expect(discards).toEqual([
    ["INVALID_EVENT", 1],
    ["INVALID_ITEM", 7],
    ["INVALID_EVENT", 1],
    ["INVALID_EVENT", 1],
    ["INVALID_EVENT", 1],
    ["INVALID_EVENT", 1],
  ]);
  const warnings = warn.mock.calls.map((args) => String(args[0]));
  expect(warnings.some((w) => w.includes("data-ts-items is not a JSON array"))).toBe(true);
  expect(warnings.some((w) => w.includes("(no-price): price"))).toBe(true);
  expect(warnings.some((w) => w.includes("gift"))).toBe(false);
  expect(warnings.some((w) => w.includes("items[0]: product"))).toBe(true);
  expect(warnings.some((w) => w.includes("(12345678901234567000): product"))).toBe(true);
  expect(warnings.some((w) => w.includes("(infinite-string-price): price"))).toBe(true);

  // Re-setting the same value must not report the same purchase again.
  const allInvalid = document.getElementById("all-invalid") as HTMLElement;
  allInvalid.dataset.tsItems = allInvalid.dataset.tsItems as string;
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(discards).toHaveLength(6);
});
