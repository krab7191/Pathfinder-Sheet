import AxeBuilder from '@axe-core/playwright';
import { expect, test as base, type Page } from '@playwright/test';
import { E2E_PASSWORD, E2E_USER } from './credentials';

export { expect };

/** Fail the test if the page has any WCAG 2.2 A/AA violation. */
export async function expectAccessible(page: Page) {
	const results = await new AxeBuilder({ page })
		.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
		.analyze();
	expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
}

export async function signIn(page: Page, username = E2E_USER, password = E2E_PASSWORD) {
	await page.getByLabel('Username').fill(username);
	await page.getByLabel('Password').fill(password);
	await page.getByRole('button', { name: 'Sign in' }).click();
}

export const test = base.extend<{ signedIn: Page }>({
	/**
	 * Every test fails if the page breaks the Content-Security-Policy or throws.
	 * This is what catches a framework upgrade that changes SvelteKit's inline
	 * bootstrap script in a way the server's CSP hash doesn't cover.
	 */
	page: async ({ page }, use) => {
		const problems: string[] = [];
		page.on('console', (msg) => {
			if (/content security policy/i.test(msg.text())) problems.push(`CSP: ${msg.text()}`);
		});
		page.on('pageerror', (err) => problems.push(`Uncaught: ${err.message}`));
		await use(page);
		expect(problems, problems.join('\n')).toEqual([]);
	},
	/** A page that has already signed in and is on the home screen. */
	signedIn: async ({ page }, use) => {
		await page.goto('/login');
		await signIn(page);
		await expect(page.getByText(`Signed in as ${E2E_USER}`)).toBeVisible();
		await use(page);
	}
});
