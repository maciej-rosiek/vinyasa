const WINDOW_MS = 60_000;

export class RateLimit {
  readonly #perMinute: number;
  #windowStart = 0;
  #count = 0;

  constructor(perMinute: number) {
    this.#perMinute = perMinute;
  }

  accepts(): boolean {
    if (Date.now() - this.#windowStart >= WINDOW_MS) {
      this.#windowStart = Date.now();
      this.#count = 0;
    }
    this.#count += 1;
    return this.#count <= this.#perMinute;
  }
}
