import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

function tsuidValues(): string[] {
  return document.cookie
    .split(";")
    .map((c) => c.trim())
    .filter((c) => c.startsWith("tsuid="))
    .map((c) => c.slice("tsuid=".length));
}

function clearCookies(): void {
  for (const path of ["/", "/producto"]) {
    document.cookie = `tsuid=;max-age=0;path=${path}`;
  }
}

describe("tsuid cookie path", () => {
  beforeEach(() => {
    vi.resetModules();
    window.history.replaceState({}, "", "/producto/1000079-allegra");
    clearCookies();
    window.TS = { token: "token" };
  });

  afterEach(() => {
    window.history.replaceState({}, "", "/producto/1000079-allegra");
    clearCookies();
    window.history.replaceState({}, "", "/");
  });

  test("a new id created on a product page is visible on every page", async () => {
    await import("./detector");
    const userId = window.TS.getUserId?.();

    window.history.replaceState({}, "", "/carrito");

    expect(tsuidValues()).toEqual([userId]);
  });

  test("setUserId writes the cookie at the root path", async () => {
    await import("./detector");
    window.TS.setUserId?.("custom-id");

    window.history.replaceState({}, "", "/carrito");

    expect(tsuidValues()).toEqual(["custom-id"]);
  });

  test("moves a cookie scoped to the page folder to the root path", async () => {
    document.cookie = "tsuid=old-id;max-age=31536000";
    window.history.replaceState({}, "", "/carrito");
    expect(tsuidValues()).toEqual([]);
    window.history.replaceState({}, "", "/producto/1000079-allegra");

    await import("./detector");
    expect(window.TS.getUserId?.()).toBe("old-id");

    expect(tsuidValues()).toEqual(["old-id"]);
    window.history.replaceState({}, "", "/carrito");
    expect(tsuidValues()).toEqual(["old-id"]);
  });

  test("keeps a single cookie when both a scoped and a root cookie exist", async () => {
    document.cookie = "tsuid=root-id;max-age=31536000;path=/";
    document.cookie = "tsuid=scoped-id;max-age=31536000";
    expect(tsuidValues()).toHaveLength(2);

    await import("./detector");
    const userId = window.TS.getUserId?.();

    expect(tsuidValues()).toEqual([userId]);
    window.history.replaceState({}, "", "/carrito");
    expect(tsuidValues()).toEqual([userId]);
  });

  test("resetUserId replaces the root cookie", async () => {
    await import("./detector");
    const userId = window.TS.getUserId?.();
    const newUserId = window.TS.resetUserId?.();

    expect(newUserId).not.toBe(userId);
    window.history.replaceState({}, "", "/carrito");
    expect(tsuidValues()).toEqual([newUserId]);
  });
});
