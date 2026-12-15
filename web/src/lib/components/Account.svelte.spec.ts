import { page } from 'vitest/browser';
import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { ApiError, NotSignedInError, type Me } from '#lib/api.js';
import Account from './Account.svelte';

describe('Account.svelte', () => {
	it('shows a loading state, then the user and a sign-out form', async () => {
		let resolve!: (v: Me) => void;
		const load = () => new Promise<Me>((r) => (resolve = r));
		await render(Account, { load, onSignedOut: vi.fn() });

		await expect.element(page.getByText('Loading…')).toBeInTheDocument();
		resolve({ username: 'karsten', role: 'user' });

		await expect.element(page.getByText('karsten')).toBeInTheDocument();
		const button = page.getByRole('button', { name: 'Sign out' });
		await expect.element(button).toBeInTheDocument();
		const form = button.element().closest('form');
		expect(form?.getAttribute('method')).toBe('post');
		expect(form?.getAttribute('action')).toBe('/logout');
	});

	it('links admins to the user management page, and only admins', async () => {
		const screen = await render(Account, {
			load: () => Promise.resolve<Me>({ username: 'boss', role: 'admin' }),
			onSignedOut: vi.fn()
		});
		const link = page.getByRole('link', { name: 'Manage users' });
		await expect.element(link).toHaveAttribute('href', '/admin');
		await screen.unmount();

		await render(Account, {
			load: () => Promise.resolve<Me>({ username: 'kai', role: 'user' }),
			onSignedOut: vi.fn()
		});
		await expect.element(page.getByText('kai')).toBeInTheDocument();
		await expect.element(page.getByRole('link', { name: 'Manage users' })).not.toBeInTheDocument();
	});

	it('hands off to onSignedOut when there is no session', async () => {
		const onSignedOut = vi.fn();
		await render(Account, { load: () => Promise.reject(new NotSignedInError()), onSignedOut });
		await vi.waitFor(() => expect(onSignedOut).toHaveBeenCalledOnce());
	});

	it('shows server errors and recovers on retry', async () => {
		const load = vi
			.fn()
			.mockRejectedValueOnce(new ApiError('The database is unavailable.', 503))
			.mockResolvedValueOnce({ username: 'karsten', role: 'user' });
		await render(Account, { load, onSignedOut: vi.fn() });

		await expect.element(page.getByRole('alert')).toHaveTextContent('The database is unavailable.');
		await page.getByRole('button', { name: 'Retry' }).click();
		await expect.element(page.getByText('karsten')).toBeInTheDocument();
		expect(load).toHaveBeenCalledTimes(2);
	});

	it('shows something sensible even for non-Error rejections', async () => {
		// Deliberately not an Error: the component must still show something useful.
		// eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
		await render(Account, { load: () => Promise.reject('plain string'), onSignedOut: vi.fn() });
		await expect.element(page.getByRole('alert')).toHaveTextContent('plain string');
	});
});
