export type Lane = 'interactive' | 'background';

const MAX_CONCURRENT = 12;
const MAX_CONCURRENT_BACKGROUND = 6;

export class RequestQueue {
  readonly #waiting: Record<Lane, (() => void)[]> = { interactive: [], background: [] };
  #running = 0;
  #pausedUntil = 0;
  #timer: NodeJS.Timeout | undefined;

  async run<T>(lane: Lane, request: () => Promise<T>): Promise<T> {
    await new Promise<void>((start) => {
      this.#waiting[lane].push(start);
      this.#startNext();
    });
    try {
      return await request();
    } finally {
      this.#running -= 1;
      this.#startNext();
    }
  }

  pauseFor(milliseconds: number): void {
    this.#pausedUntil = Math.max(this.#pausedUntil, Date.now() + milliseconds);
  }

  #startNext(): void {
    const pause = this.#pausedUntil - Date.now();
    if (pause > 0) {
      this.#resumeAfter(pause);
      return;
    }
    while (this.#running < MAX_CONCURRENT) {
      const start = this.#takeNext();
      if (!start) {
        return;
      }
      this.#running += 1;
      start();
    }
  }

  #takeNext(): (() => void) | undefined {
    const interactive = this.#waiting.interactive.shift();
    if (interactive || this.#running >= MAX_CONCURRENT_BACKGROUND) {
      return interactive;
    }
    return this.#waiting.background.shift();
  }

  #resumeAfter(milliseconds: number): void {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.#startNext(), milliseconds);
    this.#timer.unref();
  }
}
