// Pure countdown logic. No DOM access, so it can run under Node/Vitest.
//
// Remaining time is never decremented per tick. While running we store the
// absolute end time on a monotonic clock and compute remaining = end - now.

export const MAX_MS = (59 * 60 + 59) * 1000; // 59:59, under an hour
export const TENTHS_THRESHOLD_MS = 60_000; // below one minute → SS.t

export function clampDuration(ms) {
  if (!Number.isFinite(ms)) return 0;
  return Math.min(MAX_MS, Math.max(0, Math.round(ms)));
}

/**
 * Format remaining milliseconds for display.
 *  - >= 60 s : "M:SS" / "MM:SS" (truncated to whole seconds, like a scoreboard)
 *  - <  60 s : "S.t" / "SS.t"   (truncated to tenths: 59.9 … 0.0)
 * Never returns a negative value.
 */
export function formatTime(ms) {
  const safe = Number.isFinite(ms) ? Math.max(0, ms) : 0;
  if (safe >= TENTHS_THRESHOLD_MS) {
    const totalSec = Math.floor(safe / 1000);
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }
  const tenths = Math.floor(safe / 100);
  return `${Math.floor(tenths / 10)}.${tenths % 10}`;
}

/** True when the display uses the final-minute SS.t layout. */
export function isTenthsMode(ms) {
  return Math.max(0, ms) < TENTHS_THRESHOLD_MS;
}

export class GameTimer {
  /**
   * @param {object} opts
   * @param {() => number} [opts.now] monotonic clock in ms (performance.now)
   * @param {() => void} [opts.onExpire] called exactly once when reaching 0.0
   * @param {number} [opts.durationMs]
   */
  constructor({ now, onExpire, durationMs = 12 * 60_000 } = {}) {
    this.now = now ?? (() => performance.now());
    this.onExpire = onExpire ?? (() => {});
    this.durationMs = clampDuration(durationMs);
    this.remainingMs = this.durationMs; // authoritative while stopped
    this.endTime = 0; // authoritative while running
    this.running = false;
    this.expired = false;
  }

  /** Set a new period length. Stops the clock and re-arms the buzzer. */
  setDuration(ms) {
    this.durationMs = clampDuration(ms);
    this.reset();
  }

  start() {
    if (this.running) return false;
    if (this.remainingMs <= 0) return false;
    this.endTime = this.now() + this.remainingMs;
    this.running = true;
    return true;
  }

  stop() {
    if (!this.running) return false;
    this.remainingMs = Math.max(0, this.endTime - this.now());
    this.running = false;
    if (this.remainingMs === 0) this.#expire();
    return true;
  }

  toggle() {
    return this.running ? (this.stop(), false) : this.start();
  }

  reset() {
    this.running = false;
    this.remainingMs = this.durationMs;
    this.endTime = 0;
    this.expired = false;
  }

  /** Current remaining time. Call every frame; fires onExpire at zero. */
  getRemaining() {
    if (!this.running) return this.remainingMs;
    const r = this.endTime - this.now();
    if (r <= 0) {
      this.remainingMs = 0;
      this.running = false;
      this.#expire();
      return 0;
    }
    return r;
  }

  /** Milliseconds until expiry from now (for scheduling a backup timeout). */
  msUntilExpiry() {
    return this.running ? Math.max(0, this.endTime - this.now()) : Infinity;
  }

  #expire() {
    if (this.expired) return;
    this.expired = true;
    this.onExpire();
  }
}
