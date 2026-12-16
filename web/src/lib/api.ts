/** Client for the charsheet API. Every request is same-origin; the session cookie rides along. */

export type Role = 'user' | 'admin';

export type Me = { username: string; role: Role };

/** An account as admins see it (never a password or hash). */
export type Account = {
	id: number;
	username: string;
	role: Role;
	disabled: boolean;
	/** UTC, RFC 3339. */
	created_at: string;
	/** Devices currently signed in. */
	sessions: number;
};

/** The server says there's no live session: send the user to the login form. */
export class NotSignedInError extends Error {
	constructor() {
		super('Not signed in.');
		this.name = 'NotSignedInError';
	}
}

/** Anything else that went wrong talking to the server. The message is safe to show. */
export class ApiError extends Error {
	constructor(
		message: string,
		readonly status: number
	) {
		super(message);
		this.name = 'ApiError';
	}
}

async function errorMessage(res: Response): Promise<string> {
	try {
		const body = (await res.json()) as { error?: unknown };
		if (typeof body.error === 'string') return body.error;
	} catch {
		// Not JSON (for example a proxy's HTML error page). Fall through.
	}
	return `The server responded with an error (${res.status}). Please retry.`;
}

/**
 * Call the API. JSON in, JSON out; 204 gives `undefined`. Throws
 * NotSignedInError on 401 and ApiError (with a message safe to show) otherwise.
 */
export async function request<T>(
	method: string,
	path: string,
	body?: unknown,
	fetchFn: typeof fetch = fetch
): Promise<T> {
	const init: RequestInit = {
		method,
		headers: { accept: 'application/json' },
		credentials: 'same-origin'
	};
	if (body !== undefined) {
		init.headers = { ...init.headers, 'content-type': 'application/json' };
		init.body = JSON.stringify(body);
	}
	let res: Response;
	try {
		res = await fetchFn(path, init);
	} catch {
		throw new ApiError('Could not reach the server. Check your connection and retry.', 0);
	}
	if (res.status === 401) throw new NotSignedInError();
	if (!res.ok) throw new ApiError(await errorMessage(res), res.status);
	if (res.status === 204) return undefined as T;
	return (await res.json()) as T;
}

export function getJson<T>(path: string, fetchFn: typeof fetch = fetch): Promise<T> {
	return request<T>('GET', path, undefined, fetchFn);
}

export function fetchMe(fetchFn: typeof fetch = fetch): Promise<Me> {
	return getJson<Me>('/api/v1/me', fetchFn);
}

/** Where to send someone who isn't signed in, so they come back to the same page afterwards. */
export function loginUrl(location: Pick<Location, 'pathname' | 'search'>): string {
	const params = new URLSearchParams({ next: location.pathname + location.search });
	return `/login?${params.toString()}`;
}

export type Created = { account: Account; password: string };

/** Admin account management. Every call is refused (404) for non-admins. */
export type AdminApi = {
	list: () => Promise<Account[]>;
	create: (username: string, role: Role) => Promise<Created>;
	resetPassword: (id: number) => Promise<{ password: string }>;
	setEnabled: (id: number, enabled: boolean) => Promise<Account>;
	setRole: (id: number, role: Role) => Promise<Account>;
	remove: (id: number) => Promise<void>;
};

export function adminApi(fetchFn: typeof fetch = fetch): AdminApi {
	const users = '/api/v1/admin/users';
	return {
		list: () => request('GET', users, undefined, fetchFn),
		create: (username, role) => request('POST', users, { username, role }, fetchFn),
		resetPassword: (id) => request('POST', `${users}/${id}/password`, undefined, fetchFn),
		setEnabled: (id, enabled) => request('PUT', `${users}/${id}/access`, { enabled }, fetchFn),
		setRole: (id, role) => request('PUT', `${users}/${id}/role`, { role }, fetchFn),
		remove: (id) => request('DELETE', `${users}/${id}`, undefined, fetchFn)
	};
}

/** A character in the owner's list (no sheet data). */
export type CharacterSummary = {
	id: string;
	name: string;
	race: string;
	level: string;
	revision: number;
	/** UTC, RFC 3339. */
	updated_at: string;
};

/** The sheet document. Its shape is owned by `#lib/rules` (D27). */
export type SheetData = Record<string, unknown>;

/** A whole character: the sheet plus its metadata. */
export type Character = {
	id: string;
	name: string;
	data: SheetData;
	/** Bumped by every save; a save must name the revision it edited. */
	revision: number;
	created_at: string;
	updated_at: string;
};

/** The signed-in user's own characters. Nobody else's are reachable (D26). */
export type CharactersApi = {
	list: () => Promise<CharacterSummary[]>;
	/** A blank sheet, or an imported one. */
	create: (data?: SheetData) => Promise<Character>;
	get: (id: string) => Promise<Character>;
	/** Fails with status 409 if someone saved since `revision`. */
	save: (id: string, revision: number, data: SheetData) => Promise<Character>;
	remove: (id: string) => Promise<void>;
};

export function charactersApi(fetchFn: typeof fetch = fetch): CharactersApi {
	const base = '/api/v1/characters';
	const one = (id: string) => `${base}/${encodeURIComponent(id)}`;
	return {
		list: () => request('GET', base, undefined, fetchFn),
		create: (data) => request('POST', base, data === undefined ? {} : { data }, fetchFn),
		get: (id) => request('GET', one(id), undefined, fetchFn),
		save: (id, revision, data) => request('PUT', one(id), { revision, data }, fetchFn),
		remove: (id) => request('DELETE', one(id), undefined, fetchFn)
	};
}
