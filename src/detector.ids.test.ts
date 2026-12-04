import { beforeEach, describe, expect, test, vi } from "vitest";

describe("check ids api", () => {
  beforeEach(async () => {
    window.TS = {
      token: "token",
    };
    vi.resetModules();
    await import("./detector");
  });

  test("generate id", () => {
    expect(window.TS.getUserId?.()).toMatch(/./);
  });

  test("reset id", () => {
    const userId = window.TS.getUserId?.();
    window.TS.resetUserId?.();
    const newUserId = window.TS.getUserId?.();
    expect(newUserId).not.toEqual(userId);
    expect(newUserId).toMatch(/./);
  });

  test("set custom id when the browser has none", () => {
    document.cookie = "tsuid=; max-age=0";
    window.TS.setUserId?.("customId");
    expect(window.TS.getUserId?.()).toBe("customId");
  });

  test("set custom id keeps an existing id", () => {
    document.cookie = "tsuid=existingId";
    window.TS.setUserId?.("customId");
    expect(window.TS.getUserId?.()).toBe("existingId");
  });

  test("reads id from cookie correctly", () => {
    document.cookie = "foo=bar";
    document.cookie = "tsuid=customId";
    expect(window.TS.getUserId?.()).toBe("customId");
  });
});
