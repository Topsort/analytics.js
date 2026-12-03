import { afterEach, describe, expect, test, vi } from "vitest";
import { BidStore, LocalStorageStore, MemoryStore } from "./store";

describe("LocalStorageStore", () => {
  test("get/set", () => {
    const s = new LocalStorageStore<number>("foo");
    s.set([3, 1, 4]);
    expect(s.get()).toEqual([3, 1, 4]);
  });

  test("stores are independent", () => {
    const s1 = new LocalStorageStore<number>("foo");
    const s2 = new LocalStorageStore<number>("bar");
    s1.set([3, 1, 4]);
    expect(s2.get()).toEqual([]);
  });

  test("data is persistent", () => {
    const s1 = new LocalStorageStore<number>("foo");
    s1.set([3, 1, 4]);
    const s2 = new LocalStorageStore<number>("foo");
    expect(s2.get()).toEqual([3, 1, 4]);
  });
});

describe("MemoryStore", () => {
  test("get/set", () => {
    const s = new MemoryStore<number>();
    s.set([3, 1, 4]);
    expect(s.get()).toEqual([3, 1, 4]);
  });

  test("stores are independent", () => {
    const s1 = new MemoryStore<number>();
    const s2 = new MemoryStore<number>();
    s1.set([3, 1, 4]);
    expect(s2.get()).toEqual([]);
  });
});

describe("BidStore", () => {
  afterEach(() => {
    vi.useRealTimers();
    window.sessionStorage.clear();
  });

  test("returns the bid until it expires", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const s = new BidStore("bid", 1000);
    expect(s.get()).toBeUndefined();
    s.set("b1");
    vi.advanceTimersByTime(1000);
    expect(s.get()).toBe("b1");
    vi.advanceTimersByTime(1);
    expect(s.get()).toBeUndefined();
  });

  test("treats a bid stored without a timestamp as expired", () => {
    window.sessionStorage.setItem("bid", "legacy-bid");
    expect(new BidStore("bid", 1000).get()).toBeUndefined();
  });

  test("keeps the bare bid under the key, for older versions and the banners SDK", () => {
    new BidStore("bid", 1000).set("b1");
    expect(window.sessionStorage.getItem("bid")).toBe("b1");
  });

  test("reads a bid stored by another instance", () => {
    new BidStore("bid", 1000).set("b1");
    expect(new BidStore("bid", 1000).get()).toBe("b1");
  });

  test("treats a bid overwritten by an older version as expired", () => {
    new BidStore("bid", 1000).set("b1");
    // An older version writes only the bare bid and leaves the time of the previous one.
    window.sessionStorage.setItem("bid", "b2");
    expect(new BidStore("bid", 1000).get()).toBeUndefined();
  });

  test("does not fall back to its own bid after another writer replaces it", () => {
    const s = new BidStore("bid", 1000);
    s.set("b1");
    window.sessionStorage.setItem("bid", "b2");
    expect(s.get()).toBeUndefined();
  });

  test("returns the fresh bid when the storage write fails", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const s = new BidStore("bid", 1000);
    s.set("old");
    vi.advanceTimersByTime(10);
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    s.set("new");
    setItem.mockRestore();
    expect(s.get()).toBe("new");
  });
});
