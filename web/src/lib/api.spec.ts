import { describe, expect, it, vi } from 'vitest';
import { ApiError, NotSignedInError, fetchMe, getJson, loginUrl } from './api';

const json = (status: number, body: unknown) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json' }
	});

/** A stand-in for `fetch` that always answers with `make()` (a fresh Response each call). */
const answering = (make: () => Response) => () => Promise.resolve(make());

const failure = (fetchFn: typeof fetch) => getJson('/x', fetchFn).catch((e: unknown) => e);

describe('getJson', () => {
	it('returns the parsed body and sends a same-origin JSON request', async () => {
		const fetchFn = vi.fn(answering(() => json(200, { username: 'karsten' })));
		await expect(fetchMe(fetchFn)).resolves.toEqual({ username: 'karsten' });
		expect(fetchFn).toHaveBeenCalledWith('/api/v1/me', {
			headers: { accept: 'application/json' },
			credentials: 'same-origin'
		});
	});

	it('turns 401 into NotSignedInError', async () => {
		const err = await failure(answering(() => json(401, { error: 'Not signed in.' })));
		expect(err).toBeInstanceOf(NotSignedInError);
		expect((err as Error).message).toBe('Not signed in.');
	});

	it("uses the server's error message when there is one", async () => {
		const err = await failure(answering(() => json(503, { error: 'DB down, retry.' })));
		expect(err).toBeInstanceOf(ApiError);
		expect(err).toMatchObject({ message: 'DB down, retry.', status: 503 });
	});

	it('falls back to a generic message for non-JSON errors', async () => {
		const err = await failure(
			answering(() => new Response('<html>Bad Gateway</html>', { status: 502 }))
		);
		expect(err).toMatchObject({
			message: 'The server responded with an error (502). Please retry.',
			status: 502
		});
	});

	it('falls back when the JSON error has no message', async () => {
		const err = await failure(answering(() => json(500, { error: 42 })));
		expect((err as Error).message).toBe('The server responded with an error (500). Please retry.');
	});

	it('reports network failures as status 0', async () => {
		const err = await failure(() => Promise.reject(new TypeError('Failed to fetch')));
		expect(err).toMatchObject({
			message: 'Could not reach the server. Check your connection and retry.',
			status: 0
		});
	});

	it('uses the global fetch by default', async () => {
		const spy = vi
			.spyOn(globalThis, 'fetch')
			.mockImplementation(answering(() => json(200, { username: 'g' })));
		await expect(fetchMe()).resolves.toEqual({ username: 'g' });
		await expect(getJson('/y')).resolves.toEqual({ username: 'g' });
		expect(spy).toHaveBeenCalledTimes(2);
		spy.mockRestore();
	});
});

describe('loginUrl', () => {
	it('keeps path and query so the user comes back to the same place', () => {
		expect(loginUrl({ pathname: '/sheet/5', search: '?tab=spells' })).toBe(
			'/login?next=%2Fsheet%2F5%3Ftab%3Dspells'
		);
	});
});
