/** Client for the charsheet API. Every request is same-origin; the session cookie rides along. */

export type Me = { username: string };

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

export async function getJson<T>(path: string, fetchFn: typeof fetch = fetch): Promise<T> {
	let res: Response;
	try {
		res = await fetchFn(path, {
			headers: { accept: 'application/json' },
			credentials: 'same-origin'
		});
	} catch {
		throw new ApiError('Could not reach the server. Check your connection and retry.', 0);
	}
	if (res.status === 401) throw new NotSignedInError();
	if (!res.ok) throw new ApiError(await errorMessage(res), res.status);
	return (await res.json()) as T;
}

export function fetchMe(fetchFn: typeof fetch = fetch): Promise<Me> {
	return getJson<Me>('/api/v1/me', fetchFn);
}

/** Where to send someone who isn't signed in, so they come back to the same page afterwards. */
export function loginUrl(location: Pick<Location, 'pathname' | 'search'>): string {
	const params = new URLSearchParams({ next: location.pathname + location.search });
	return `/login?${params.toString()}`;
}
