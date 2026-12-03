import { expect, test } from "vitest";
import { isMobileDevice, isRendered, meetsViewableRatio } from "./visibility";

function render(html: string): HTMLElement {
  document.body.innerHTML = html;
  return document.getElementById("target") as HTMLElement;
}

test("a plain element in the document is rendered", () => {
  expect(isRendered(render(`<div id="target"></div>`))).toBe(true);
});

test("display:none on the element itself is not rendered", () => {
  expect(isRendered(render(`<div id="target" style="display:none"></div>`))).toBe(false);
});

test("display:none on an ancestor is not rendered", () => {
  expect(isRendered(render(`<div style="display:none"><div id="target"></div></div>`))).toBe(false);
});

test("visibility:hidden on an ancestor is not rendered", () => {
  expect(isRendered(render(`<div style="visibility:hidden"><div id="target"></div></div>`))).toBe(
    false,
  );
});

test("visibility:collapse on an ancestor is not rendered", () => {
  expect(isRendered(render(`<div style="visibility:collapse"><div id="target"></div></div>`))).toBe(
    false,
  );
});

test("opacity:0 on an ancestor is not rendered", () => {
  expect(isRendered(render(`<div style="opacity:0"><div id="target"></div></div>`))).toBe(false);
});

test("an unset opacity is not treated as transparent", () => {
  // jsdom < 29 resolves an unset opacity to "" and jsdom >= 29 to "1"; neither must be
  // read as fully transparent.
  const el = render(`<div id="target"></div>`);
  expect(["", "1"]).toContain(getComputedStyle(el).opacity);
  expect(isRendered(el)).toBe(true);
});

test("a non-zero opacity is rendered", () => {
  expect(isRendered(render(`<div style="opacity:0.01"><div id="target"></div></div>`))).toBe(true);
});

test("prefers Element.checkVisibility when the engine provides it", () => {
  const el = render(`<div id="target"></div>`);
  const calls: unknown[] = [];
  (el as unknown as { checkVisibility: (opts?: unknown) => boolean }).checkVisibility = (opts) => {
    calls.push(opts);
    return false;
  };

  // Nothing in the computed styles says hidden, so a `false` here can only have
  // come from checkVisibility.
  expect(isRendered(el)).toBe(false);
  expect(calls).toHaveLength(1);
});

test("passes the legacy option spellings alongside the standard ones", () => {
  // Chrome/Edge 105-120 and Firefox 106-121 have checkVisibility but only accept
  // checkOpacity/checkVisibilityCSS. Sending the standard names alone there falls
  // back to the defaults (all false), so only display:none would be caught and a
  // visibility:hidden banner would be reported as visible.
  const el = render(`<div id="target"></div>`);
  let received: Record<string, boolean> | undefined;
  (el as unknown as { checkVisibility: (opts?: unknown) => boolean }).checkVisibility = (opts) => {
    received = opts as Record<string, boolean>;
    return true;
  };

  isRendered(el);

  expect(received).toEqual({
    contentVisibilityAuto: true,
    opacityProperty: true,
    visibilityProperty: true,
    checkOpacity: true,
    checkVisibilityCSS: true,
  });
});

function nav(fields: {
  userAgent: string;
  maxTouchPoints?: number;
  userAgentData?: { mobile: boolean };
}): Navigator {
  return { maxTouchPoints: 0, ...fields } as unknown as Navigator;
}

const UA = {
  desktopChrome:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  macSafari:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  androidPhone:
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  androidTablet:
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  linuxDesktop:
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  iPhone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
};

test("desktop browsers are not mobile", () => {
  expect(isMobileDevice(nav({ userAgent: UA.desktopChrome }))).toBe(false);
  expect(isMobileDevice(nav({ userAgent: UA.macSafari }))).toBe(false);
  expect(isMobileDevice(nav({ userAgent: UA.linuxDesktop }))).toBe(false);
});

test("phones are mobile", () => {
  expect(isMobileDevice(nav({ userAgent: UA.androidPhone }))).toBe(true);
  expect(isMobileDevice(nav({ userAgent: UA.iPhone }))).toBe(true);
});

test("an Android tablet is mobile even when userAgentData says it is not", () => {
  const tablet = nav({ userAgent: UA.androidTablet, userAgentData: { mobile: false } });
  expect(isMobileDevice(tablet)).toBe(true);
});

test("an iPad sending a Mac user agent is mobile", () => {
  expect(isMobileDevice(nav({ userAgent: UA.macSafari, maxTouchPoints: 5 }))).toBe(true);
});

test("an Android tablet in desktop-site mode is mobile", () => {
  // Chrome on large Android tablets requests the desktop site by default and
  // then sends a Linux (X11) user agent with userAgentData.mobile false.
  const tablet = {
    userAgent: UA.linuxDesktop,
    userAgentData: { mobile: false },
    maxTouchPoints: 5,
  };
  expect(isMobileDevice(nav(tablet))).toBe(true);
});

test("userAgentData.mobile marks a device as mobile", () => {
  const device = nav({ userAgent: UA.desktopChrome, userAgentData: { mobile: true } });
  expect(isMobileDevice(device)).toBe(true);
});

function entry(ratio: number, width: number, height: number): IntersectionObserverEntry {
  return {
    isIntersecting: ratio > 0,
    intersectionRatio: ratio,
    boundingClientRect: { width, height },
  } as IntersectionObserverEntry;
}

test("50% visible is viewable at any size", () => {
  expect(meetsViewableRatio(entry(0.5, 300, 250), false)).toBe(true);
  expect(meetsViewableRatio(entry(0.5, 300, 250), true)).toBe(true);
});

test("a desktop ad of exactly 242,500 px² is viewable at 30%", () => {
  expect(meetsViewableRatio(entry(0.3, 970, 250), false)).toBe(true);
});

test("a desktop ad just under 242,500 px² needs 50%", () => {
  expect(meetsViewableRatio(entry(0.49, 970, 249), false)).toBe(false);
});

test("a large ad on mobile needs 50%", () => {
  expect(meetsViewableRatio(entry(0.49, 970, 250), true)).toBe(false);
});

test("below 30% is never viewable", () => {
  expect(meetsViewableRatio(entry(0.29, 2000, 2000), false)).toBe(false);
});

test("a ratio at or above 30% that is not intersecting is not viewable", () => {
  const notIntersecting = { ...entry(0.4, 970, 250), isIntersecting: false };
  expect(meetsViewableRatio(notIntersecting as IntersectionObserverEntry, false)).toBe(false);
});
