import { expect, expectAccessible, signIn, test } from './fixtures';

/** A fresh, valid username per test and browser project. */
const uniqueName = (prefix: string) =>
	`${prefix}-${test.info().project.name}-${Math.random().toString(36).slice(2, 8)}`;

test.describe('characters', () => {
	test('create a character, fill it in, and it is calculated and saved', async ({
		signedIn: page
	}) => {
		await expect(page.getByRole('heading', { name: 'Your characters' })).toBeVisible();
		await page.getByRole('button', { name: 'New character' }).click();
		await expect(page).toHaveURL(/\/characters\/[0-9a-f-]{36}$/);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Unnamed character');
		await expectAccessible(page);

		const name = uniqueName('Harsko');
		await page.getByRole('textbox', { name: 'Name' }).fill(name);
		await page.getByRole('combobox', { name: 'Race', exact: true }).selectOption('Half-orc');
		await page.getByRole('combobox', { name: '+2 to one ability score' }).selectOption('Strength');
		await page.getByRole('spinbutton', { name: 'Strength base score' }).fill('15');
		await page.getByRole('spinbutton', { name: 'Dexterity base score' }).fill('12');

		// 15 + 2 (half-orc) = 17 → +3.
		const modifier = page.getByRole('button', { name: /^Strength modifier: \+3\./ });
		await expect(modifier).toBeVisible();
		await expect(page.getByRole('button', { name: /^Strength score: 17\./ })).toBeVisible();
		await expect(page.getByRole('status')).toHaveText('All changes saved');

		// The number explains itself, with the rule.
		await modifier.click();
		const panel = page.getByRole('dialog', { name: 'Strength modifier: +3' });
		await expect(panel).toBeVisible();
		await expect(panel.getByRole('rowheader', { name: 'Strength 17' })).toBeVisible();
		await expect(panel.getByRole('link', { name: /Core Rulebook pg\. 17/ })).toBeVisible();
		await expectAccessible(page); // with the panel open
		await page.keyboard.press('Escape');
		await expect(panel).toBeHidden();

		// Everything survives a reload.
		await page.reload();
		await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
		await expect(page.getByRole('combobox', { name: 'Race', exact: true })).toHaveValue('Half-orc');
		await expect(page.getByRole('button', { name: /^Strength modifier: \+3\./ })).toBeVisible();
		await expect(page.getByRole('button', { name: /^Dexterity modifier: \+1\./ })).toBeVisible();

		// And it's in the list, with its race.
		await page.getByRole('link', { name: '← Your characters' }).click();
		const row = page.getByTestId('character').filter({ hasText: name });
		await expect(row).toContainText('Half-orc');
		await expectAccessible(page);
	});

	test('identity is checked against the rulebook, and age changes abilities', async ({
		signedIn: page
	}) => {
		await page.getByRole('button', { name: 'New character' }).click();
		await page.getByRole('textbox', { name: 'Name' }).fill(uniqueName('Thora'));
		await page.getByRole('combobox', { name: 'Race', exact: true }).selectOption('Dwarf');
		await page.getByRole('combobox', { name: 'Alignment' }).selectOption('Lawful Good');
		await page.getByRole('spinbutton', { name: 'Strength base score' }).fill('14');

		const age = page.getByRole('spinbutton', { name: 'Age (years)' });
		await age.fill('-5');
		await expect(age).toHaveAccessibleDescription(/Age can't be negative\./);
		await age.fill('20');
		await expect(age).toHaveAccessibleDescription(/Younger than an adult dwarf \(40 years\)/);
		await expectAccessible(page); // with problems showing
		await age.fill('130');
		await expect(age).toHaveAccessibleDescription(/Middle age/);
		await expect(page.getByRole('button', { name: /^Strength score: 13\./ })).toBeVisible();

		// No gender yet: either row of Table 7-3 can be rolled.
		await expect(page.getByRole('button', { name: 'Roll using the female row' })).toBeVisible();
		await page.getByRole('combobox', { name: 'Gender' }).selectOption('Female');
		const roll = page.getByRole('button', { name: 'Roll height and weight' });
		await roll.click();
		// Female dwarf, Table 7-3: 3 ft. 9 in. to 4 ft. 3 in.
		const feet = Number(await page.getByRole('spinbutton', { name: 'Height, feet' }).inputValue());
		const inches = Number(
			await page.getByRole('spinbutton', { name: 'Height, inches' }).inputValue()
		);
		expect(feet * 12 + inches).toBeGreaterThanOrEqual(45);
		expect(feet * 12 + inches).toBeLessThanOrEqual(51);
		await expect(page.getByRole('spinbutton', { name: 'Weight (lbs.)' })).toHaveAttribute(
			'aria-invalid',
			'false'
		);
		await expect(page.getByRole('status')).toHaveText('All changes saved');

		await page.reload();
		await expect(page.getByRole('combobox', { name: 'Alignment' })).toHaveValue('Lawful Good');
		await expect(age).toHaveValue('130');
		await expect(page.getByRole('button', { name: /^Strength score: 13\./ })).toBeVisible();
	});

	test('levels drive hit points, saves and attack', async ({ signedIn: page }) => {
		await page.getByRole('button', { name: 'New character' }).click();
		await page.getByRole('textbox', { name: 'Name' }).fill(uniqueName('Valeros'));
		await page.getByRole('spinbutton', { name: 'Constitution base score' }).fill('14');
		await page.getByRole('spinbutton', { name: 'Strength base score' }).fill('16');
		await page.getByRole('combobox', { name: 'Favored class' }).selectOption('Fighter');
		await page.getByRole('button', { name: 'Add a level' }).click();
		await page.getByRole('combobox', { name: '1st level class' }).selectOption('Fighter');
		await page.getByRole('button', { name: 'Add a level' }).click();
		await page.getByRole('spinbutton', { name: '2nd level Hit Die roll' }).fill('6');
		await page
			.getByRole('combobox', { name: '2nd level favored class bonus' })
			.selectOption('+1 hit point');
		// 10 + 6 + Con +2 × 2 + favored 1.
		await expect(page.getByRole('button', { name: /^Hit points: 21\./ })).toBeVisible();
		await expect(page.getByRole('button', { name: /^Base attack bonus: \+2\./ })).toBeVisible();
		await expect(page.getByRole('button', { name: /^Fortitude save: \+5\./ })).toBeVisible();
		await expect(page.getByRole('status')).toHaveText('All changes saved');
		await expectAccessible(page);
		await page.reload();
		await expect(page.getByRole('button', { name: /^Hit points: 21\./ })).toBeVisible();
	});

	test('deleting a character asks first', async ({ signedIn: page }) => {
		await page.getByRole('button', { name: 'New character' }).click();
		const name = uniqueName('Doomed');
		await page.getByRole('textbox', { name: 'Name' }).fill(name);
		await expect(page.getByRole('status')).toHaveText('All changes saved');
		await page.getByRole('link', { name: '← Your characters' }).click();

		const del = page.getByRole('button', { name: `Delete ${name}` });
		page.once('dialog', (d) => void d.dismiss());
		await del.click();
		await expect(page.getByRole('link', { name })).toBeVisible();
		page.once('dialog', (d) => void d.accept());
		await del.click();
		await expect(page.getByRole('link', { name })).toHaveCount(0);
		await page.reload();
		await expect(page.getByRole('heading', { name: 'Your characters' })).toBeVisible();
		await expect(page.getByRole('link', { name })).toHaveCount(0);
	});

	test('nobody else can open your character, even with its address', async ({
		signedIn: page,
		browser
	}) => {
		await page.getByRole('button', { name: 'New character' }).click();
		await page.getByRole('textbox', { name: 'Name' }).fill('Private');
		await expect(page.getByRole('status')).toHaveText('All changes saved');
		const url = page.url();
		const id = url.split('/').at(-1) as string;

		// A second ordinary user, made by the admin (the e2e user).
		const other = uniqueName('snoop');
		const created = await page.request.post('/api/v1/admin/users', { data: { username: other } });
		expect(created.status()).toBe(201);
		const { password } = (await created.json()) as { password: string };

		const ctx = await browser.newContext();
		const snoop = await ctx.newPage();
		await snoop.goto('/login');
		await signIn(snoop, other, password);
		await expect(snoop.getByText(`Signed in as ${other}`)).toBeVisible();
		await expect(snoop.getByText('No characters yet.')).toBeVisible();

		await snoop.goto(url);
		await expect(snoop.getByRole('alert')).toHaveText('Not found.');
		await expectAccessible(snoop);
		for (const res of [
			await snoop.request.get(`/api/v1/characters/${id}`),
			await snoop.request.put(`/api/v1/characters/${id}`, {
				data: { revision: 1, data: { name: 'pwned' } }
			}),
			await snoop.request.delete(`/api/v1/characters/${id}`)
		]) {
			expect(res.status()).toBe(404);
		}
		await ctx.close();

		// Still intact for the owner.
		await page.reload();
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Private');
	});

	test('the sheet works with the keyboard alone', async ({ signedIn: page }) => {
		await page.getByRole('button', { name: 'New character' }).click();
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Unnamed character');
		await page.getByRole('spinbutton', { name: 'Wisdom base score' }).focus();
		await page.keyboard.type('14');
		await page.keyboard.press('Tab'); // to Wisdom score
		await page.keyboard.press('Tab'); // to Wisdom modifier
		await expect(page.getByRole('button', { name: /^Wisdom modifier: \+2\./ })).toBeFocused();
		await page.keyboard.press('Enter');
		await expect(page.getByRole('dialog', { name: 'Wisdom modifier: +2' })).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.getByRole('dialog', { name: 'Wisdom modifier: +2' })).toBeHidden();
	});
});
