import { E2E_USER } from './credentials';
import { expect, expectAccessible, signIn, test } from './fixtures';

/** A fresh, valid username per test and browser project. */
const uniqueName = (prefix: string) =>
	`${prefix}-${test.info().project.name}-${Math.random().toString(36).slice(2, 8)}`;

test.describe('managing users', () => {
	test('an admin adds a tester, who signs in with the generated password', async ({
		signedIn: page,
		browser
	}) => {
		await page.getByRole('link', { name: 'Manage users' }).click();
		await expect(page).toHaveURL('/admin');
		await expect(page.getByRole('heading', { name: 'Users', level: 1 })).toBeVisible();
		await expect(page.getByRole('rowheader', { name: `${E2E_USER} (you)` })).toBeVisible();
		await expectAccessible(page);

		const name = uniqueName('tester');
		await page.getByLabel('Username').fill(name);
		await page.getByRole('button', { name: 'Add user' }).click();
		const password = (await page.getByTestId('handover-password').textContent()) ?? '';
		expect(password).toMatch(/^[a-z2-9]{4}(-[a-z2-9]{4}){3}$/);
		await expect(page.getByRole('rowheader', { name })).toBeVisible();
		await expectAccessible(page); // with the handover panel open

		// The tester, in their own browser.
		const testerContext = await browser.newContext();
		const tester = await testerContext.newPage();
		await tester.goto('/login');
		await signIn(tester, name, password);
		await expect(tester.getByText(`Signed in as ${name}`)).toBeVisible();
		await expect(tester.getByRole('link', { name: 'Manage users' })).toHaveCount(0);

		// They can't use the admin page, even by typing the address.
		await tester.goto('/admin');
		await expect(tester.getByText('This page is for admins.')).toBeVisible();
		const api = await tester.request.get('/api/v1/admin/users');
		expect(api.status()).toBe(404);
		await expectAccessible(tester);
		await testerContext.close();
	});

	test('disabling a user cuts them off on their next click', async ({
		signedIn: page,
		browser
	}) => {
		page.on('dialog', (d) => void d.accept());
		await page.goto('/admin');
		const name = uniqueName('leaver');
		await page.getByLabel('Username').fill(name);
		await page.getByRole('button', { name: 'Add user' }).click();
		const password = (await page.getByTestId('handover-password').textContent()) ?? '';

		const ctx = await browser.newContext();
		const leaver = await ctx.newPage();
		await leaver.goto('/login');
		await signIn(leaver, name, password);
		await expect(leaver.getByText(`Signed in as ${name}`)).toBeVisible();

		await page.getByRole('button', { name: `Disable ${name}` }).click();
		await expect(page.getByTestId(`account-${name}`)).toContainText('Disabled');

		await leaver.reload();
		await expect(leaver).toHaveURL(/\/login\?next=/);
		await signIn(leaver, name, password);
		await expect(leaver.getByRole('alert')).toHaveText('Incorrect username or password.');
		await ctx.close();

		// Clean up: remove them (also exercises the confirm dialog path).
		await page.getByRole('button', { name: `Remove ${name}` }).click();
		await expect(page.getByTestId(`account-${name}`)).toHaveCount(0);
	});

	test('the admin page works with the keyboard alone', async ({ signedIn: page }) => {
		await page.goto('/admin');
		await page.getByLabel('Username').focus();
		const name = uniqueName('keys');
		await page.keyboard.type(name);
		await page.keyboard.press('Enter');
		await expect(page.getByTestId('handover')).toContainText(`New user for ${name}`);
		await page.getByRole('button', { name: 'Done' }).focus();
		await page.keyboard.press('Enter');
		await expect(page.getByTestId('handover')).toHaveCount(0);
	});
});
