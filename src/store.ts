export interface Store<T> {
  get(): T[];
  set(value: T[]): void;
}

export class MemoryStore<T> implements Store<T> {
  private _data: T[];
  constructor() {
    this._data = [];
  }
  get(): T[] {
    return this._data;
  }
  set(data: T[]): void {
    this._data = data;
  }
}

export class LocalStorageStore<T> implements Store<T> {
  private _key: string;
  private _storage: Storage;
  constructor(key: string) {
    this._key = key;
    this._storage = window.localStorage;
  }
  get(): T[] {
    const data = this._storage.getItem(this._key);
    return data ? JSON.parse(data) : [];
  }
  set(data: T[]): void {
    this._storage.setItem(this._key, JSON.stringify(data));
  }
}

interface StoredBid {
  bid: string;
  t: number;
}

/**
 * Keeps the last clicked bid for `data-ts-resolved-bid="inherit"`. A bid older than `ttlMs` is
 * ignored, so an ad clicked long ago does not get credit for what the user sees now.
 */
export class BidStore {
  private _key: string;
  private _ttlMs: number;
  private _storage: Storage;
  private _bid: StoredBid | undefined;
  constructor(key: string, ttlMs: number) {
    this._key = key;
    this._ttlMs = ttlMs;
    this._storage = window.sessionStorage;
    this._bid = undefined;
  }
  get(): string | undefined {
    let stored = this._bid;
    try {
      stored = parseStoredBid(this._storage.getItem(this._key));
    } catch (_error) {}
    if (!stored || Date.now() - stored.t > this._ttlMs) {
      return undefined;
    }
    return stored.bid;
  }
  set(bid: string): void {
    this._bid = { bid, t: Date.now() };
    try {
      this._storage.setItem(this._key, JSON.stringify(this._bid));
    } catch (_error) {}
  }
}

// Older versions stored the bare bid with no timestamp. Those values cannot be aged, so they are
// treated as expired.
function parseStoredBid(raw: string | null): StoredBid | undefined {
  if (!raw) {
    return undefined;
  }
  try {
    const value = JSON.parse(raw);
    if (typeof value?.bid === "string" && typeof value?.t === "number") {
      return value;
    }
  } catch (_error) {}
  return undefined;
}
