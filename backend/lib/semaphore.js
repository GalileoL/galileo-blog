export class Semaphore {
  constructor(max) {
    this.max = max;
    this.count = 0;
    this.queue = [];
  }

  async acquire() {
    if (this.count < this.max) {
      this.count++;
      return;
    }
    await new Promise((res) => this.queue.push(res));
  }

  release() {
    const next = this.queue.shift();
    if (next) {
      next(); // hand the slot over, count stays the same
    } else {
      this.count--;
    }
  }

  // hold a slot until fn is settled
  async run(fn) {
    await this.acquire();
    try {
      return await fn();
    } finally {
      this.release();
    }
  }
}
