import { page, type Locator } from 'vitest/browser';
import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { ApiError, NotSignedInError, type Account, type AdminApi } from '#lib/api.js';
import UserAdmin from './UserAdmin.svelte';

const account = (id: number, username: string, extra: Partial<Account> = {}): Account => ({
	id,
	username,
	role: 'user',
	disabled: false,
	created_at: '2026-12-15T10:00:00Z',
	sessions: 0,
	...extra
});

const boss = account(1, 'boss', { role: 'admin', sessions: 1 });
const kai = account(2, 'kai', { sessions: 2 });

/** An in-memory AdminApi; override any method per test. */
function fakeApi(overrides: Partial<AdminApi> = {}): AdminApi {
	return {
		list: vi.fn(() => Promise.resolve([boss, kai])),
		create: vi.fn<AdminApi['create']>((username, role) =>
			Promise.resolve({ account: account(3, username, { role }), password: 'abcd-efgh-jkmn-pqrs' })
		),
		resetPassword: vi.fn(() => Promise.resolve({ password: 'wxyz-2345-6789-abcd' })),
		setEnabled: vi.fn<AdminApi['setEnabled']>((id, enabled) =>
			Promise.resolve({ ...kai, id, disabled: !enabled, sessions: 0 })
		),
		setRole: vi.fn<AdminApi['setRole']>((id, role) => Promise.resolve({ ...kai, id, role })),
		remove: vi.fn(() => Promise.resolve()),
		...overrides
	};
}

async function show(api: AdminApi, more: Record<string, unknown> = {}) {
	const props = {
		api,
		me: 'boss',
		onSignedOut: vi.fn(),
		confirm: () => true,
		copy: vi.fn(() => Promise.resolve()),
		...more
	};
	await render(UserAdmin, props);
	await expect.element(row('kai')).toBeInTheDocument();
	return props;
}

/**
 * Wait until an element's text includes `text`. (`toHaveTextContent` with a
 * string wants the whole text; a RegExp from this test frame isn't recognised
 * by the matcher, which runs in another frame.)
 */
const expectText = (locator: Locator, text: string) =>
	expect.poll(() => locator.query()?.textContent ?? '').toContain(text);

const row = (name: string) => page.getByTestId(`account-${name}`);

describe('UserAdmin.svelte', () => {
	it('lists accounts; your own row has no actions', async () => {
		let resolve!: (v: Account[]) => void;
		const api = fakeApi({ list: () => new Promise((r) => (resolve = r)) });
		await render(UserAdmin, { api, me: 'boss', onSignedOut: vi.fn() });
		await expect.element(page.getByText('Loading…')).toBeInTheDocument();
		resolve([boss, kai]);

		await expectText(row('boss'), 'boss (you)');
		await expectText(row('boss'), 'Admin');
		await expectText(row('boss'), '1 device');
		await expectText(row('boss'), 'Another admin can change your account.');
		expect(row('boss').getByRole('button').elements()).toHaveLength(0);
		// The table scrolls sideways on phones; keyboard users must be able to reach it
		// even when no row has buttons (axe: scrollable-region-focusable).
		await expect
			.element(page.getByRole('region', { name: 'Users table' }))
			.toHaveAttribute('tabindex', '0');

		for (const text of ['User', 'Active', '2 devices', '2026-12-15']) {
			await expectText(row('kai'), text);
		}
		await expect
			.element(page.getByRole('button', { name: 'Reset password for kai' }))
			.toBeInTheDocument();
	});

	it('explains a failed load and retries', async () => {
		const list = vi
			.fn()
			.mockRejectedValueOnce(new ApiError('The database is unavailable.', 503))
			.mockResolvedValueOnce([boss, kai]);
		await render(UserAdmin, { api: fakeApi({ list }), me: 'boss', onSignedOut: vi.fn() });
		await expect.element(page.getByRole('alert')).toHaveTextContent('The database is unavailable.');
		await page.getByRole('button', { name: 'Retry' }).click();
		await expect.element(row('kai')).toBeInTheDocument();
	});

	it('sends you to sign in when the session has ended', async () => {
		const onSignedOut = vi.fn();
		const api = fakeApi({ list: () => Promise.reject(new NotSignedInError()) });
		await render(UserAdmin, { api, me: 'boss', onSignedOut });
		await vi.waitFor(() => expect(onSignedOut).toHaveBeenCalledOnce());
	});

	it('adds a user and shows the password to hand over, once', async () => {
		const api = fakeApi();
		const props = await show(api);

		await page.getByLabelText('Username').fill('Tester');
		await page.getByLabelText('Admin (can manage users)').click();
		await page.getByRole('button', { name: 'Add user' }).click();

		expect(api.create).toHaveBeenCalledWith('Tester', 'admin');
		const handover = page.getByTestId('handover');
		await expect.element(handover).toHaveAttribute('role', 'status');
		await expectText(handover, 'New user for Tester');
		await expect
			.element(page.getByTestId('handover-password'))
			.toHaveTextContent('abcd-efgh-jkmn-pqrs');
		// The form is cleared for the next one, and the list stays sorted.
		await expect.element(page.getByLabelText('Username')).toHaveValue('');
		await expect.element(page.getByLabelText('Admin (can manage users)')).not.toBeChecked();
		const names = page
			.getByRole('rowheader')
			.elements()
			.map((e) => e.textContent);
		expect(names).toEqual(['boss (you)', 'kai', 'Tester']);

		await page.getByRole('button', { name: 'Copy password' }).click();
		expect(props.copy).toHaveBeenCalledWith('abcd-efgh-jkmn-pqrs');
		await expect.element(page.getByRole('button', { name: 'Copied' })).toBeInTheDocument();

		await page.getByRole('button', { name: 'Done' }).click();
		await expect.element(page.getByTestId('handover')).not.toBeInTheDocument();
	});

	it('creates ordinary users by default', async () => {
		const api = fakeApi();
		await show(api);
		await page.getByLabelText('Username').fill('kim');
		await page.getByRole('button', { name: 'Add user' }).click();
		expect(api.create).toHaveBeenCalledWith('kim', 'user');
	});

	it("shows the server's reason when adding fails", async () => {
		const api = fakeApi({
			create: () => Promise.reject(new ApiError('That username is already taken.', 409))
		});
		await show(api);
		await page.getByLabelText('Username').fill('kai');
		await page.getByRole('button', { name: 'Add user' }).click();
		const alert = page.getByRole('alert');
		await expect.element(alert).toHaveTextContent('That username is already taken.');
		await expect
			.element(page.getByLabelText('Username'))
			.toHaveAttribute('aria-describedby', 'add-error');
		await expect.element(page.getByLabelText('Username')).toHaveValue('kai');
	});

	it('still shows the password if the clipboard is blocked', async () => {
		await show(fakeApi(), { copy: () => Promise.reject(new Error('denied')) });
		await page.getByLabelText('Username').fill('kim');
		await page.getByRole('button', { name: 'Add user' }).click();
		await page.getByRole('button', { name: 'Copy password' }).click();
		await expect.element(page.getByRole('button', { name: 'Copy password' })).toBeInTheDocument();
		await expect.element(page.getByTestId('handover-password')).toBeVisible();
	});

	it('resets a password after asking, and hands over the new one', async () => {
		const api = fakeApi();
		const confirm = vi.fn(() => true);
		await show(api, { confirm });
		await page.getByRole('button', { name: 'Reset password for kai' }).click();
		expect(confirm).toHaveBeenCalledWith("Reset kai's password? They'll be signed out everywhere.");
		expect(api.resetPassword).toHaveBeenCalledWith(2);
		await expectText(page.getByTestId('handover'), 'New password for kai');
		await expect
			.element(page.getByTestId('handover-password'))
			.toHaveTextContent('wxyz-2345-6789-abcd');
		await expectText(row('kai'), '0 devices');
	});

	it('does nothing drastic when you say no', async () => {
		const api = fakeApi();
		await show(api, { confirm: () => false });
		await page.getByRole('button', { name: 'Reset password for kai' }).click();
		await page.getByRole('button', { name: 'Disable kai' }).click();
		await page.getByRole('button', { name: 'Make admin: kai' }).click();
		await page.getByRole('button', { name: 'Remove kai' }).click();
		expect(api.resetPassword).not.toHaveBeenCalled();
		expect(api.setEnabled).not.toHaveBeenCalled();
		expect(api.setRole).not.toHaveBeenCalled();
		expect(api.remove).not.toHaveBeenCalled();
		await expect.element(row('kai')).toBeInTheDocument();
	});

	it('disables and re-enables, asking only before disabling', async () => {
		const api = fakeApi();
		const confirm = vi.fn(() => true);
		await show(api, { confirm });
		await page.getByRole('button', { name: 'Disable kai' }).click();
		expect(confirm).toHaveBeenCalledWith("Disable kai? They'll be signed out immediately.");
		await expectText(row('kai'), 'Disabled');

		confirm.mockClear();
		await page.getByRole('button', { name: 'Enable kai' }).click();
		expect(confirm).not.toHaveBeenCalled();
		expect(api.setEnabled).toHaveBeenLastCalledWith(2, true);
		await expectText(row('kai'), 'Active');
	});

	it('promotes after asking, demotes without', async () => {
		const api = fakeApi();
		const confirm = vi.fn(() => true);
		await show(api, { confirm });
		await page.getByRole('button', { name: 'Make admin: kai' }).click();
		expect(confirm).toHaveBeenCalledWith(
			"Make kai an admin? They'll be able to manage all accounts."
		);
		await expectText(row('kai'), 'Admin');

		confirm.mockClear();
		await page.getByRole('button', { name: 'Make user: kai' }).click();
		expect(confirm).not.toHaveBeenCalled();
		expect(api.setRole).toHaveBeenLastCalledWith(2, 'user');
	});

	it('removes after asking', async () => {
		const api = fakeApi();
		const confirm = vi.fn(() => true);
		await show(api, { confirm });
		await page.getByRole('button', { name: 'Remove kai' }).click();
		expect(confirm).toHaveBeenCalledWith(
			"Remove kai and everything they own? This can't be undone."
		);
		expect(api.remove).toHaveBeenCalledWith(2);
		await expect.element(row('kai')).not.toBeInTheDocument();
	});

	it('explains failed actions, and handles non-Error failures', async () => {
		const api = fakeApi({
			setEnabled: () => Promise.reject(new ApiError('Not found.', 404)),
			// eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
			remove: () => Promise.reject('plain string')
		});
		await show(api);
		await page.getByRole('button', { name: 'Disable kai' }).click();
		await expect.element(page.getByRole('alert')).toHaveTextContent('Not found.');
		await page.getByRole('button', { name: 'Remove kai' }).click();
		await expect.element(page.getByRole('alert')).toHaveTextContent('plain string');
		await expect.element(row('kai')).toBeInTheDocument();
	});

	it('sends you to sign in if the session ends mid-action', async () => {
		const api = fakeApi({ setRole: () => Promise.reject(new NotSignedInError()) });
		const props = await show(api);
		await page.getByRole('button', { name: 'Make admin: kai' }).click();
		await vi.waitFor(() => expect(props.onSignedOut).toHaveBeenCalledOnce());
	});

	it("uses the browser's dialog and clipboard by default", async () => {
		const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
		const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
		const api = fakeApi();
		await render(UserAdmin, { api, me: 'boss', onSignedOut: vi.fn() });
		await page.getByRole('button', { name: 'Reset password for kai' }).click();
		expect(confirm).toHaveBeenCalledOnce();
		await page.getByRole('button', { name: 'Copy password' }).click();
		expect(writeText).toHaveBeenCalledWith('wxyz-2345-6789-abcd');
		confirm.mockRestore();
		writeText.mockRestore();
	});
});
