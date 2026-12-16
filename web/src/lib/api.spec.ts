import { describe, expect, it, vi } from 'vitest';
import {
	ApiError,
	NotSignedInError,
	adminApi,
	charactersApi,
	fetchMe,
	getJson,
	loginUrl
} from './api';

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
			method: 'GET',
			headers: { accept: 'application/json' },
			credentials: 'same-origin'
		});
	});

	it('turns 401 into NotSignedInError', async () => {
		const err = await failure(answering(() => json(401, { error: 'Not signed in.' })));
		expect(err).toBeInstanceOf(NotSignedInError);
		// The name is what shows up in logs and error reports.
		expect(err).toMatchObject({ name: 'NotSignedInError', message: 'Not signed in.' });
	});

	it("uses the server's error message when there is one", async () => {
		const err = await failure(answering(() => json(503, { error: 'DB down, retry.' })));
		expect(err).toBeInstanceOf(ApiError);
		expect(err).toMatchObject({ name: 'ApiError', message: 'DB down, retry.', status: 503 });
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

describe('adminApi', () => {
	const account = {
		id: 7,
		username: 'tester',
		role: 'user',
		disabled: false,
		created_at: '2026-12-15T10:00:00Z',
		sessions: 0
	};

	it('sends each call to the right endpoint with a JSON body', async () => {
		const fetchFn = vi.fn<typeof fetch>(answering(() => json(200, account)));
		const api = adminApi(fetchFn);
		await api.list();
		await api.create('tester', 'admin');
		await api.resetPassword(7);
		await api.setEnabled(7, false);
		await api.setRole(7, 'user');
		const sent = fetchFn.mock.calls.map(([path, init]) => [path, init?.method, init?.body]);
		expect(sent).toEqual([
			['/api/v1/admin/users', 'GET', undefined],
			['/api/v1/admin/users', 'POST', '{"username":"tester","role":"admin"}'],
			['/api/v1/admin/users/7/password', 'POST', undefined],
			['/api/v1/admin/users/7/access', 'PUT', '{"enabled":false}'],
			['/api/v1/admin/users/7/role', 'PUT', '{"role":"user"}']
		]);
		// JSON bodies are labelled as JSON (the server insists), and only they are.
		expect(fetchFn.mock.calls[1][1]?.headers).toEqual({
			accept: 'application/json',
			'content-type': 'application/json'
		});
		expect(fetchFn.mock.calls[2][1]?.headers).toEqual({ accept: 'application/json' });
	});

	it('returns parsed results, and nothing for 204', async () => {
		await expect(adminApi(answering(() => json(200, [account]))).list()).resolves.toEqual([
			account
		]);
		const fetchFn = vi.fn<typeof fetch>(answering(() => new Response(null, { status: 204 })));
		await expect(adminApi(fetchFn).remove(7)).resolves.toBeUndefined();
		expect(fetchFn).toHaveBeenCalledWith('/api/v1/admin/users/7', {
			method: 'DELETE',
			headers: { accept: 'application/json' },
			credentials: 'same-origin'
		});
	});

	it("passes the server's explanation through", async () => {
		const api = adminApi(answering(() => json(409, { error: 'That username is already taken.' })));
		await expect(api.create('kai', 'user')).rejects.toMatchObject({
			message: 'That username is already taken.',
			status: 409
		});
	});
});

describe('charactersApi', () => {
	const id = '6f1d1a4e-8f3b-4c55-9d6e-0b7c1e2a3f40';

	it('sends each call to the right endpoint with a JSON body', async () => {
		const fetchFn = vi.fn<typeof fetch>(answering(() => json(200, {})));
		const api = charactersApi(fetchFn);
		await api.list();
		await api.create();
		await api.create({ name: 'Harsko' });
		await api.get(id);
		await api.save(id, 3, { name: 'Harsko' });
		const sent = fetchFn.mock.calls.map(([path, init]) => [path, init?.method, init?.body]);
		expect(sent).toEqual([
			['/api/v1/characters', 'GET', undefined],
			['/api/v1/characters', 'POST', '{}'],
			['/api/v1/characters', 'POST', '{"data":{"name":"Harsko"}}'],
			[`/api/v1/characters/${id}`, 'GET', undefined],
			[`/api/v1/characters/${id}`, 'PUT', '{"revision":3,"data":{"name":"Harsko"}}']
		]);
	});

	it('escapes ids, so a strange id can never reach another endpoint', async () => {
		const fetchFn = vi.fn<typeof fetch>(answering(() => new Response(null, { status: 204 })));
		await expect(charactersApi(fetchFn).remove('../admin/users')).resolves.toBeUndefined();
		expect(fetchFn.mock.calls[0][0]).toBe('/api/v1/characters/..%2Fadmin%2Fusers');
		expect(fetchFn.mock.calls[0][1]?.method).toBe('DELETE');
	});

	it('reports a stale save as a 409 with the server message', async () => {
		const api = charactersApi(answering(() => json(409, { error: 'Reload to get the latest.' })));
		await expect(api.save(id, 1, {})).rejects.toMatchObject({
			name: 'ApiError',
			status: 409,
			message: 'Reload to get the latest.'
		});
	});
});
