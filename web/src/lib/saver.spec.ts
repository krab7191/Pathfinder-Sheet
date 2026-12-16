import { describe, expect, it, vi } from 'vitest';
import { ApiError, NotSignedInError } from './api';
import { Saver, type SaveStatus, type Timers } from './saver';

/** Timers the test fires by hand. */
function manualTimers() {
	let next: (() => void) | null = null;
	const timers: Timers = {
		set: (fn) => {
			next = fn;
			return fn;
		},
		clear: (h) => {
			if (next === h) next = null;
		}
	};
	return {
		timers,
		fire: () => {
			const fn = next;
			next = null;
			fn?.();
		},
		get armed() {
			return next !== null;
		}
	};
}

/** A save call the test resolves or rejects by hand. */
function controlledSave() {
	const calls: {
		revision: number;
		data: string;
		resolve: (r: number) => void;
		reject: (e: unknown) => void;
	}[] = [];
	const save = vi.fn(
		(revision: number, data: string) =>
			new Promise<{ revision: number }>((res, rej) => {
				calls.push({ revision, data, resolve: (r) => res({ revision: r }), reject: rej });
			})
	);
	return { save, calls };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

function setup(revision = 1) {
	const t = manualTimers();
	const s = controlledSave();
	const statuses: SaveStatus['kind'][] = [];
	const messages: string[] = [];
	const onSignedOut = vi.fn();
	const saver = new Saver<string>({
		revision,
		save: s.save,
		onStatus: (st) => {
			statuses.push(st.kind);
			if ('message' in st) messages.push(st.message);
		},
		onSignedOut,
		timers: t.timers
	});
	return { saver, t, s, statuses, messages, onSignedOut };
}

describe('Saver', () => {
	it('waits for a pause, then saves the newest data once', async () => {
		const { saver, t, s, statuses } = setup(4);
		saver.change('a');
		saver.change('ab');
		expect(s.save).not.toHaveBeenCalled();
		expect(saver.dirty).toBe(true);
		t.fire();
		expect(s.calls.map((c) => [c.revision, c.data])).toEqual([[4, 'ab']]);
		s.calls[0].resolve(5);
		await tick();
		expect(statuses).toEqual(['unsaved', 'unsaved', 'saving', 'saved']);
		expect(saver.dirty).toBe(false);

		// The next save names the new revision.
		saver.change('abc');
		t.fire();
		expect(s.calls[1].revision).toBe(5);
	});

	it('never runs two saves at once; edits during a save are sent right after it', async () => {
		const { saver, t, s, statuses } = setup();
		saver.change('one');
		t.fire();
		saver.change('two');
		t.fire(); // A save is in flight: the timer does nothing.
		expect(s.calls).toHaveLength(1);
		s.calls[0].resolve(2);
		await tick();
		expect(s.calls.map((c) => [c.revision, c.data])).toEqual([
			[1, 'one'],
			[2, 'two']
		]);
		s.calls[1].resolve(3);
		await tick();
		expect(statuses.at(-1)).toBe('saved');
	});

	it('a conflict stops autosave and never overwrites', async () => {
		const { saver, t, s, statuses, messages } = setup();
		saver.change('mine');
		t.fire();
		s.calls[0].reject(new ApiError('Changed somewhere else. Reload.', 409));
		await tick();
		expect(statuses.at(-1)).toBe('conflict');
		expect(messages).toEqual(['Changed somewhere else. Reload.']);
		saver.change('more');
		await saver.flush();
		expect(s.calls).toHaveLength(1);
		expect(t.armed).toBe(false);
		expect(saver.dirty).toBe(true);
	});

	it('other failures keep the changes and retry', async () => {
		const { saver, t, s, statuses, messages } = setup();
		saver.change('keep me');
		t.fire();
		s.calls[0].reject(new ApiError('Database unavailable.', 503));
		await tick();
		expect(statuses.at(-1)).toBe('error');
		expect(messages).toEqual(['Database unavailable.']);
		expect(saver.dirty).toBe(true);
		const retried = saver.retry();
		await tick();
		expect(s.calls[1].data).toBe('keep me');
		s.calls[1].resolve(2);
		await retried;
		expect(statuses.at(-1)).toBe('saved');
	});

	it('keeps the newest edit when a failed save had older data', async () => {
		const { saver, t, s } = setup();
		saver.change('old');
		t.fire();
		saver.change('new');
		s.calls[0].reject(new Error('offline'));
		await tick();
		const done = saver.retry();
		await tick();
		expect(s.calls[1].data).toBe('new');
		s.calls[1].resolve(2);
		await done;
	});

	it('reports non-Error failures too', async () => {
		const { saver, t, s, messages } = setup();
		saver.change('x');
		t.fire();
		s.calls[0].reject('boom');
		await tick();
		expect(messages).toEqual(['boom']);
	});

	it('signing out elsewhere stops saving and hands over', async () => {
		const { saver, t, s, onSignedOut } = setup();
		saver.change('x');
		t.fire();
		s.calls[0].reject(new NotSignedInError());
		await tick();
		expect(onSignedOut).toHaveBeenCalledOnce();
		saver.change('y');
		expect(t.armed).toBe(false);
	});

	it('flush saves immediately, including edits made meanwhile', async () => {
		const { saver, t, s } = setup();
		saver.change('a');
		const done = saver.flush();
		expect(t.armed).toBe(false);
		await tick();
		saver.change('b');
		s.calls[0].resolve(2);
		await tick();
		s.calls[1].resolve(3);
		await done;
		expect(s.calls.map((c) => c.data)).toEqual(['a', 'b']);
		await saver.flush(); // Nothing left: returns at once.
		expect(s.calls).toHaveLength(2);
	});

	it('flush stops at a failure instead of looping', async () => {
		const { saver, s } = setup();
		saver.change('a');
		const done = saver.flush();
		await tick();
		s.calls[0].reject(new Error('offline'));
		await done;
		expect(s.calls).toHaveLength(1);
	});

	it('uses real timers by default', async () => {
		vi.useFakeTimers();
		try {
			const save = vi.fn(() => Promise.resolve({ revision: 2 }));
			const saver = new Saver<string>({
				revision: 1,
				save,
				onStatus: () => {},
				onSignedOut: () => {},
				delayMs: 500
			});
			saver.change('a');
			saver.change('b'); // Resets the timer.
			await vi.advanceTimersByTimeAsync(499);
			expect(save).not.toHaveBeenCalled();
			await vi.advanceTimersByTimeAsync(1);
			expect(save).toHaveBeenCalledWith(1, 'b');
		} finally {
			vi.useRealTimers();
		}
	});
});
