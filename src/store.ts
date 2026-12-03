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
 *
 * `key` keeps holding the bare bid, as older versions and the banners SDK expect. The click time
 * goes under `<key>-t` together with the bid it belongs to, so a bid written by an older version
 * (which does not update `<key>-t`) is never aged with another bid's time.
 */
export class BidStore {
  private _key: string;
  private _timeKey: string;
  private _ttlMs: number;
  private _storage: Storage;
  private _bid: StoredBid | undefined;
  constructor(key: string, ttlMs: number) {
    this._key = key;
    this._timeKey = `${key}-t`;
    this._ttlMs = ttlMs;
    this._storage = window.sessionStorage;
    this._bid = undefined;
  }
  get(): string | undefined {
    let latest = this._bid;
    try {
      const bid = this._storage.getItem(this._key);
      if (bid) {
        const stored = this.readStored(bid);
        if (stored) {
          // The in-memory bid wins when it is newer, which covers a failed write.
          if (!latest || stored.t > latest.t) {
            latest = stored;
          }
        } else if (bid !== latest?.bid) {
          // A writer that keeps no time replaced our bid. It cannot be aged, so it is expired.
          latest = undefined;
        }
      }
    } catch (_error) {}
    if (!latest || Date.now() - latest.t > this._ttlMs) {
      return undefined;
    }
    return latest.bid;
  }
  set(bid: string): void {
    this._bid = { bid, t: Date.now() };
    try {
      this._storage.setItem(this._key, bid);
      this._storage.setItem(this._timeKey, JSON.stringify(this._bid));
    } catch (_error) {}
  }
  // A bid with no matching time (written by an older version) cannot be aged, so it is treated as
  // expired.
  private readStored(bid: string): StoredBid | undefined {
    const raw = this._storage.getItem(this._timeKey);
    if (!raw) {
      return undefined;
    }
    try {
      const value = JSON.parse(raw);
      if (value?.bid === bid && typeof value?.t === "number") {
        return value;
      }
    } catch (_error) {}
    return undefined;
  }
}
