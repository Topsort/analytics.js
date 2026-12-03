import { afterAll, beforeAll, expect, test, vi } from "vitest";

/**
 * On desktop, an ad of 242,500 CSS px² or more (e.g. 970x250) counts as viewable
 * at 30% in view instead of 50% (MRC large-ad rule). jsdom's user agent is a
 * desktop one, so the large-ad rule applies here; the mobile side is covered by
 * the `isMobileDevice` and `meetsViewableRatio` unit tests in visibility.test.ts.
 */

const DWELL_MS = 1000;

class MockIntersectionObserver {
  static current: MockIntersectionObserver | undefined;
  callback: IntersectionObserverCallback;
  observed = new Set<Element>();

  constructor(callback: IntersectionObserverCallback) {
    this.callback = callback;
    MockIntersectionObserver.current = this;
  }

  observe(el: Element): void {
    this.observed.add(el);
  }
  unobserve(el: Element): void {
    this.observed.delete(el);
  }
  disconnect(): void {
    this.observed.clear();
  }
  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }

  emit(entries: IntersectionObserverEntry[]): void {
    this.callback(entries, this as unknown as IntersectionObserver);
  }
}

const LARGE = { width: 970, height: 250 };
const SMALL = { width: 300, height: 250 };

function entry(
  target: Element,
  ratio: number,
  size: { width: number; height: number },
): IntersectionObserverEntry {
  return {
    target,
    intersectionRatio: ratio,
    isIntersecting: ratio > 0,
    boundingClientRect: size as DOMRectReadOnly,
  } as IntersectionObserverEntry;
}

const events: any[] = [];
let io: MockIntersectionObserver;

const impressionsFor = (product: string) =>
  events.filter((e) => e.type === "Impression" && e.product === product);

function node(product: string): HTMLElement {
  const el = document.querySelector<HTMLElement>(`[data-ts-product="${product}"]`);
  if (!el) throw new Error(`missing node ${product}`);
  return el;
}

/** jsdom lays nothing out, so set the box the detector reads when the dwell ends. */
function resize(el: HTMLElement, size: { width: number; height: number }): void {
  el.getBoundingClientRect = () => size as DOMRect;
}

beforeAll(async () => {
  window.TS = { token: "token" };
  (globalThis as any).IntersectionObserver = MockIntersectionObserver;
  (window as any).IntersectionObserver = MockIntersectionObserver;

  window.addEventListener("topsort", (e) => {
    events.push((e as any).detail);
  });

  document.body.innerHTML = `
    <div data-ts-product="large-at-30"></div>
    <div data-ts-product="small-at-30"></div>
    <div data-ts-product="large-drops-below-30"></div>
    <div data-ts-product="grows-to-large"></div>
    <div data-ts-product="shrinks-mid-dwell"></div>
  `;

  vi.useFakeTimers();
  await import("./detector");

  const current = MockIntersectionObserver.current;
  if (!current) {
    throw new Error("detector did not create an IntersectionObserver");
  }
  io = current;
});

afterAll(() => {
  vi.useRealTimers();
});

test("a large desktop ad 30% in view reports an impression after the dwell", () => {
  resize(node("large-at-30"), LARGE);
  io.emit([entry(node("large-at-30"), 0.3, LARGE)]);

  vi.advanceTimersByTime(DWELL_MS - 1);
  expect(impressionsFor("large-at-30")).toHaveLength(0);

  vi.advanceTimersByTime(1);
  expect(impressionsFor("large-at-30")).toHaveLength(1);
});

test("a small ad 30% in view does not report an impression", () => {
  io.emit([entry(node("small-at-30"), 0.35, SMALL)]);
  vi.advanceTimersByTime(DWELL_MS * 2);

  expect(impressionsFor("small-at-30")).toHaveLength(0);
});

test("a large ad that drops below 30% mid dwell does not report an impression", () => {
  const el = node("large-drops-below-30");
  io.emit([entry(el, 0.4, LARGE)]);
  vi.advanceTimersByTime(500);
  io.emit([entry(el, 0.29, LARGE)]);
  vi.advanceTimersByTime(DWELL_MS * 2);

  expect(impressionsFor("large-drops-below-30")).toHaveLength(0);
});

test("the size is checked again on each callback", () => {
  const el = node("grows-to-large");
  // Small at 40%: not viewable.
  io.emit([entry(el, 0.4, SMALL)]);
  vi.advanceTimersByTime(DWELL_MS * 2);
  expect(impressionsFor("grows-to-large")).toHaveLength(0);

  // The next callback reports it at the large-ad size: now viewable at 40%.
  resize(el, LARGE);
  io.emit([entry(el, 0.4, LARGE)]);
  vi.advanceTimersByTime(DWELL_MS);
  expect(impressionsFor("grows-to-large")).toHaveLength(1);
});

test("a large ad that shrinks below the large-ad size mid dwell does not report", () => {
  const el = node("shrinks-mid-dwell");
  resize(el, LARGE);
  io.emit([entry(el, 0.4, LARGE)]);
  vi.advanceTimersByTime(500);

  // 970x240 is under 242,500 px². The ratio stays between 30% and 50%, so no
  // callback arrives; the size is checked again when the dwell ends.
  resize(el, { width: 970, height: 240 });
  vi.advanceTimersByTime(DWELL_MS * 2);
  expect(impressionsFor("shrinks-mid-dwell")).toHaveLength(0);

  // Reaching 50% later still reports it.
  io.emit([entry(el, 0.5, { width: 970, height: 240 })]);
  vi.advanceTimersByTime(DWELL_MS);
  expect(impressionsFor("shrinks-mid-dwell")).toHaveLength(1);
});
