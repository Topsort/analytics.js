import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const reportEventMock = vi.fn();

vi.mock("@topsort/sdk", () => ({
  TopsortClient: class {
    reportEvent = reportEventMock;
  },
}));

const LANDING_URL =
  "/producto/1000079-allegra-fexofenadina?utm_source=openai&utm_medium=paid&utm_campaign=c1&utm_content=a1&click_id=opp-123&externalCampaignId=ts-campaign-1";

const LANDED_AT = Date.parse("2026-12-01T11:59:55Z");

function productIdFromPath(url: URL): string | undefined {
  return url.pathname.match(/^\/producto\/(\d+)/)?.[1];
}

function sentClicks(): Array<Record<string, unknown>> {
  return reportEventMock.mock.calls
    .map(([payload]) => payload as { clicks?: Array<Record<string, unknown>> })
    .flatMap((payload) => payload.clicks ?? []);
}

async function loadDetector() {
  await import("./detector");
  await vi.advanceTimersByTimeAsync(0);
}

describe("offsite landing clicks", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T12:00:00Z"));
    vi.spyOn(performance, "timeOrigin", "get").mockReturnValue(LANDED_AT);
    reportEventMock.mockReset();
    reportEventMock.mockResolvedValue({ retry: false });
    localStorage.clear();
    document.body.innerHTML = "";
    window.history.replaceState({}, "", LANDING_URL);
    window.TS = {
      token: "token",
      offsiteClicks: true,
      getUserId: () => "user-1",
      getLandingProductId: productIdFromPath,
    };
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    window.history.replaceState({}, "", "/");
  });

  test("sends an offsite click for the landing product", async () => {
    const events: unknown[] = [];
    document.addEventListener("topsort", (e) => events.push((e as CustomEvent).detail));

    await loadDetector();

    expect(sentClicks()).toStrictEqual([
      {
        entity: { type: "product", id: "1000079" },
        occurredAt: "2026-12-01T11:59:55.000Z",
        opaqueUserId: "user-1",
        id: "openai-opp-123",
        channel: "offsite",
        externalCampaignId: "ts-campaign-1",
        dspMetadata: { oppref: "opp-123" },
      },
    ]);
    expect(events).toMatchObject([{ type: "Click", channel: "offsite", id: "openai-opp-123" }]);
  });

  test("uses the document's landing URL when the library loads after a route change", async () => {
    vi.spyOn(performance, "getEntriesByType").mockReturnValue([
      { name: `https://www.farmatodo.com.co${LANDING_URL}` } as PerformanceEntry,
    ]);
    window.history.replaceState({}, "", "/carrito");

    await loadDetector();

    expect(sentClicks()).toMatchObject([
      {
        entity: { id: "1000079" },
        occurredAt: "2026-12-01T11:59:55.000Z",
        id: "openai-opp-123",
      },
    ]);
  });

  test("does nothing unless offsiteClicks is enabled", async () => {
    window.TS.offsiteClicks = undefined;

    await loadDetector();
    await vi.advanceTimersByTimeAsync(11000);

    expect(sentClicks()).toHaveLength(0);
  });

  test("waits for the product id and keeps the landing time", async () => {
    let product: string | undefined;
    window.TS.getLandingProductId = () => product;

    await loadDetector();
    expect(sentClicks()).toHaveLength(0);

    product = "1000079";
    await vi.advanceTimersByTimeAsync(2000);

    expect(sentClicks()).toMatchObject([
      { entity: { id: "1000079" }, occurredAt: "2026-12-01T11:59:55.000Z" },
    ]);
  });

  test("gives up when the product id never arrives", async () => {
    let product: string | undefined;
    window.TS.getLandingProductId = () => product;

    await loadDetector();
    await vi.advanceTimersByTimeAsync(11000);
    product = "1000079";
    await vi.advanceTimersByTimeAsync(1000);

    expect(sentClicks()).toHaveLength(0);
  });

  test("survives a throwing getLandingProductId", async () => {
    window.TS.getLandingProductId = () => {
      throw new Error("boom");
    };

    await loadDetector();
    await vi.advanceTimersByTimeAsync(11000);

    expect(sentClicks()).toHaveLength(0);
  });

  test("sends a numeric product id as a string", async () => {
    window.TS.getLandingProductId = () => 1000079;

    await loadDetector();

    expect(sentClicks()).toMatchObject([{ entity: { type: "product", id: "1000079" } }]);
  });

  test("treats a blank or non-id product value as not ready", async () => {
    let product: unknown = "  ";
    (window.TS as Record<string, unknown>).getLandingProductId = () => product;

    await loadDetector();
    product = { id: 1 };
    await vi.advanceTimersByTimeAsync(500);
    expect(sentClicks()).toHaveLength(0);

    product = " 1000079 ";
    await vi.advanceTimersByTimeAsync(500);
    expect(sentClicks()).toMatchObject([{ entity: { id: "1000079" } }]);
  });

  test("waits for getUserId and does not claim the landing before it is ready", async () => {
    let uid: string | undefined;
    window.TS.getUserId = () => {
      if (uid === undefined) {
        throw new Error("user not ready");
      }
      return uid;
    };

    await loadDetector();
    expect(sentClicks()).toHaveLength(0);
    expect(localStorage.getItem("ts-o")).toBeNull();

    uid = "";
    await vi.advanceTimersByTimeAsync(500);
    expect(sentClicks()).toHaveLength(0);
    expect(localStorage.getItem("ts-o")).toBeNull();

    uid = "user-2";
    await vi.advanceTimersByTimeAsync(500);
    expect(sentClicks()).toMatchObject([{ opaqueUserId: "user-2", id: "openai-opp-123" }]);
  });

  test("retries on reload a landing that timed out without a user id", async () => {
    window.TS.getUserId = () => "";

    await loadDetector();
    await vi.advanceTimersByTimeAsync(11000);
    expect(sentClicks()).toHaveLength(0);

    vi.resetModules();
    window.TS = {
      token: "token",
      offsiteClicks: true,
      getUserId: () => "user-1",
      getLandingProductId: productIdFromPath,
    };
    await loadDetector();

    expect(sentClicks()).toMatchObject([{ opaqueUserId: "user-1" }]);
  });

  test("does not send the same landing again after a reload", async () => {
    await loadDetector();
    expect(sentClicks()).toHaveLength(1);

    vi.resetModules();
    window.TS = {
      token: "token",
      offsiteClicks: true,
      getUserId: () => "user-1",
      getLandingProductId: productIdFromPath,
    };
    await loadDetector();

    expect(sentClicks()).toHaveLength(1);
  });

  test("ignores a landing without externalCampaignId", async () => {
    window.history.replaceState({}, "", "/producto/1000079?utm_source=openai&click_id=opp-123");

    await loadDetector();

    expect(sentClicks()).toHaveLength(0);
  });
});
