import { page, type Locator } from 'vitest/browser';
import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import {
	ApiError,
	NotSignedInError,
	type Character,
	type CharacterSummary,
	type CharactersApi
} from '#lib/api.js';
import CharacterList from './CharacterList.svelte';

const summary = (id: string, name: string, race = '', level = ''): CharacterSummary => ({
	id,
	name,
	race,
	level,
	revision: 1,
	updated_at: '2026-12-15T10:00:00Z'
});

const harsko = summary('a1', 'Harsko', 'Half-orc', 'Barbarian 5');
/** A current sheet stores the race id. */
const kira = summary('c3', 'Kira', 'half-elf');
const blank = summary('b2', 'Unnamed character');

const character = (id: string): Character => ({
	id,
	name: 'Unnamed character',
	data: {},
	revision: 1,
	created_at: '2026-12-15T10:00:00Z',
	updated_at: '2026-12-15T10:00:00Z'
});

function fakeApi(overrides: Partial<CharactersApi> = {}): CharactersApi {
	return {
		list: vi.fn(() => Promise.resolve([harsko, blank])),
		create: vi.fn(() => Promise.resolve(character('new-id'))),
		get: vi.fn(() => Promise.resolve(character('x'))),
		save: vi.fn(() => Promise.resolve(character('x'))),
		remove: vi.fn(() => Promise.resolve()),
		...overrides
	};
}

const expectText = (locator: Locator, text: string) =>
	expect.poll(() => locator.query()?.textContent ?? '').toContain(text);

async function show(api: CharactersApi, more: Record<string, unknown> = {}) {
	const props = { api, onSignedOut: vi.fn(), open: vi.fn(), confirm: () => true, ...more };
	await render(CharacterList, props);
	return props;
}

describe('CharacterList.svelte', () => {
	it('lists characters with links and details', async () => {
		let resolve!: (v: CharacterSummary[]) => void;
		await show(fakeApi({ list: () => new Promise((r) => (resolve = r)) }));
		await expect.element(page.getByText('Loading…')).toBeInTheDocument();
		resolve([harsko, blank, kira]);
		const link = page.getByRole('link', { name: 'Harsko' });
		await expect.element(link).toHaveAttribute('href', '/characters/a1');
		const rows = page.getByTestId('character');
		await expectText(rows.first(), 'Half-orc · Barbarian 5');
		await expectText(rows.nth(2), 'Half-elf');
		// No race or level: no empty details line.
		await expectText(rows.nth(1), 'Unnamed character');
		expect(rows.nth(1).element().querySelector('.details')).toBeNull();
	});

	it('says so when there are none', async () => {
		await show(fakeApi({ list: () => Promise.resolve([]) }));
		await expect.element(page.getByText('No characters yet.', { exact: false })).toBeVisible();
	});

	it('creates a blank current sheet and opens it', async () => {
		const api = fakeApi();
		const props = await show(api);
		await page.getByRole('button', { name: 'New character' }).click();
		await expect.poll(() => props.open.mock.calls).toEqual([['new-id']]);
		expect(vi.mocked(api.create).mock.calls[0][0]).toMatchObject({ schema: 2, name: '' });
	});

	it('deletes only after confirming', async () => {
		const api = fakeApi();
		const confirm = vi.fn(() => false);
		await show(api, { confirm });
		const del = page.getByRole('button', { name: 'Delete Harsko' });
		await del.click();
		expect(confirm).toHaveBeenCalledWith("Delete Harsko? This can't be undone.");
		expect(api.remove).not.toHaveBeenCalled();
		confirm.mockReturnValue(true);
		await del.click();
		await expect.element(page.getByRole('link', { name: 'Harsko' })).not.toBeInTheDocument();
		expect(api.remove).toHaveBeenCalledWith('a1');
		await expect.element(page.getByRole('link', { name: 'Unnamed character' })).toBeVisible();
	});

	it('shows errors and retries', async () => {
		const list = vi
			.fn<CharactersApi['list']>()
			.mockRejectedValueOnce(new ApiError('The database is unavailable.', 503))
			.mockResolvedValue([harsko]);
		await show(fakeApi({ list }));
		await expect.element(page.getByRole('alert')).toHaveTextContent('The database is unavailable.');
		await page.getByRole('button', { name: 'Retry' }).click();
		await expect.element(page.getByRole('link', { name: 'Harsko' })).toBeVisible();
		await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
	});

	it('reports failed creates and deletes, including non-Error failures', async () => {
		await show(
			fakeApi({
				create: () => Promise.reject(new ApiError('You have the maximum of 200 characters.', 409)),
				// eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- testing a non-Error failure
				remove: () => Promise.reject('boom')
			})
		);
		await page.getByRole('button', { name: 'New character' }).click();
		await expect
			.element(page.getByRole('alert'))
			.toHaveTextContent('You have the maximum of 200 characters.');
		await expect.element(page.getByRole('button', { name: 'New character' })).toBeEnabled();
		await page.getByRole('button', { name: 'Delete Harsko' }).click();
		await expect.element(page.getByRole('alert')).toHaveTextContent('boom');
	});

	it('hands over when the session has ended', async () => {
		const props = await show(fakeApi({ list: () => Promise.reject(new NotSignedInError()) }));
		await expect.poll(() => props.onSignedOut.mock.calls.length).toBe(1);
	});

	it('uses the browser confirm by default', async () => {
		const api = fakeApi();
		const spy = vi.spyOn(window, 'confirm').mockReturnValue(false);
		try {
			await render(CharacterList, { api, onSignedOut: vi.fn(), open: vi.fn() });
			await page.getByRole('button', { name: 'Delete Harsko' }).click();
			expect(spy).toHaveBeenCalledOnce();
			expect(api.remove).not.toHaveBeenCalled();
		} finally {
			spy.mockRestore();
		}
	});
});
