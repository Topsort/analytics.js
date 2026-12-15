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

  test("keeps the root cookie when both a scoped and a root cookie exist", async () => {
    document.cookie = "tsuid=root-id;max-age=31536000;path=/";
    document.cookie = "tsuid=scoped-id;max-age=31536000";
    expect(tsuidValues()).toHaveLength(2);

    await import("./detector");
    expect(window.TS.getUserId?.()).toBe("root-id");

    expect(tsuidValues()).toEqual(["root-id"]);
    window.history.replaceState({}, "", "/carrito");
    expect(tsuidValues()).toEqual(["root-id"]);
  });

  test("renews an existing root cookie with the same id", async () => {
    document.cookie = "tsuid=root-id;max-age=31536000;path=/";
    const cookie = Object.getOwnPropertyDescriptor(Document.prototype, "cookie");
    const writes: string[] = [];
    const set = vi.spyOn(document, "cookie", "set").mockImplementation((value: string) => {
      writes.push(value);
      cookie?.set?.call(document, value);
    });

    await import("./detector");
    expect(window.TS.getUserId?.()).toBe("root-id");
    set.mockRestore();

    const idWrites = writes.filter((w) => !w.startsWith("tsuid=;"));
    expect(idWrites).toEqual(["tsuid=root-id;max-age=31536000;path=/"]);
    expect(tsuidValues()).toEqual(["root-id"]);
  });

  test("moves a cookie scoped to a folder higher up than the page folder", async () => {
    window.history.replaceState({}, "", "/producto/x");
    document.cookie = "tsuid=old-id;max-age=31536000";
    window.history.replaceState({}, "", "/producto/salud/123");

    await import("./detector");
    expect(window.TS.getUserId?.()).toBe("old-id");

    expect(tsuidValues()).toEqual(["old-id"]);
    window.history.replaceState({}, "", "/carrito");
    expect(tsuidValues()).toEqual(["old-id"]);
  });

  test("moves a scoped cookie when the page path equals the cookie folder", async () => {
    document.cookie = "tsuid=root-id;max-age=31536000;path=/";
    document.cookie = "tsuid=scoped-id;max-age=31536000";
    window.history.replaceState({}, "", "/producto");
    expect(tsuidValues()).toEqual(["scoped-id", "root-id"]);

    await import("./detector");
    expect(window.TS.getUserId?.()).toBe("root-id");

    expect(tsuidValues()).toEqual(["root-id"]);
  });

  test("keeps the root cookie on the home page", async () => {
    document.cookie = "tsuid=root-id;max-age=31536000;path=/";
    window.history.replaceState({}, "", "/");

    await import("./detector");
    expect(window.TS.getUserId?.()).toBe("root-id");

    expect(tsuidValues()).toEqual(["root-id"]);
  });

  test("setUserId over a scoped cookie survives the next page load", async () => {
    document.cookie = "tsuid=old-id;max-age=31536000";

    await import("./detector");
    window.TS.setUserId?.("custom-id");
    expect(tsuidValues()).toEqual(["custom-id"]);

    vi.resetModules();
    window.TS = { token: "token" };
    await import("./detector");
    expect(window.TS.getUserId?.()).toBe("custom-id");
  });

  test("resetUserId replaces a cookie with a custom name", async () => {
    window.TS = { token: "token", cookieName: "myid" };
    await import("./detector");
    const userId = window.TS.getUserId?.();
    const newUserId = window.TS.resetUserId?.();

    expect(newUserId).not.toBe(userId);
    expect(document.cookie).toContain(`myid=${newUserId}`);
    expect(document.cookie).not.toContain(`myid=${userId}`);
    document.cookie = "myid=;max-age=0;path=/";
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
