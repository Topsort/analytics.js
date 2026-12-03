/**
 * `IntersectionObserver` is purely geometric: it treats `visibility:hidden` and
 * `opacity:0` elements as visible as long as their box overlaps the viewport, and
 * only respects `display:none`. Markup preloaded into a hidden container — a
 * mega-menu revealed on hover, say — would otherwise record an impression for a
 * banner the shopper never saw.
 */
export function isRendered(el: HTMLElement): boolean {
  const check = (el as unknown as { checkVisibility?: (opts?: unknown) => boolean })
    .checkVisibility;
  if (typeof check === "function") {
    return check.call(el, {
      contentVisibilityAuto: true,
      opacityProperty: true,
      visibilityProperty: true,
      // Chrome/Edge 105-120 and Firefox 106-121 shipped checkVisibility before
      // these options were renamed, and silently ignore the two names above —
      // which would report a visibility:hidden element as visible. Unknown
      // dictionary members are ignored, so passing both spellings is safe.
      checkOpacity: true,
      checkVisibilityCSS: true,
    });
  }
  let node: HTMLElement | null = el;
  while (node) {
    const style = getComputedStyle(node);
    // An unset opacity resolves to "" in some engines, which is not transparent.
    if (
      style.display === "none" ||
      style.visibility === "hidden" ||
      style.visibility === "collapse" ||
      style.opacity === "0"
    ) {
      return false;
    }
    node = node.parentElement;
  }
  return true;
}

// MRC viewability: at least 50% of the ad in view, or 30% for desktop ads of
// 242,500 CSS px² or more (e.g. 970x250). The 2016 MRC mobile guideline keeps
// 50% for every ad size, so the large-ad rule applies on desktop only.
export const VIEWABLE_RATIO = 0.5;
export const LARGE_AD_VIEWABLE_RATIO = 0.3;
export const LARGE_AD_MIN_AREA = 242_500;

/**
 * Whether the device is a phone or tablet. Chrome on Android tablets reports
 * `userAgentData.mobile` as false, and in desktop-site mode sends a Linux (X11)
 * user agent, while iPadOS sends a Mac one, so the user agent string and touch
 * points are checked as well. A Linux touchscreen laptop then counts as mobile,
 * which only applies the stricter 50% rule.
 */
export function isMobileDevice(nav: Navigator = navigator): boolean {
  const ua = nav.userAgent;
  return (
    (nav as any).userAgentData?.mobile === true ||
    /Android|Mobi|iPad/i.test(ua) ||
    (/Mac|X11/.test(ua) && nav.maxTouchPoints > 1)
  );
}

/** Whether a box of this size is a large ad under the MRC desktop rule. */
export function isLargeAd(box: { width: number; height: number }): boolean {
  return box.width * box.height >= LARGE_AD_MIN_AREA;
}

/**
 * Whether an `IntersectionObserver` entry meets the MRC viewability ratio.
 * The size is the element's rendered box in CSS pixels, transforms included,
 * so it is re-evaluated on every callback.
 */
export function meetsViewableRatio(entry: IntersectionObserverEntry, mobile: boolean): boolean {
  if (!entry.isIntersecting || entry.intersectionRatio < LARGE_AD_VIEWABLE_RATIO) {
    return false;
  }
  if (entry.intersectionRatio >= VIEWABLE_RATIO) {
    return true;
  }
  return !mobile && isLargeAd(entry.boundingClientRect);
}
