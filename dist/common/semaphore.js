import { serviceBusy } from './errors.js';
/**
 * Bounded concurrency with a waiting queue and a timeout.
 *
 * Used to keep money-writing transactions (which wait on hot rows such as
 * admin.Earned_amount) from taking every database connection: extra writers wait
 * here, in memory, and reads always find a free connection. A writer that waits
 * longer than `timeoutMs` gets 503 SERVICE_BUSY with Retry-After instead of hanging.
 */
export class Semaphore {
    limit;
    timeoutMs;
    active = 0;
    waiting = [];
    constructor(limit, timeoutMs) {
        this.limit = limit;
        this.timeoutMs = timeoutMs;
    }
    get stats() {
        return { active: this.active, waiting: this.waiting.length, limit: this.limit };
    }
    async run(work) {
        await this.acquire();
        try {
            return await work();
        }
        finally {
            this.release();
        }
    }
    acquire() {
        if (this.active < this.limit) {
            this.active++;
            return Promise.resolve();
        }
        return new Promise((resolve, reject) => {
            const entry = {
                resolve,
                timer: setTimeout(() => {
                    const index = this.waiting.indexOf(entry);
                    if (index >= 0)
                        this.waiting.splice(index, 1);
                    reject(serviceBusy('Too many purchases at this moment, please retry', 1));
                }, this.timeoutMs),
            };
            this.waiting.push(entry);
        });
    }
    release() {
        const next = this.waiting.shift();
        if (next) {
            clearTimeout(next.timer);
            next.resolve(); // the slot passes straight to the next waiter
        }
        else {
            this.active--;
        }
    }
}
//# sourceMappingURL=semaphore.js.map