import { E2E_PASSWORD, E2E_USER } from './credentials';
import { expect, expectAccessible, signIn, test } from './fixtures';

test.describe('signing in', () => {
	test('visitors are sent to the login page and come back afterwards', async ({ page }) => {
		await page.goto('/?from=bookmark');
		await expect(page).toHaveURL('/login?next=%2F%3Ffrom%3Dbookmark');

		await signIn(page);

		await expect(page).toHaveURL('/?from=bookmark');
		await expect(page.getByText(`Signed in as ${E2E_USER}`)).toBeVisible();
	});

	test('deep links survive the login round trip', async ({ page }) => {
		await page.goto('/sheet/42?tab=spells');
		await expect(page).toHaveURL('/login?next=%2Fsheet%2F42%3Ftab%3Dspells');
		await signIn(page);
		await expect(page).toHaveURL('/sheet/42?tab=spells');
	});

	test('the login form is one password managers recognise', async ({ page }) => {
		await page.goto('/login');
		const form = page.locator('form[method="post"][action="/login"]');
		await expect(form.locator('input[autocomplete="username"]')).toHaveAttribute(
			'name',
			'username'
		);
		await expect(
			form.locator('input[type="password"][autocomplete="current-password"]')
		).toHaveAttribute('name', 'password');
		await expect(form.getByRole('button', { name: 'Sign in' })).toHaveAttribute('type', 'submit');
	});

	test('the login page is accessible', async ({ page }) => {
		await page.goto('/login');
		await expectAccessible(page);
	});

	test('a wrong password says so, keeps the username and stays accessible', async ({ page }) => {
		await page.goto('/login');
		await signIn(page, E2E_USER, 'definitely-wrong');

		await expect(page.getByRole('alert')).toHaveText('Incorrect username or password.');
		await expect(page.getByLabel('Username')).toHaveValue(E2E_USER);
		await expect(page.getByLabel('Password')).toHaveValue('');
		await expectAccessible(page);
	});

	test('works with the keyboard alone', async ({ page }) => {
		await page.goto('/login');
		await page.keyboard.press('Tab');
		await expect(page.getByLabel('Username')).toBeFocused();
		await page.keyboard.type(E2E_USER);
		await page.keyboard.press('Tab');
		await expect(page.getByLabel('Password')).toBeFocused();
		await page.keyboard.type(E2E_PASSWORD);
		await page.keyboard.press('Enter');

		await expect(page.getByText(`Signed in as ${E2E_USER}`)).toBeVisible();
	});

	test('usernames are not case-sensitive', async ({ page }) => {
		await page.goto('/login');
		await signIn(page, `  ${E2E_USER.toUpperCase()} `);
		await expect(page.getByText(`Signed in as ${E2E_USER}`)).toBeVisible();
	});
});

test.describe('signed in', () => {
	test('the home page is accessible', async ({ signedIn }) => {
		await expectAccessible(signedIn);
	});

	test('sessions survive a reload', async ({ signedIn }) => {
		await signedIn.reload();
		await expect(signedIn.getByText(`Signed in as ${E2E_USER}`)).toBeVisible();
	});

	test('signing out ends the session', async ({ signedIn }) => {
		await signedIn.getByRole('button', { name: 'Sign out' }).click();
		await expect(signedIn).toHaveURL('/login');

		await signedIn.goto('/');
		await expect(signedIn).toHaveURL('/login?next=%2F');
	});
});

test.describe('api', () => {
	test('refuses requests without a session', async ({ request }) => {
		const res = await request.get('/api/v1/me');
		expect(res.status()).toBe(401);
		expect(await res.json()).toEqual({ error: 'Not signed in.' });
	});

	test('refuses cross-site form posts', async ({ request }) => {
		const res = await request.post('/logout', { headers: { origin: 'https://evil.example' } });
		expect(res.status()).toBe(403);
	});

	test('health check is public', async ({ request }) => {
		const res = await request.get('/healthz');
		expect(res.status()).toBe(200);
		expect(await res.text()).toBe('ok');
	});
});

test.describe('hardening', () => {
	test('pages are served with a strict security policy', async ({ signedIn }) => {
		const res = await signedIn.request.get('/');
		const headers = res.headers();
		expect(headers['content-security-policy']).toContain("script-src 'self' 'sha256-");
		expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
		expect(headers['x-content-type-options']).toBe('nosniff');
		expect(headers['cache-control']).toBe('no-store');
		// The app really runs under that policy (the fixture fails on violations).
		await signedIn.reload();
		await expect(signedIn.getByText(`Signed in as ${E2E_USER}`)).toBeVisible();
	});

	test('repeated wrong passwords are slowed down, politely', async ({ page }) => {
		await page.goto('/login');
		const user = `limit-${test.info().project.name}`;
		for (let i = 0; i < 5; i++) await signIn(page, user, 'wrong-password');
		await signIn(page, user, 'wrong-password');
		const alert = page.getByRole('alert');
		await expect(alert).toContainText('Too many sign-in attempts');
		await expect(page.getByLabel('Username')).toHaveValue(user);
		await expectAccessible(page);
	});
});
