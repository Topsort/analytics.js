import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

// A page in a folder on a subdomain, where the old cookie scoping split one shopper into many ids.
const PAGE_URL = "https://shop.example.com/checkout/cart";
const { jsdom } = globalThis as unknown as { jsdom: { reconfigure(o: { url: string }): void } };
jsdom.reconfigure({ url: PAGE_URL });

const cookieDescriptor = Object.getOwnPropertyDescriptor(Document.prototype, "cookie");
let writes: string[] = [];

function clearCookies(): void {
  for (const pair of document.cookie.split(";")) {
    const name = pair.split("=")[0]?.trim();
    if (!name) continue;
    for (const attrs of [
      "",
      ";path=/",
      ";path=/;domain=example.com",
      ";path=/;domain=shop.example.com",
    ]) {
      cookieDescriptor?.set?.call(document, `${name}=;max-age=0${attrs}`);
    }
  }
}

function countCookie(name: string): number {
  return document.cookie.split(";").filter((pair) => pair.trim().startsWith(`${name}=`)).length;
}

async function loadDetector(config: Window["TS"]): Promise<void> {
  window.TS = { token: "token", ...config };
  vi.resetModules();
  await import("./detector");
}

beforeEach(() => {
  writes = [];
  Object.defineProperty(document, "cookie", {
    configurable: true,
    get: () => cookieDescriptor?.get?.call(document),
    set: (value: string) => {
      writes.push(value);
      cookieDescriptor?.set?.call(document, value);
    },
  });
});

afterEach(() => {
  clearCookies();
});

describe("user id cookie scope", () => {
  test("writes a new id site-wide on the top-level domain", async () => {
    await loadDetector({});
    const id = window.TS.getUserId?.();

    expect(writes).toContain(`tsuid=${id};max-age=31536000;path=/;SameSite=Lax;domain=example.com`);
    // The broadest candidate is accepted on the first try, and the probe is removed.
    const probes = writes.filter((w) => w.startsWith("_ts_probe="));
    expect(probes).toHaveLength(2);
    expect(probes[0]).toMatch(/^_ts_probe=\w+;path=\/;domain=example\.com$/);
    expect(probes[1]).toBe(`${probes[0]};max-age=0`);
    expect(countCookie("_ts_probe")).toBe(0);
  });

  test("skips a public suffix the browser rejects", async () => {
    jsdom.reconfigure({ url: "https://shop.site.co.uk/checkout/cart" });
    try {
      await loadDetector({});
      const id = window.TS.getUserId?.();

      expect(writes.some((w) => /^_ts_probe=\w+;path=\/;domain=co\.uk$/.test(w))).toBe(true);
      expect(writes).toContain(
        `tsuid=${id};max-age=31536000;path=/;SameSite=Lax;domain=site.co.uk`,
      );
    } finally {
      jsdom.reconfigure({ url: PAGE_URL });
    }
  });

  test("uses window.TS.cookieDomain without probing", async () => {
    await loadDetector({ cookieDomain: "shop.example.com" });
    const id = window.TS.getUserId?.();

    expect(writes.some((w) => w.startsWith("_ts_probe="))).toBe(false);
    expect(writes).toContain(
      `tsuid=${id};max-age=31536000;path=/;SameSite=Lax;domain=shop.example.com`,
    );
  });

  test("migrates a legacy folder cookie to the site-wide cookie", async () => {
    // What older versions wrote: no path (defaults to /checkout) and no domain.
    cookieDescriptor?.set?.call(document, "tsuid=legacy-id;max-age=31536000");

    await loadDetector({});

    expect(writes).toContain("tsuid=;max-age=0;path=/");
    expect(writes).toContain("tsuid=;max-age=0;path=/checkout");
    expect(writes).toContain(
      "tsuid=legacy-id;max-age=31536000;path=/;SameSite=Lax;domain=example.com",
    );
    expect(countCookie("tsuid")).toBe(1);
    expect(window.TS.getUserId?.()).toBe("legacy-id");
  });

  test("resetUserId expires the cookie named by cookieName on the same path and domain", async () => {
    await loadDetector({ cookieName: "custom_uid" });
    const id = window.TS.getUserId?.();
    writes = [];

    const newId = window.TS.resetUserId?.();

    expect(writes).toContain("custom_uid=;max-age=0;path=/;SameSite=Lax;domain=example.com");
    expect(writes.some((w) => w.startsWith("tsuid="))).toBe(false);
    expect(newId).not.toBe(id);
    expect(countCookie("custom_uid")).toBe(1);
    expect(document.cookie).toContain(`custom_uid=${newId}`);
  });

  test("expires a legacy cookie from an ancestor folder, so resetUserId creates a new id", async () => {
    // Written by an older version on /checkout/list, then read from a deeper page.
    jsdom.reconfigure({ url: "https://shop.example.com/checkout/cart/item" });
    try {
      cookieDescriptor?.set?.call(document, "tsuid=legacy-id;max-age=31536000;path=/checkout");

      await loadDetector({});

      expect(writes).toContain("tsuid=;max-age=0;path=/checkout");
      expect(writes).toContain("tsuid=;max-age=0;path=/checkout/cart");
      expect(countCookie("tsuid")).toBe(1);
      expect(window.TS.getUserId?.()).toBe("legacy-id");

      const newId = window.TS.resetUserId?.();

      expect(newId).not.toBe("legacy-id");
      expect(countCookie("tsuid")).toBe(1);
      expect(document.cookie).toContain(`tsuid=${newId}`);
    } finally {
      jsdom.reconfigure({ url: PAGE_URL });
    }
  });

  test("writes a host-only cookie when cookieDomain does not cover the host", async () => {
    // A tag scoped to a sibling host must not write a site-wide cookie that would reach that host.
    await loadDetector({ cookieDomain: "www.example.com" });
    const id = window.TS.getUserId?.();

    expect(writes.some((w) => w.startsWith("_ts_probe="))).toBe(false);
    expect(writes.some((w) => w.includes("domain="))).toBe(false);
    expect(writes).toContain(`tsuid=${id};max-age=31536000;path=/;SameSite=Lax`);
    expect(countCookie("tsuid")).toBe(1);
  });

  test("accepts a cookieDomain with a leading dot", async () => {
    await loadDetector({ cookieDomain: ".example.com" });
    const id = window.TS.getUserId?.();

    expect(writes).toContain(`tsuid=${id};max-age=31536000;path=/;SameSite=Lax;domain=example.com`);
  });

  test("lowercases a cookieDomain written with capitals", async () => {
    await loadDetector({ cookieDomain: " Example.COM " });
    const id = window.TS.getUserId?.();

    expect(writes).toContain(`tsuid=${id};max-age=31536000;path=/;SameSite=Lax;domain=example.com`);
  });

  test("leaves the cookie untouched when the page supplies getUserId", async () => {
    cookieDescriptor?.set?.call(document, "tsuid=merchant-cookie;max-age=31536000;path=/");

    await loadDetector({ getUserId: () => "merchant-id" });

    expect(writes.some((w) => w.startsWith("tsuid="))).toBe(false);
    expect(document.cookie).toContain("tsuid=merchant-cookie");
    expect(window.TS.getUserId?.()).toBe("merchant-id");
  });

  test("does not touch a site cookie that shares the old probe name", async () => {
    cookieDescriptor?.set?.call(document, "_tsp=1;path=/");

    await loadDetector({});
    window.TS.getUserId?.();

    expect(writes.some((w) => w.startsWith("_tsp="))).toBe(false);
    expect(document.cookie).toContain("_tsp=1");
  });
});
