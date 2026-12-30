export const ANNOUNCE_INTERVAL_MS = 1000;

/** Rate-limits screen-reader announcements: at most one per interval, latest text wins. */
export class LiveThrottle {
  private lastText = '';
  private lastAt = -Infinity;
  constructor(private readonly intervalMs = ANNOUNCE_INTERVAL_MS) {}
  /** Forget the last text and time, so the same words can be announced again. */
  reset(): void { this.lastText = ''; this.lastAt = -Infinity; }
  /** Offer the current text each frame; returns text to announce now, or null. */
  offer(nowMs: number, text: string): string | null {
    if (text === this.lastText || nowMs - this.lastAt < this.intervalMs) return null;
    this.lastText = text; this.lastAt = nowMs;
    return text;
  }
}
