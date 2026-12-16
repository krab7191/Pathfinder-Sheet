/**
 * Autosave for a sheet (D26). Saves a moment after the last change, one request
 * at a time, always sending the newest data. A conflict (someone saved since)
 * stops autosave and says so; it never overwrites. Other failures keep the
 * changes and retry on the next edit or on `retry()`.
 */
import { ApiError, NotSignedInError } from './api';

export type SaveStatus =
	| { kind: 'saved' }
	| { kind: 'unsaved' }
	| { kind: 'saving' }
	| { kind: 'conflict'; message: string }
	| { kind: 'error'; message: string };

export type Timers = {
	set: (fn: () => void, ms: number) => unknown;
	clear: (handle: unknown) => void;
};

const browserTimers: Timers = {
	set: (fn, ms) => setTimeout(fn, ms),
	clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>)
};

export type SaverOptions<T> = {
	revision: number;
	save: (revision: number, data: T) => Promise<{ revision: number }>;
	onStatus: (status: SaveStatus) => void;
	onSignedOut: () => void;
	delayMs?: number;
	timers?: Timers;
};

export class Saver<T> {
	private revision: number;
	private pending: { data: T } | null = null;
	private timer: unknown = null;
	private inFlight: Promise<void> | null = null;
	private stopped = false;
	private readonly opts: Required<SaverOptions<T>>;

	constructor(opts: SaverOptions<T>) {
		this.opts = { delayMs: 800, timers: browserTimers, ...opts };
		this.revision = opts.revision;
	}

	/** The sheet changed: save it soon. */
	change(data: T): void {
		if (this.stopped) return;
		this.pending = { data };
		this.opts.onStatus({ kind: 'unsaved' });
		this.schedule();
	}

	/** Save now (leaving the page, or after an error). Resolves when nothing is left to save. */
	async flush(): Promise<void> {
		this.cancelTimer();
		while (!this.stopped && (this.inFlight || this.pending)) {
			if (!this.inFlight) this.start();
			await this.inFlight;
			if (this.failed) return;
		}
	}

	retry(): Promise<void> {
		this.failed = false;
		return this.flush();
	}

	/** True while there are changes the server doesn't have. */
	get dirty(): boolean {
		return this.pending !== null || this.inFlight !== null;
	}

	private failed = false;

	private schedule() {
		this.cancelTimer();
		this.timer = this.opts.timers.set(() => {
			this.timer = null;
			if (!this.inFlight) this.start();
		}, this.opts.delayMs);
	}

	private cancelTimer() {
		if (this.timer !== null) this.opts.timers.clear(this.timer);
		this.timer = null;
	}

	private start() {
		const job = this.pending as { data: T };
		this.pending = null;
		this.failed = false;
		this.opts.onStatus({ kind: 'saving' });
		this.inFlight = this.opts.save(this.revision, job.data).then(
			(saved) => {
				this.revision = saved.revision;
				this.inFlight = null;
				if (this.pending) this.start();
				else this.opts.onStatus({ kind: 'saved' });
			},
			(e: unknown) => {
				this.inFlight = null;
				// Put the unsaved data back unless something newer arrived meanwhile.
				this.pending ??= job;
				this.failed = true;
				if (e instanceof NotSignedInError) {
					this.stopped = true;
					this.opts.onSignedOut();
				} else if (e instanceof ApiError && e.status === 409) {
					this.stopped = true;
					this.opts.onStatus({ kind: 'conflict', message: e.message });
				} else {
					const message = e instanceof Error ? e.message : String(e);
					this.opts.onStatus({ kind: 'error', message });
				}
			}
		);
	}
}
