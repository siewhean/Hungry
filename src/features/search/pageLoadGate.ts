// Guards the "load the next page" read on the search results grid. The grid asks for the next
// page from two places (a scroll that nears the end and FlashList's end-reached call), and both
// read their loading flags from the same render, so one scroll could start the same page twice
// and use up the per-minute search allowance. The gate lets one next-page read run at a time and
// never repeats a page that already arrived for the same search.

export interface PageLoadGate {
  /** True when a read for this cursor may start now; the caller must call `finish` after it. */
  tryStart(version: number, cursor: string): boolean;
  /** Ends the read started for this cursor. A page that arrived is never asked for again. */
  finish(version: number, cursor: string, succeeded: boolean): void;
  /** Forgets every page: call it when a new first page is read. */
  reset(): void;
}

export function createPageLoadGate(): PageLoadGate {
  let inFlight: { version: number; cursor: string } | null = null;
  let loadedVersion: number | null = null;
  let loaded = new Set<string>();

  return {
    tryStart(version, cursor) {
      if (loadedVersion !== version) {
        // A new search: the pages of the old one no longer count.
        loadedVersion = version;
        loaded = new Set();
      }
      if (inFlight && inFlight.version === version) return false;
      if (loaded.has(cursor)) return false;
      inFlight = { version, cursor };
      return true;
    },
    finish(version, cursor, succeeded) {
      if (succeeded && loadedVersion === version) loaded.add(cursor);
      if (inFlight && inFlight.version === version && inFlight.cursor === cursor) inFlight = null;
    },
    reset() {
      inFlight = null;
      loadedVersion = null;
      loaded = new Set();
    },
  };
}
