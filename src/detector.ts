import {
  type Click,
  type Config,
  type Entity,
  TopsortClient,
  type Event as TopsortEvent,
} from "@topsort/sdk";
import { version } from "../package.json";
import { claimLanding, type OffsiteLanding, parseOffsiteLanding } from "./offsite";
import { type ProcessorResult, Queue } from "./queue";
import { truncateSet } from "./set";
import { BidStore } from "./store";
import {
  isLargeAd,
  isMobileDevice,
  isRendered,
  LARGE_AD_VIEWABLE_RATIO,
  meetsViewableRatio,
  VIEWABLE_RATIO,
} from "./visibility";

const MAX_EVENTS_SIZE = 2500;
// Minimum continuous time (ms) an element must stay viewable (see
// `meetsViewableRatio`) before it counts as a viewable impression (IAB/MRC standard).
const IMPRESSION_DWELL_MS = 1000;
// How often to re-check elements that are in the viewport but not yet painted.
const REVEAL_POLL_INTERVAL_MS = 200;
// Evaluated once: the device class does not change during a page view.
const IS_MOBILE = isMobileDevice();
let seenEvents = new Set<string>();
const bidStore = new BidStore("ts-b");

/**
 * Generate an id.
 *
 * In modern browsers this will be a UUID, otherwise if createObjectUrl is not available it will
 * just be a random number;
 */
function generateId(): string {
  try {
    return window.URL.createObjectURL?.(new Blob()).split("/").pop() || `${Math.random()}`;
  } catch {
    return `${Math.random()}`;
  }
}

let globalUserId: string | undefined;

function getUserId(): string {
  if (globalUserId) {
    return globalUserId;
  }
  const userId = getUserIdCookie();
  if (userId) {
    // Earlier versions wrote the cookie without a path, so the browser scoped it to the
    // folder of the first page visited (e.g. /producto) and other pages got a different id.
    // The root cookie's id wins, and a scoped cookie with no root cookie behind it moves to
    // the root path. The same id is written back on every load because Safari caps cookies
    // written from scripts at 7 days from the last write.
    expireFolderCookies();
    const id = getUserIdCookie() || userId;
    setUserIdCookie(id);
    return id;
  }
  const newUserId = generateId();
  setUserIdCookie(newUserId);
  return newUserId;
}

function setUserIdCookie(id: string): void {
  const cookieName = window.TS.cookieName || "tsuid";
  globalUserId = id;
  expireFolderCookies();
  document.cookie = `${cookieName}=${id};max-age=31536000;path=/`;
}

function resetUserId(): string {
  globalUserId = undefined;
  expireFolderCookies();
  document.cookie = `${window.TS.cookieName || "tsuid"}=;max-age=0;path=/`;
  return getUserId();
}

// Expires the user ID cookie on every path this page matches except the root, e.g.
// /producto and /producto/123 for /producto/123, where a cookie written without a path may live.
function expireFolderCookies(): void {
  const cookieName = window.TS.cookieName || "tsuid";
  const segments = window.location.pathname.split("/").slice(1);
  for (let i = 1; i <= segments.length; i++) {
    const path = `/${segments.slice(0, i).join("/")}`;
    if (path !== "/") {
      document.cookie = `${cookieName}=;max-age=0;path=${path}`;
    }
  }
}

window.TS.setUserId = setUserIdCookie;
if (typeof window.TS.getUserId !== "function") {
  window.TS.getUserId = getUserId;
}
window.TS.resetUserId = resetUserId;
// Lets @topsort/banners know a bid can go into the DOM as soon as its auction
// resolves, because visibility is gated here.
window.TS.gatedImpressions = true;

// Based on https://stackoverflow.com/a/25490531/1413687
function getUserIdCookie(): string | undefined {
  const cookieName = window.TS.cookieName || "tsuid";
  const regex = new RegExp(`(^|;)\\s*${cookieName}\\s*=\\s*([^;]+)`);
  return regex.exec(document.cookie)?.pop();
}

function getApiPayload(event: ProductEvent): TopsortEvent {
  const eventType = event.type;
  const placement = {
    path: event.page,
  };
  let entity: Entity | undefined;
  if (event.product) {
    entity = {
      type: "product",
      id: event.product,
    };
  }
  let additionalAttribution: Entity | undefined;
  if (event.additionalProduct) {
    additionalAttribution = {
      type: "product",
      id: event.additionalProduct,
    };
  }
  const t = new Date(event.t).toISOString();
  switch (eventType) {
    case "Click": {
      // `dspMetadata` is not in the SDK's Click type yet, but the SDK sends the payload as is.
      // Offsite clicks leave out `placement`, whose path would carry the ad's query string.
      const click: Click & { dspMetadata?: Record<string, string> } = event.channel
        ? {
            entity,
            occurredAt: t,
            opaqueUserId: event.uid,
            id: event.id,
            channel: event.channel,
            externalCampaignId: event.externalCampaignId,
            dspMetadata: event.dspMetadata,
          }
        : {
            resolvedBidId: event.bid,
            entity,
            additionalAttribution,
            placement,
            occurredAt: t,
            opaqueUserId: event.uid,
            id: event.id,
          };
      return { clicks: [click] };
    }
    case "Impression":
      return {
        impressions: [
          {
            resolvedBidId: event.bid,
            entity,
            additionalAttribution,
            placement,
            occurredAt: t,
            opaqueUserId: event.uid,
            id: event.id,
          },
        ],
      };
    case "Purchase":
      return {
        purchases: [
          {
            occurredAt: t,
            opaqueUserId: event.uid,
            items: (event.items || []).map((e) => {
              // Optional, needed for halo attribution. The API takes a string, so numbers are
              // converted and any other type, or an empty value, is left out.
              const raw: unknown = e.vendorId;
              const vendorId =
                typeof raw === "string" ? raw.trim() : typeof raw === "number" ? String(raw) : "";
              return {
                productId: e.product,
                // The SDK types it as required, but the API takes a missing quantity as 1.
                quantity: e.quantity as number,
                unitPrice: e.price,
                ...(vendorId ? { vendorId } : {}),
              };
            }),
            id: event.id,
          },
        ],
      };
    case "Render":
      // Render events only exist for sponsored ads, so a Render ProductEvent is only ever
      // created (in processChild) when event.bid is a concrete resolvedBidId.
      return {
        renders: [
          {
            resolvedBidId: event.bid as string,
            placement,
            occurredAt: t,
            opaqueUserId: event.uid,
            id: event.id,
          },
        ],
      };
  }
}

// TODO: batch requests. Unfortunately at the moment only the impressions are batchable.
async function processor(data: ProductEvent[]): Promise<ProcessorResult> {
  if (!window.TS.token) {
    return { done: new Set(), retry: new Set(), pause: true };
  }
  const r: ProcessorResult = {
    done: new Set(),
    retry: new Set(),
  };
  const promises = [];
  const config: Config = {
    apiKey: window.TS.token,
    host: window.TS.url,
    userAgent: `ts.js/${version}`,
  };
  const topsortClient = new TopsortClient(config);
  for (const entry of data) {
    promises.push(
      topsortClient
        .reportEvent(getApiPayload(entry))
        .then((result) => {
          const q = result.retry ? r.retry : r.done;
          q.add(entry.id);
        })
        .catch(() => {
          r.done.add(entry.id);
        }),
    );
  }
  await Promise.all(promises);
  return r;
}

const queue = new Queue(processor);

export type EventType = "Click" | "Purchase" | "Impression" | "Render";

interface Purchase {
  product: string;
  quantity?: number;
  price: number;
  vendorId?: string;
}

interface ProductEvent {
  type: EventType;
  product?: string;
  additionalProduct?: string;
  bid?: string;
  t: number;
  page: string;
  id: string;
  uid: string;
  items?: Purchase[];
  channel?: "offsite";
  externalCampaignId?: string;
  dspMetadata?: Record<string, string>;
}

// Records an event key, returning false when it was already seen.
function markSeen(id: string): boolean {
  if (seenEvents.has(id)) {
    return false;
  }
  seenEvents.add(id);
  seenEvents = truncateSet(seenEvents, MAX_EVENTS_SIZE);
  return true;
}

function logEvent(info: ProductEvent, node: Node): boolean {
  if (!markSeen(getId(info))) {
    return false;
  }
  queue.append(info);

  // Raise a custom event, so that clients can trigger their own logic.
  // One concrete use of this is for testing purposes.
  const event = new CustomEvent("topsort", { bubbles: true, detail: info });
  node.dispatchEvent(event);
  return true;
}

function getId(event: ProductEvent): string {
  const items = JSON.stringify(event.items || []);
  return [event.page, event.type, event.product ?? event.additionalProduct, event.bid, items].join(
    "-",
  );
}

function getPage(): string {
  const location = window.location;
  const hash = location.hash;
  // This is to support HashRouter from either ReactRouter or VueRouter.
  if (hash[1] === "/") return hash;
  return `${location.pathname}${location.search}`;
}

function getEventUserId(): string {
  return typeof window.TS.getUserId === "function" ? window.TS.getUserId() : getUserId();
}

function getEvent(type: EventType, node: HTMLElement): ProductEvent {
  // An empty attribute value is treated as absent, e.g. an organic product
  // whose template renders data-ts-resolved-bid="".
  let product = node.dataset.tsProduct || undefined;
  let bid = node.dataset.tsResolvedBid || undefined;
  let additionalProduct: string | undefined;
  if (bid === "inherit" && product && (type === "Click" || type === "Impression")) {
    bid = bidStore.get();
    additionalProduct = product;
    product = undefined;
  }
  const event: ProductEvent = {
    type,
    product,
    additionalProduct,
    bid,
    t: Date.now(),
    page: getPage(),
    id: generateId(),
    uid: getEventUserId(),
  };
  return event;
}

type DiscardReason = "INVALID_EVENT" | "INVALID_ITEM";

function reportDiscard(reason: DiscardReason, count: number, problems: string[]): void {
  console.warn(`[Topsort] Purchase ${reason}: ${problems.join("; ")}`);
  try {
    window.TS.onEventsDiscarded?.(reason, count);
  } catch (error) {
    console.warn(error);
  }
}

// A finite number, or a string holding one; anything else is NaN. Infinity would be sent as null.
function num(value: unknown): number {
  const n = typeof value === "number" || (typeof value === "string" && value.trim()) ? +value : NaN;
  return Number.isFinite(n) ? n : NaN;
}

// The field of a purchase item that breaks the API's rules, if any. The API rejects the whole
// purchase for one such item. A price of 0 (a gift) passes here; the caller leaves it out. The
// quantity is optional: the API takes a missing one as 1. A numeric product beyond the safe
// integer range was already rounded by JSON.parse, so it would be sent as another product.
function invalidField(item: any): string | undefined {
  if (!(Number.isSafeInteger(item?.product) || item?.product?.trim?.())) {
    return "product";
  }
  if (!(num(item.price) >= 0)) {
    return "price";
  }
  if (item.quantity == null) {
    return undefined;
  }
  const quantity = num(item.quantity);
  return Number.isInteger(quantity) && quantity >= 1 ? undefined : "quantity";
}

// The item in the types the API decodes: it rejects the whole purchase for a string price or
// quantity, or a numeric product ID.
function toApiItem(item: any): Purchase {
  const { quantity, ...rest } = item;
  return {
    ...rest,
    product: String(item.product),
    price: num(item.price),
    ...(quantity == null ? {} : { quantity: num(quantity) }),
  };
}

// Sends what can be sent of a purchase. Invalid items are left out and reported, gifts are left
// out silently, and a purchase with nothing left is not sent, since the API would reject it.
function logPurchase(node: HTMLElement): void {
  const event = getEvent("Purchase", node);
  const raw = node.dataset.tsItems || "[]";
  const items: Purchase[] = [];
  const problems: string[] = [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {}
  if (Array.isArray(parsed)) {
    parsed.forEach((item, index) => {
      const field = invalidField(item);
      if (field) {
        const product = item?.product == null ? "" : ` (${item.product})`;
        problems.push(`items[${index}]${product}: ${field}`);
      } else if (num(item.price) > 0) {
        items.push(toApiItem(item));
      }
    });
  } else {
    problems.push("data-ts-items is not a JSON array");
  }
  if (items.length) {
    event.items = items;
    if (logEvent(event, node) && problems.length) {
      reportDiscard("INVALID_ITEM", problems.length, problems);
    }
  } else if (markSeen(`${event.page}-Purchase-invalid-${raw}`)) {
    reportDiscard("INVALID_EVENT", 1, problems.length ? problems : ["no item has a price above 0"]);
  }
}

function interactionHandler(event: Event): void {
  if (!(event.currentTarget instanceof HTMLElement)) {
    return;
  }
  const container = event.currentTarget.closest(PRODUCT_SELECTOR);
  if (container && container instanceof HTMLElement) {
    const interactionEvent = getEvent("Click", container);
    logEvent(interactionEvent, container);
    if (interactionEvent.bid) {
      bidStore.set(interactionEvent.bid);
    }
  }
}

// Elements in the viewport but not yet painted, e.g. a menu hidden with
// `visibility`/`opacity`. Revealing those changes no geometry, so no observer
// callback arrives and they have to be polled instead. `display:none` elements
// have no box, so revealing them does change geometry.
const awaitingReveal = new Set<HTMLElement>();
let revealTimer: ReturnType<typeof setInterval> | undefined;

// Pending dwell timers, keyed by the observed node. A timer is started once a
// node is both viewable and painted, and cleared if it
// leaves the threshold before IMPRESSION_DWELL_MS elapses.
const dwellTimers = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();
// Nodes that are currently dwelling. Tracked in an enumerable Set alongside
// `dwellTimers` so the Page Visibility handler below can cancel and later
// restart every pending timer.
const pendingDwellNodes = new Set<HTMLElement>();
// Nodes whose last callback was viewable only under the large-ad rule (30% to
// 50% in view). A resize inside that band fires no callback, so the size is
// checked again when the dwell ends.
const largeAdOnly = new WeakSet<HTMLElement>();

function stopRevealPoll(): void {
  if (revealTimer !== undefined) {
    clearInterval(revealTimer);
    revealTimer = undefined;
  }
}

function unwatchReveal(node: HTMLElement): void {
  awaitingReveal.delete(node);
  if (awaitingReveal.size === 0) {
    stopRevealPoll();
  }
}

function startRevealPoll(): void {
  if (revealTimer !== undefined) {
    return;
  }
  revealTimer = setInterval(() => {
    for (const node of awaitingReveal) {
      if (!node.isConnected) {
        awaitingReveal.delete(node);
        continue;
      }
      if (isRendered(node)) {
        unwatchReveal(node);
        pendingDwellNodes.add(node);
        startDwell(node);
      }
    }
    if (awaitingReveal.size === 0) {
      stopRevealPoll();
    }
  }, REVEAL_POLL_INTERVAL_MS);
}

/** Starts the viewable-impression dwell once `node` is both in view and painted, deferring until painted. */
function reportWhenVisible(node: HTMLElement): void {
  if (isRendered(node)) {
    pendingDwellNodes.add(node);
    startDwell(node);
    return;
  }
  awaitingReveal.add(node);
  startRevealPoll();
}

const intersectionObserver = window.IntersectionObserver
  ? new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const node = entry.target;
          if (!(node instanceof HTMLElement)) {
            continue;
          }
          // `isIntersecting` alone can be true below the configured threshold in
          // some engines, so gate on the ratio as well.
          if (meetsViewableRatio(entry, IS_MOBILE)) {
            largeAdOnly[entry.intersectionRatio < VIEWABLE_RATIO ? "add" : "delete"](node);
            reportWhenVisible(node);
          } else {
            // Left the threshold before the dwell completed, or went
            // off-screen before ever painting — cancel the pending impression
            // (a quick scroll-past shouldn't count) and stop polling for paint.
            // If it's revealed/scrolled back into view later, the observer
            // re-fires.
            unwatchReveal(node);
            pendingDwellNodes.delete(node);
            clearDwellTimer(node);
          }
        }
      },
      {
        // Both ratios, so a callback arrives at 30% for large desktop ads
        // and at 50% for everything else.
        threshold: [LARGE_AD_VIEWABLE_RATIO, VIEWABLE_RATIO],
      },
    )
  : undefined;

// Start a node's dwell timer, unless it is already counting (repeated
// intersecting callbacks must not restart it) or the tab is hidden (the ad is
// not viewable then — see the `visibilitychange` handler below).
function startDwell(node: HTMLElement): void {
  if (document.hidden || dwellTimers.has(node)) {
    return;
  }
  const timer = setTimeout(() => {
    dwellTimers.delete(node);
    pendingDwellNodes.delete(node);
    if (largeAdOnly.has(node) && !isLargeAd(node.getBoundingClientRect())) {
      return;
    }
    logEvent(getEvent("Impression", node), node);
    intersectionObserver?.unobserve(node);
  }, IMPRESSION_DWELL_MS);
  dwellTimers.set(node, timer);
}

// Cancel a node's pending dwell timer, if any, without forgetting that it is
// still viewable — used both when a node drops below the threshold and when the
// tab is hidden.
function clearDwellTimer(node: HTMLElement): void {
  const timer = dwellTimers.get(node);
  if (timer !== undefined) {
    clearTimeout(timer);
    dwellTimers.delete(node);
  }
}

// IAB/MRC viewability requires the ad to be in view for the continuous second,
// and a backgrounded/hidden tab is not viewable. So pause the dwell while the
// tab is hidden: cancel the running timers (a hide breaks continuity). Partial
// time accrued before hiding does not carry over.
if (intersectionObserver) {
  document.addEventListener("visibilitychange", () => {
    for (const node of pendingDwellNodes) {
      if (document.hidden) {
        clearDwellTimer(node);
      } else if (!node.isConnected) {
        // Removed from the DOM while the tab was hidden — a background tab
        // won't reliably deliver the observer callback that would otherwise
        // clean this up, so drop it here instead of resuming a dwell for a
        // node that can no longer be seen.
        pendingDwellNodes.delete(node);
      } else {
        // Do NOT just restart the timer here: `IntersectionObserver`
        // callbacks are paused while the document is hidden, so nothing has
        // confirmed the node is still >= threshold visible — the page may
        // have scrolled or reflowed while backgrounded. Re-observing forces
        // the browser to deliver a fresh callback with its current geometry,
        // and the ordinary intersecting/not-intersecting branches above
        // decide from there whether to resume the dwell.
        pendingDwellNodes.delete(node);
        intersectionObserver.unobserve(node);
        intersectionObserver.observe(node);
      }
    }
  });
}

// An empty value means the template rendered the attribute without a product,
// action, items or bid; such elements are not products.
const PRODUCT_SELECTOR = [
  '[data-ts-product]:not([data-ts-product=""])',
  '[data-ts-action]:not([data-ts-action=""])',
  '[data-ts-items]:not([data-ts-items=""])',
  '[data-ts-resolved-bid]:not([data-ts-resolved-bid=""])',
].join(",");

function addClickHandler(node: HTMLElement) {
  const clickables = node.querySelectorAll("[data-ts-clickable]");
  const elements = clickables.length === 0 ? [node] : Array.from(clickables);
  for (const e of elements) {
    e.addEventListener("click", interactionHandler);
  }
}

function processChild(node: HTMLElement) {
  // Attribute mutations re-process the node; it may no longer be a product.
  // Drop any tracking already in flight so a pending dwell or reveal poll
  // cannot report an impression for it.
  if (!node.matches(PRODUCT_SELECTOR)) {
    unwatchReveal(node);
    pendingDwellNodes.delete(node);
    clearDwellTimer(node);
    intersectionObserver?.unobserve(node);
    return;
  }
  if (!isPurchase(node)) {
    // Renders are reported as soon as a sponsored ad is inserted into the page,
    // regardless of visibility — unlike impressions, which wait for paint + dwell.
    // "inherit" isn't a real ad on this page (it just carries banner-click
    // attribution to an organic product), so it never counts as a render.
    const resolvedBid = node.dataset.tsResolvedBid;
    if (resolvedBid && resolvedBid !== "inherit") {
      logEvent(getEvent("Render", node), node);
    }
    if (intersectionObserver) {
      intersectionObserver.observe(node);
    } else {
      // No IntersectionObserver: viewport gating is unavailable, but the paint
      // check still applies.
      reportWhenVisible(node);
    }
    addClickHandler(node);
  } else {
    logPurchase(node);
  }
}

function checkChildren(node: Element | Document) {
  const matchedNodes = node.querySelectorAll(PRODUCT_SELECTOR);
  for (let i = 0; i < matchedNodes.length; i++) {
    const node = matchedNodes[i];
    if (!(node instanceof HTMLElement)) {
      continue;
    }
    processChild(node);
  }
}

function isPurchase(node: HTMLElement): boolean {
  return node.dataset.tsAction === "purchase";
}

function mutationCallback(mutationsList: MutationRecord[]) {
  for (const mutation of mutationsList) {
    if (mutation.type === "childList") {
      // Here we could just do a mutation.target.querySelectorAll, but that could also bring the
      // nodes we have already seen before. Instead we just check the added nodes.
      const newParents = new Set<HTMLElement>();
      for (let i = 0; i < mutation.addedNodes.length; i++) {
        const newNode = mutation.addedNodes[i];
        if (newNode?.nodeType === Node.ELEMENT_NODE) {
          const parent = newNode.parentElement;
          if (parent && !newParents.has(parent)) {
            newParents.add(parent);
          }
        }
        for (const node of newParents) {
          checkChildren(node);
        }
      }
    } else if (mutation.type === "attributes") {
      if (!(mutation.target instanceof HTMLElement)) {
        continue;
      }
      processChild(mutation.target);
    }
  }
}

/**
 * The URL the document was loaded with. Storefronts often load this library late, after a client
 * side router may have rewritten the URL or moved to another route.
 */
function getLandingUrl(): URL | undefined {
  try {
    const navigation = window.performance?.getEntriesByType?.("navigation")[0];
    return new URL(navigation?.name || window.location.href);
  } catch {
    return undefined;
  }
}

const landingUrl = window.TS.offsiteClicks ? getLandingUrl() : undefined;
const landing = landingUrl && parseOffsiteLanding(landingUrl.search);
// Navigation start, so the click keeps the landing time even when this script loads later.
const landedAt = Math.round(window.performance?.timeOrigin || Date.now());
const loadedAt = Date.now();
const LANDING_PRODUCT_POLL_MS = 250;
const LANDING_PRODUCT_TIMEOUT_MS = 10000;

/**
 * Calls a merchant callback that may run before the page is ready. The API takes string ids, so
 * numbers are converted, and a throw, any other type or an empty value counts as not ready.
 */
function readId(get: () => unknown): string | undefined {
  try {
    const raw = get();
    const id =
      typeof raw === "string" ? raw.trim() : Number.isFinite(raw) ? String(raw) : undefined;
    return id || undefined;
  } catch {
    return undefined;
  }
}

/** Queues the offsite click once the page knows its product and user, waiting while it renders. */
function reportOffsiteLanding(landing: OffsiteLanding, url: URL): void {
  const product = readId(() => window.TS.getLandingProductId?.(url));
  const uid = product && readId(getEventUserId);
  if (!product || !uid) {
    if (Date.now() - loadedAt < LANDING_PRODUCT_TIMEOUT_MS) {
      setTimeout(() => reportOffsiteLanding(landing, url), LANDING_PRODUCT_POLL_MS);
    }
    return;
  }
  // Claimed only once the click can be built, so a landing that was not queued is retried on reload.
  if (!claimLanding(landing.id)) {
    return;
  }
  const info: ProductEvent = {
    type: "Click",
    product,
    t: landedAt,
    page: `${url.pathname}${url.search}`,
    id: landing.id,
    uid,
    channel: "offsite",
    externalCampaignId: landing.externalCampaignId,
    dspMetadata: landing.dspMetadata,
  };
  queue.append(info);
  document.dispatchEvent(new CustomEvent("topsort", { bubbles: true, detail: info }));
}

function watchForToken(): void {
  // NOTE: This setter is installed on the *current* window.TS object reference.
  // If the user replaces the entire object (window.TS = { token: "abc" }) the setter
  // is lost and the queue will never be drained. Users must assign to the property
  // directly: window.TS.token = "abc".
  const ts = window.TS;
  let token: string | undefined;
  Object.defineProperty(ts, "token", {
    get(): string | undefined {
      return token;
    },
    set(value: string) {
      token = value;
      if (value) {
        queue.drain();
      }
    },
    configurable: true,
  });
  console.warn(
    "[Topsort] No API token found. Events will be queued until window.TS.token is set. " +
      "Use property assignment (window.TS.token = '<token>'), not object replacement " +
      "(window.TS = { token: '<token>' }), or the queue will not be drained.",
  );
}

function start() {
  if (window.TS?.loaded) {
    return;
  }
  window.TS.loaded = true;
  checkChildren(document);
  const MutationObserverImpl =
    window.MutationObserver || window.WebKitMutationObserver || window.MozMutationObserver;
  const mutationObserver = new MutationObserverImpl(mutationCallback);
  mutationObserver.observe(document, {
    attributes: true,
    childList: true,
    subtree: true,
    attributeFilter: ["data-ts-product", "data-ts-action", "data-ts-items", "data-ts-resolved-bid"],
  });
  if (!window.TS.token) {
    watchForToken();
  } else {
    // Send events a previous page stored but could not send before it unloaded.
    queue.drain();
  }
  if (landing && landingUrl) {
    reportOffsiteLanding(landing, landingUrl);
  }
}

if (/complete|interactive|loaded/.test(document.readyState)) {
  start();
} else {
  window.addEventListener("DOMContentLoaded", start);
}
