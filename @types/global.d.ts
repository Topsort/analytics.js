export {};

declare global {
  interface Window {
    TS: {
      token?: string;
      url?: string;
      cookieName?: string;
      getUserId?: () => string;
      resetUserId?: () => string;
      setUserId?: (id: string) => void;
      loaded?: boolean;
      gatedImpressions?: boolean;
      offsiteClicks?: boolean;
      getLandingProductId?: (landingUrl: URL) => string | number | undefined;
      onEventsDiscarded?: (reason: "INVALID_EVENT" | "INVALID_ITEM", count: number) => void;
    };
    testId?: string;
    MozMutationObserver: MutationObserver;
    WebKitMutationObserver: MutationObserver;
  }
}
