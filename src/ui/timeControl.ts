export const SPEEDS = [0.25, 0.5, 1, 2, 4] as const;
export type Speed = typeof SPEEDS[number];
/** Core ticks per simulated second (design: 20 Hz, DT = 0.05 s); owned here so the UI uses only the core index. */
export const TICKS_PER_SECOND = 20;
export const MAX_STEPS_PER_FRAME = 10;
/** Frames longer than this (tab was hidden, debugger) are clamped before accumulating. */
export const MAX_FRAME_SECONDS = 0.25;

/** Fixed-step accumulator: converts real frame time into whole core ticks. */
export class TimeController {
  speed: Speed = 1;
  paused = false;
  private acc = 0;
  constructor(private readonly maxSteps = MAX_STEPS_PER_FRAME) {}

  /** Number of core ticks to run for a frame of `dtSeconds` real time. */
  advance(dtSeconds: number): number {
    if (this.paused || !(dtSeconds > 0)) return 0;
    this.acc += Math.min(dtSeconds, MAX_FRAME_SECONDS) * this.speed * TICKS_PER_SECOND;
    const whole = Math.floor(this.acc + 1e-9);
    this.acc -= whole; // ticks beyond the cap are discarded, not carried over (no spiral of death)
    return Math.min(whole, this.maxSteps);
  }
  /** One frame step; only meaningful while paused. Returns the ticks to run (0 if playing). */
  stepOnce(): number { return this.paused ? 1 : 0; }
  setSpeed(speed: Speed): void { this.speed = speed; }
  togglePause(): void { this.paused = !this.paused; this.acc = 0; }
  setPaused(paused: boolean): void { this.paused = paused; this.acc = 0; }
  reset(): void { this.acc = 0; }
}
