import { page, userEvent, type Locator } from 'vitest/browser';
import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { ApiError, NotSignedInError, type Character, type CharactersApi } from '#lib/api.js';
import type { Timers } from '#lib/saver.js';
import { ABILITIES, ABILITY_NAMES, blankSheet, type Sheet } from '#lib/rules/sheet.js';
import { RACES } from '#lib/rules/races.js';
import { ALIGNMENTS, GENDERS } from '#lib/rules/vitals.js';
import { CLASSES, CLASS_IDS } from '#lib/rules/classes.js';
import SheetEditor from './SheetEditor.svelte';

const character = (data: unknown, revision = 3): Character => ({
	id: 'c1',
	name: 'Harsko',
	data: data as Character['data'],
	revision,
	created_at: '2026-12-15T10:00:00Z',
	updated_at: '2026-12-15T10:00:00Z'
});

function harsko(): Sheet {
	const s = blankSheet();
	s.name = 'Harsko';
	return s;
}

/** Timers fired by hand, so saves happen exactly when the test says. */
function manualTimers() {
	let next: (() => void) | null = null;
	const timers: Timers = {
		set: (fn) => (next = fn),
		clear: () => (next = null)
	};
	return {
		timers,
		fire: () => {
			const fn = next;
			next = null;
			fn?.();
		}
	};
}

function fakeApi(data: unknown = harsko(), overrides: Partial<CharactersApi> = {}): CharactersApi {
	let revision = 3;
	return {
		list: vi.fn(() => Promise.resolve([])),
		create: vi.fn(() => Promise.resolve(character({}))),
		get: vi.fn(() => Promise.resolve(character(data, revision))),
		save: vi.fn<CharactersApi['save']>((_id, _rev, d) => Promise.resolve(character(d, ++revision))),
		remove: vi.fn(() => Promise.resolve()),
		...overrides
	};
}

const expectText = (locator: Locator, text: string) =>
	expect.poll(() => locator.query()?.textContent ?? '').toContain(text);

async function show(api: CharactersApi, extra: { random?: () => number } = {}) {
	const t = manualTimers();
	const props = { api, id: 'c1', onSignedOut: vi.fn(), timers: t.timers, delayMs: 10, ...extra };
	const screen = await render(SheetEditor, props);
	await expect.element(page.getByRole('heading', { level: 1 })).toBeInTheDocument();
	return { ...props, t, screen };
}

const status = () => page.getByRole('status');
const lastSaved = (api: CharactersApi) =>
	vi.mocked(api.save).mock.calls.at(-1) as [string, number, Sheet];

describe('SheetEditor.svelte', () => {
	it('loads the sheet and saves edits after a pause, naming the revision', async () => {
		let resolve!: (c: Character) => void;
		const api = fakeApi(harsko(), { get: () => new Promise((r) => (resolve = r)) });
		const t = manualTimers();
		await render(SheetEditor, { api, id: 'c1', onSignedOut: vi.fn(), timers: t.timers });
		await expect.element(page.getByText('Loading…')).toBeInTheDocument();
		expect(document.title).toBe('Loading character · charsheet');
		resolve(character(harsko()));
		await expect.element(page.getByRole('heading', { level: 1 })).toHaveTextContent('Harsko');
		await expect.element(status()).toHaveTextContent('All changes saved');

		const name = page.getByRole('textbox', { name: 'Name' });
		await name.fill('Harsko the Red');
		await expect
			.element(page.getByRole('heading', { level: 1 }))
			.toHaveTextContent('Harsko the Red');
		await expect.poll(() => document.title).toBe('Harsko the Red · charsheet');
		await expect.element(status()).toHaveTextContent('Unsaved changes…');
		expect(api.save).not.toHaveBeenCalled();
		t.fire();
		await expect.element(status()).toHaveTextContent('All changes saved');
		const [id, revision, data] = lastSaved(api);
		expect([id, revision, data.name, data.schema]).toEqual(['c1', 3, 'Harsko the Red', 2]);
	});

	it('the race and ability lists match the rules data exactly', async () => {
		await show(fakeApi());
		const options = (name: string) =>
			Array.from(
				(page.getByRole('combobox', { name }).element() as HTMLSelectElement).options,
				(o) => o.text
			);
		expect(options('Race')).toEqual(['Choose a race', ...Object.values(RACES).map((r) => r.name)]);
		await page.getByRole('combobox', { name: 'Race' }).selectOptions('Human');
		expect(options('+2 to one ability score')).toEqual([
			'Choose an ability',
			...ABILITIES.map((a) => ABILITY_NAMES[a])
		]);
	});

	it('an empty name shows as Unnamed character', async () => {
		await show(fakeApi(blankSheet()));
		await expect
			.element(page.getByRole('heading', { level: 1 }))
			.toHaveTextContent('Unnamed character');
		await expect.poll(() => document.title).toBe('Unnamed character · charsheet');
	});

	it('identity fields and notes are saved', async () => {
		const api = fakeApi();
		const { t } = await show(api);
		await page.getByRole('combobox', { name: 'Alignment' }).selectOptions('Chaotic Neutral');
		await page.getByRole('textbox', { name: 'Deity' }).fill('The Forge');
		await page.getByRole('textbox', { name: 'Notes' }).fill('Hates boats');
		t.fire();
		await expect.poll(() => vi.mocked(api.save).mock.calls.length).toBe(1);
		expect(lastSaved(api)[2]).toMatchObject({
			identity: { alignment: 'cn', deity: 'The Forge' },
			notes: 'Hates boats'
		});
		await page.getByRole('combobox', { name: 'Alignment' }).selectOptions('Choose an alignment');
		t.fire();
		await expect.poll(() => lastSaved(api)[2].identity.alignment).toBeNull();
	});

	it('the alignment and gender lists match the rules data exactly', async () => {
		await show(fakeApi());
		const options = (name: string) =>
			Array.from(
				(page.getByRole('combobox', { name }).element() as HTMLSelectElement).options,
				(o) => o.text
			);
		expect(options('Alignment')).toEqual(['Choose an alignment', ...Object.values(ALIGNMENTS)]);
		expect(options('Gender')).toEqual(['Choose a gender', ...Object.values(GENDERS)]);
	});

	it('free-text fields have sensible length limits', async () => {
		await show(fakeApi());
		const limit = (name: string) =>
			page.getByRole('textbox', { name }).element().getAttribute('maxlength');
		expect(['Name', 'Player', 'Deity', 'Homeland', 'Hair', 'Eyes'].map(limit)).toEqual([
			'100',
			'60',
			'60',
			'60',
			'30',
			'30'
		]);
	});

	describe('base scores and level-ups', () => {
		const base = () => page.getByRole('spinbutton', { name: 'Strength base score' });

		it('a base outside 3–18 is refused, explained, and not saved', async () => {
			const api = fakeApi();
			const { t } = await show(api);
			for (const v of ['99', '2', '1.5']) {
				await base().fill(v);
				await expect
					.element(base())
					.toHaveAccessibleDescription('Strength: a base score is a whole number from 3 to 18.');
				await expect.element(base()).toHaveAttribute('aria-invalid', 'true');
			}
			t.fire();
			expect(api.save).not.toHaveBeenCalled();
			await base().fill('18');
			await expect.element(base()).toHaveAttribute('aria-invalid', 'false');
			await expect.element(base()).not.toHaveAttribute('aria-describedby');
			t.fire();
			await expect.poll(() => lastSaved(api)[2].abilities.str.base).toBe(18);
		});

		it('a saved base outside the range (an old import) is flagged, not hidden', async () => {
			const s = harsko();
			s.abilities.con.base = 25;
			await show(fakeApi(s));
			const con = page.getByRole('spinbutton', { name: 'Constitution base score' });
			await expect.element(con).toHaveAttribute('aria-invalid', 'true');
			await expect.element(con).toHaveAccessibleDescription(/the saved base 25 is outside 3–18/);
		});

		it('level-up slots add to the score, past 18', async () => {
			const s = harsko();
			s.abilities.str.base = 18;
			s.levels = Array.from({ length: 8 }, () => ({
				class: 'fighter' as const,
				hp: 5,
				favored: null
			}));
			const api = fakeApi(s);
			const { t } = await show(api);
			const slot = (n: string) => page.getByRole('combobox', { name: `${n} level` });
			const options = Array.from(
				(slot('4th').element() as HTMLSelectElement).options,
				(o) => o.text
			);
			expect(options).toEqual(['Not yet', ...ABILITIES.map((a) => ABILITY_NAMES[a])]);
			await slot('4th').selectOptions('Strength');
			await slot('8th').selectOptions('Strength');
			const score = page.getByRole('button', { name: /^Strength score: 20\./ });
			await score.click();
			const panel = page.getByRole('dialog', { name: 'Strength score: 20' });
			await expect
				.element(panel.getByRole('rowheader', { name: 'Level-up increases (4th, 8th level)' }))
				.toBeVisible();
			await expect
				.element(panel.getByRole('link', { name: 'Core Rulebook pg. 30, Table 3-1' }))
				.toBeVisible();
			await userEvent.keyboard('{Escape}');
			t.fire();
			await expect.poll(() => lastSaved(api)[2].levelUps).toEqual(['str', 'str', null, null, null]);
			await slot('8th').selectOptions('Not yet');
			t.fire();
			await expect.poll(() => lastSaved(api)[2].levelUps[1]).toBeNull();
		});
	});

	describe('classes and levels', () => {
		const add = () => page.getByRole('button', { name: 'Add a level' });
		const classOf = (n: string) => page.getByRole('combobox', { name: `${n} level class` });
		const stat = (name: RegExp) => page.getByRole('button', { name });

		it('level-up slots open only at the level that grants them', async () => {
			await show(fakeApi());
			const slot = page.getByRole('combobox', { name: '4th level' });
			await expect.element(slot).toBeDisabled();
			await expect.element(page.getByText('Add a level to see these.')).toBeVisible();
			for (let i = 0; i < 4; i++) await add().click();
			await expect.element(slot).toBeEnabled();
			await expect.element(page.getByRole('combobox', { name: '8th level' })).toBeDisabled();
		});

		it('the class lists match the rules data exactly', async () => {
			await show(fakeApi());
			await add().click();
			const names = ['Choose a class', ...CLASS_IDS.map((c) => CLASSES[c].name)];
			const options = (name: string) =>
				Array.from(
					(page.getByRole('combobox', { name }).element() as HTMLSelectElement).options,
					(o) => o.text
				);
			expect(options('1st level class')).toEqual(names);
			expect(options('Favored class')).toEqual([
				'Choose a favored class',
				...CLASS_IDS.map((c) => CLASSES[c].name)
			]);
		});

		it('builds a fighter 2 and calculates everything from the levels', async () => {
			const s = harsko();
			s.abilities.con.base = 14;
			s.abilities.dex.base = 12;
			s.abilities.wis.base = 10;
			s.abilities.int.base = 10;
			const api = fakeApi(s);
			const { t } = await show(api, { random: () => 0.5 });
			await add().click();
			await classOf('1st').selectOptions('Fighter');
			await expect.element(page.getByText('d10: 10 (maximum)')).toBeVisible();
			await expect.element(stat(/^Hit points: 12\./)).toBeVisible();
			await add().click();
			// The next level starts as the same class.
			await expect.element(classOf('2nd')).toHaveValue('Fighter');
			await expect.element(page.getByText('Needs the Hit Die for 2nd level.')).toBeVisible();
			const roll = page.getByRole('spinbutton', { name: '2nd level Hit Die roll' });
			await roll.fill('11');
			await expect
				.element(roll)
				.toHaveAccessibleDescription('2nd level: a d10 roll is a whole number from 1 to 10.');
			await roll.fill('0');
			await expect.element(roll).toHaveAttribute('aria-invalid', 'true');
			await roll.fill('7');
			await expect.element(roll).toHaveAttribute('aria-invalid', 'false');
			// 10 + 7 + Con 2 × 2.
			await expect.element(stat(/^Hit points: 21\./)).toBeVisible();
			await expect.element(stat(/^Base attack bonus: \+2\./)).toBeVisible();
			await expect.element(stat(/^Fortitude save: \+5\./)).toBeVisible();
			await expect.element(stat(/^Reflex save: \+1\./)).toBeVisible();
			await expect.element(stat(/^Will save: 0\./)).toBeVisible();
			await expect.element(stat(/^Skill ranks: 4\./)).toBeVisible();
			await stat(/^Fortitude save/).click();
			await expect
				.element(page.getByRole('rowheader', { name: 'Fighter 2 (good save)' }))
				.toBeVisible();
			await userEvent.keyboard('{Escape}');
			t.fire();
			await expect
				.poll(() => lastSaved(api)[2].levels)
				.toEqual([
					{ class: 'fighter', hp: null, favored: null },
					{ class: 'fighter', hp: 7, favored: null }
				]);
			await roll.fill('');
			await expect
				.element(page.getByRole('button', { name: 'Roll missing Hit Dice' }))
				.toBeVisible();
			await page.getByRole('button', { name: 'Roll missing Hit Dice' }).click();
			await expect.element(roll).toHaveValue(6);
		});

		it('favored class levels choose +1 hit point or skill rank', async () => {
			const s = harsko();
			s.levels = [{ class: 'rogue', hp: null, favored: null }];
			const api = fakeApi(s);
			const { t } = await show(api);
			const bonus = page.getByRole('combobox', { name: '1st level favored class bonus' });
			await expect.element(bonus).not.toBeInTheDocument();
			await page.getByRole('combobox', { name: 'Favored class' }).selectOptions('Rogue');
			await bonus.selectOptions('+1 hit point');
			await expect.element(stat(/^Hit points: 9\./)).toBeVisible();
			await bonus.selectOptions('+1 skill rank');
			await expect.element(stat(/^Skill ranks: 9\./)).toBeVisible();
			t.fire();
			await expect
				.poll(() => lastSaved(api)[2])
				.toMatchObject({
					favoredClass: 'rogue',
					levels: [{ class: 'rogue', hp: null, favored: 'skill' }]
				});
			await bonus.selectOptions('Choose a bonus');
			t.fire();
			await expect.poll(() => lastSaved(api)[2].levels[0].favored).toBeNull();
			await page
				.getByRole('combobox', { name: 'Favored class' })
				.selectOptions('Choose a favored class');
			await expect.element(bonus).not.toBeInTheDocument();
		});

		it('changing class drops a roll too big for the new Hit Die; removing levels works', async () => {
			const s = harsko();
			s.levels = [
				{ class: 'barbarian', hp: null, favored: null },
				{ class: 'barbarian', hp: 11, favored: null }
			];
			const api = fakeApi(s);
			const { t } = await show(api);
			await classOf('2nd').selectOptions('Barbarian');
			await expect
				.element(page.getByRole('spinbutton', { name: '2nd level Hit Die roll' }))
				.toHaveValue(11);
			await classOf('2nd').selectOptions('Wizard');
			await expect
				.element(page.getByRole('spinbutton', { name: '2nd level Hit Die roll' }))
				.toHaveValue(null);
			await classOf('2nd').selectOptions('Choose a class');
			await expect.element(page.getByText('2nd level has no class yet.')).toBeVisible();
			await expect.element(page.getByText('Every level needs a class.')).toBeVisible();
			await page.getByRole('button', { name: 'Remove last level' }).click();
			await page.getByRole('button', { name: 'Remove last level' }).click();
			await expect
				.element(page.getByText('No levels yet. Add 1st level to choose a class.'))
				.toBeVisible();
			await expect.element(page.getByRole('button', { name: 'Remove last level' })).toBeDisabled();
			t.fire();
			await expect.poll(() => lastSaved(api)[2].levels).toEqual([]);
		});

		it('a bad roll message goes away when its level is removed', async () => {
			const s = harsko();
			s.levels = [
				{ class: 'wizard', hp: null, favored: null },
				{ class: 'wizard', hp: null, favored: null }
			];
			await show(fakeApi(s));
			await page.getByRole('spinbutton', { name: '2nd level Hit Die roll' }).fill('9');
			await expect
				.element(page.getByText('2nd level: a d6 roll is a whole number from 1 to 6.'))
				.toBeVisible();
			await page.getByRole('button', { name: 'Remove last level' }).click();
			await expect
				.element(page.getByText('2nd level: a d6 roll is a whole number from 1 to 6.'))
				.not.toBeInTheDocument();
		});

		it('flags a class the alignment forbids, and stops at 20 levels', async () => {
			const s = harsko();
			s.identity.alignment = 'ce';
			s.levels = Array.from({ length: 19 }, () => ({
				class: 'paladin' as const,
				hp: 6,
				favored: null
			}));
			await show(fakeApi(s));
			await expect
				.element(page.getByRole('list', { name: 'Rules problems' }))
				.toHaveTextContent('Paladins must be lawful good; this character is Chaotic Evil.');
			await add().click();
			await expect.element(add()).toBeDisabled();
			await expect.element(page.getByTestId('level-20')).toBeVisible();
		});
	});

	describe('age, height and weight', () => {
		const age = () => page.getByRole('spinbutton', { name: 'Age (years)' });
		const feet = () => page.getByRole('spinbutton', { name: 'Height, feet' });
		const inches = () => page.getByRole('spinbutton', { name: 'Height, inches' });
		const weight = () => page.getByRole('spinbutton', { name: 'Weight (lbs.)' });
		const rollButton = () => page.getByRole('button', { name: 'Roll height and weight' });
		const dwarf = () => {
			const s = harsko();
			s.race = 'dwarf';
			s.abilities.str.base = 14;
			return s;
		};

		it('without a race, the hints ask for one and rolling is off', async () => {
			await show(fakeApi());
			await expect.element(age()).toHaveAccessibleDescription(/Choose a race to check this/);
			await expect.element(rollButton()).toBeDisabled();
			await expect
				.element(page.getByText('Choose a race to roll height and weight.'))
				.toBeVisible();
		});

		it('rejects impossible ages without saving them, and explains', async () => {
			const api = fakeApi(dwarf());
			const { t } = await show(api);
			await expect
				.element(age())
				.toHaveAccessibleDescription(/Dwarf: adult at 40, middle age at 125/);
			await age().fill('-5');
			await expect.element(age()).toHaveAccessibleDescription(/Age can't be negative\./);
			await expect.element(age()).toHaveAttribute('aria-invalid', 'true');
			await age().fill('1.5');
			await expect.element(age()).toHaveAccessibleDescription(/Age is a whole number\./);
			t.fire();
			expect(api.save).not.toHaveBeenCalled();

			await age().fill('30');
			await expect.element(age()).toHaveAttribute('aria-invalid', 'true');
			await expect
				.element(age())
				.toHaveAccessibleDescription(/Younger than an adult dwarf \(40 years\)/);
			await age().fill('130');
			await expect.element(age()).toHaveAttribute('aria-invalid', 'false');
			await expect.element(age()).toHaveAccessibleDescription(/Middle age: –1 Str, Dex and Con/);
			// Aging is applied to the ability score straight away.
			await expect.element(page.getByRole('button', { name: /Strength score: 13/ })).toBeVisible();
			t.fire();
			await expect.poll(() => lastSaved(api)[2].identity.age).toBe(130);
			await age().fill('');
			t.fire();
			await expect.poll(() => lastSaved(api)[2].identity.age).toBeNull();
		});

		it('height is feet and inches; checks against Table 7-3', async () => {
			const api = fakeApi(dwarf());
			const { t } = await show(api);
			await expect
				.element(feet())
				.toHaveAccessibleDescription(/Usual for a dwarf: 3 ft. 9 in. to 4 ft. 5 in/);
			await inches().fill('2');
			await feet().fill('4');
			t.fire();
			await expect.poll(() => lastSaved(api)[2].identity.height).toBe(50);
			await expect.element(feet()).toHaveAttribute('aria-invalid', 'false');
			await inches().fill('12');
			await expect.element(inches()).toHaveAccessibleDescription(/Inches go from 0 to 11\./);
			await inches().fill('-1');
			await expect.element(inches()).toHaveAccessibleDescription(/Inches can't be negative\./);
			await inches().fill('11');
			await expect.element(inches()).toHaveAttribute('aria-invalid', 'true');
			await expect
				.element(inches())
				.toHaveAccessibleDescription(/Outside the usual height for a dwarf/);
			await feet().fill('');
			await inches().fill('');
			t.fire();
			await expect.poll(() => lastSaved(api)[2].identity.height).toBeNull();
			await expect.element(feet()).toHaveValue(null);
			await feet().fill('4');
			t.fire();
			await expect.poll(() => lastSaved(api)[2].identity.height).toBe(48);
		});

		it('weight must be positive and is checked against the table', async () => {
			const api = fakeApi(dwarf());
			const { t } = await show(api);
			await weight().fill('0');
			await expect.element(weight()).toHaveAccessibleDescription(/Weight can't be zero or less\./);
			await weight().fill('400');
			await expect
				.element(weight())
				.toHaveAccessibleDescription(/Outside the usual weight for a dwarf: 134 lbs. to 206 lbs/);
			await weight().fill('170');
			await expect.element(weight()).toHaveAttribute('aria-invalid', 'false');
			t.fire();
			await expect.poll(() => lastSaved(api)[2].identity.weight).toBe(170);
		});

		it('without a gender row, either row can be rolled', async () => {
			const api = fakeApi(dwarf());
			const { t } = await show(api, { random: () => 0.9999 });
			await page.getByRole('combobox', { name: 'Gender' }).selectOptions('Other');
			await expect.element(rollButton()).not.toBeInTheDocument();
			await expect
				.element(page.getByText('Table 7-3 has a male and a female row: pick one.'))
				.toBeVisible();
			await page.getByRole('button', { name: 'Roll using the female row' }).click();
			// Female dwarf, highest roll: 3 ft. 7 in. + 8 = 4 ft. 3 in.; 120 + 8 × 7.
			await expect.element(feet()).toHaveValue(4);
			await expect.element(inches()).toHaveValue(3);
			await expect.element(weight()).toHaveValue(176);
			await page.getByRole('button', { name: 'Roll using the male row' }).click();
			await expect.element(weight()).toHaveValue(206);
			t.fire();
			await expect
				.poll(() => lastSaved(api)[2].identity)
				.toMatchObject({ gender: 'other', height: 53, weight: 206 });
		});

		it('rolls height and weight together once the table row is known', async () => {
			const api = fakeApi(dwarf());
			const { t } = await show(api, { random: () => 0 });
			await weight().fill('0');
			await page.getByRole('combobox', { name: 'Gender' }).selectOptions('Male');
			await expect
				.element(rollButton())
				.toHaveAccessibleDescription('One roll on Table 7-3 sets both.');
			await rollButton().click();
			await expect.element(feet()).toHaveValue(3);
			await expect.element(inches()).toHaveValue(11);
			await expect.element(weight()).toHaveValue(164);
			await expect.element(weight()).toHaveAttribute('aria-invalid', 'false');
			t.fire();
			await expect
				.poll(() => lastSaved(api)[2].identity)
				.toMatchObject({ gender: 'male', height: 47, weight: 164 });
			await page.getByRole('combobox', { name: 'Gender' }).selectOptions('Choose a gender');
			t.fire();
			await expect.poll(() => lastSaved(api)[2].identity.gender).toBeNull();
		});
	});

	it('calculates scores and modifiers, each explaining itself', async () => {
		const api = fakeApi();
		const { t } = await show(api);
		const row = page.getByTestId('ability-str');
		await expectText(row, '—');
		await row.getByRole('spinbutton', { name: 'Strength base score' }).fill('15');
		const modifier = row.getByRole('button', { name: /Strength modifier: \+2/ });
		await expect.element(modifier).toBeVisible();
		await expect.element(row.getByRole('button', { name: /Strength score: 15/ })).toBeVisible();
		await modifier.click();
		const panel = page.getByRole('dialog', { name: 'Strength modifier: +2' });
		await expect.element(panel.getByRole('rowheader', { name: 'Strength 15' })).toBeVisible();
		await expect.element(panel.getByRole('link', { name: /Ability Modifiers/ })).toBeVisible();
		await userEvent.keyboard('{Escape}');
		t.fire();
		await expect.poll(() => lastSaved(api)?.[2].abilities.str.base).toBe(15);

		// Clearing the box clears the score.
		await row.getByRole('spinbutton', { name: 'Strength base score' }).fill('');
		await expect.element(modifier).not.toBeInTheDocument();
	});

	it('applies the race: fixed adjustments, or the chosen +2', async () => {
		const api = fakeApi();
		const { t } = await show(api);
		await page.getByRole('spinbutton', { name: 'Constitution base score' }).fill('14');
		await page.getByRole('spinbutton', { name: 'Strength base score' }).fill('15');
		const race = page.getByRole('combobox', { name: 'Race' });

		await race.selectOptions('Dwarf');
		await expect
			.element(page.getByRole('button', { name: /Constitution score: 16/ }))
			.toBeVisible();
		await expectText(
			page.getByTestId('race-facts'),
			'Medium, speed 20 ft. Never reduced by armor or load. Languages: Common and Dwarven.'
		);
		await expect
			.element(page.getByRole('link', { name: 'Dwarf rules' }))
			.toHaveAttribute('href', 'https://aonprd.com/RacesDisplay.aspx?ItemName=Dwarf');
		expect(page.getByRole('combobox', { name: '+2 to one ability score' }).elements()).toHaveLength(
			0
		);

		await race.selectOptions('Half-orc');
		const choice = page.getByRole('combobox', { name: '+2 to one ability score' });
		await choice.selectOptions('Strength');
		await expect.element(page.getByRole('button', { name: /Strength score: 17/ })).toBeVisible();
		await expect
			.element(page.getByRole('button', { name: /Constitution score: 14/ }))
			.toBeVisible();
		await expect
			.element(page.getByTestId('race-facts'))
			.toHaveTextContent('Medium, speed 30 ft. Languages: Common and Orc. Half-orc rules');
		await choice.selectOptions('Choose an ability');
		await expect.element(page.getByRole('button', { name: /Strength score: 15/ })).toBeVisible();
		await choice.selectOptions('Strength');

		// Switching to a race without a choice forgets the old choice.
		await race.selectOptions('Elf');
		t.fire();
		await expect.poll(() => lastSaved(api)?.[2].race).toBe('elf');
		expect(lastSaved(api)[2].raceAbility).toBeNull();
		await race.selectOptions('Choose a race');
		await expect.element(page.getByTestId('race-facts')).not.toBeInTheDocument();
	});

	it('ability damage, penalties and drain', async () => {
		await show(fakeApi());
		await page.getByRole('spinbutton', { name: 'Constitution base score' }).fill('12');
		await page.getByText('Damage, penalties and drain').click();
		const damage = page.getByRole('spinbutton', { name: 'Constitution damage' });
		await damage.fill('4');
		await expect
			.element(page.getByRole('button', { name: /Constitution modifier: –1/ }))
			.toBeVisible();
		await damage.fill('12');
		await expect
			.element(page.getByText('Dead: Constitution damage equals the score'))
			.toBeVisible();
		await damage.fill('');
		await page.getByRole('spinbutton', { name: 'Constitution drain' }).fill('2');
		await expect
			.element(page.getByRole('button', { name: /Constitution score: 10/ }))
			.toBeVisible();
		await page.getByRole('spinbutton', { name: 'Constitution penalty' }).fill('-5');
		await expect
			.element(page.getByRole('button', { name: /Constitution modifier: 0/ }))
			.toBeVisible();

		await page.getByRole('spinbutton', { name: 'Strength base score' }).fill('10');
		await page.getByRole('spinbutton', { name: 'Strength damage' }).fill('10');
		await expect.element(page.getByText('Unconscious: damage equals the score')).toBeVisible();
	});

	it('keeps whatever an old sheet had that is not calculated yet', async () => {
		await show(fakeApi({ name: 'Old', race: 'Half-Orc', abilities: { str: '17' }, gear: 'rope' }));
		await expect.element(page.getByRole('combobox', { name: 'Race' })).toHaveValue('Half-orc');
		await expect.element(page.getByRole('heading', { name: 'From your old sheet' })).toBeVisible();
		await expectText(page.getByTestId('legacy'), '"gear": "rope"');
	});

	it('no old-sheet section when nothing is left over', async () => {
		await show(fakeApi());
		expect(page.getByRole('heading', { name: 'From your old sheet' }).elements()).toHaveLength(0);
	});

	it('a conflict stops saving; Reload fetches the latest version', async () => {
		const elsewhere = harsko();
		elsewhere.name = 'Saved on my phone';
		const get = vi
			.fn<CharactersApi['get']>()
			.mockResolvedValueOnce(character(harsko(), 3))
			.mockResolvedValue(character(elsewhere, 4));
		const save = vi
			.fn<CharactersApi['save']>()
			.mockRejectedValueOnce(new ApiError('Changed somewhere else. Reload.', 409))
			.mockImplementation((_id, rev, d) => Promise.resolve(character(d, rev + 1)));
		const { t } = await show(fakeApi(harsko(), { get, save }));
		await page.getByRole('textbox', { name: 'Name' }).fill('x');
		t.fire();
		await expect.element(status()).toHaveTextContent('Not saved: Changed somewhere else. Reload.');
		await page.getByRole('button', { name: 'Reload' }).click();
		await expect
			.element(page.getByRole('heading', { level: 1 }))
			.toHaveTextContent('Saved on my phone');
		await expect.element(status()).toHaveTextContent('All changes saved');
		// Saving works again, from the new revision.
		await page.getByRole('textbox', { name: 'Name' }).fill('Edited after reload');
		t.fire();
		await expect.poll(() => save.mock.calls.at(-1)?.[1]).toBe(4);
	});

	it('other save failures offer a retry', async () => {
		const save = vi
			.fn<CharactersApi['save']>()
			.mockRejectedValueOnce(new ApiError('The database is unavailable.', 503))
			.mockImplementation((_id, rev, d) => Promise.resolve(character(d, rev + 1)));
		const { t } = await show(fakeApi(harsko(), { save }));
		await page.getByRole('textbox', { name: 'Name' }).fill('x');
		t.fire();
		await expect.element(status()).toHaveTextContent('Not saved: The database is unavailable.');
		await page.getByRole('button', { name: 'Retry saving' }).click();
		await expect.element(status()).toHaveTextContent('All changes saved');
		expect(save).toHaveBeenCalledTimes(2);
	});

	it('shows a saving state while the request is out', async () => {
		const api = fakeApi(harsko(), { save: () => new Promise(() => {}) });
		const { t } = await show(api);
		await page.getByRole('textbox', { name: 'Name' }).fill('x');
		t.fire();
		await expect.element(status()).toHaveTextContent('Saving…');
	});

	it('load failures can be retried; a lost session hands over', async () => {
		const get = vi
			.fn<CharactersApi['get']>()
			.mockRejectedValueOnce(new ApiError('Not found.', 404))
			.mockRejectedValueOnce('boom')
			.mockResolvedValue(character(harsko()));
		await render(SheetEditor, { api: fakeApi(harsko(), { get }), id: 'c1', onSignedOut: vi.fn() });
		await expect.element(page.getByRole('alert')).toHaveTextContent('Not found.');
		expect(document.title).toBe('Not found. · charsheet');
		await page.getByRole('button', { name: 'Retry' }).click();
		await expect.element(page.getByRole('alert')).toHaveTextContent('boom');
		await page.getByRole('button', { name: 'Retry' }).click();
		await expect.element(page.getByRole('heading', { level: 1 })).toHaveTextContent('Harsko');

		const onSignedOut = vi.fn();
		await render(SheetEditor, {
			api: fakeApi(harsko(), { get: () => Promise.reject(new NotSignedInError()) }),
			id: 'c1',
			onSignedOut
		});
		await expect.poll(() => onSignedOut.mock.calls.length).toBe(1);
	});

	it('warns before leaving with unsaved changes, and saves them on the way out', async () => {
		const api = fakeApi();
		const { screen } = await show(api);
		const quiet = new Event('beforeunload', { cancelable: true });
		window.dispatchEvent(quiet);
		expect(quiet.defaultPrevented).toBe(false);

		await page.getByRole('textbox', { name: 'Name' }).fill('Unsaved');
		const leaving = new Event('beforeunload', { cancelable: true });
		window.dispatchEvent(leaving);
		expect(leaving.defaultPrevented).toBe(true);
		await expect.poll(() => vi.mocked(api.save).mock.calls.length).toBe(1);

		await page.getByRole('textbox', { name: 'Name' }).fill('Leaving the page');
		await screen.unmount();
		await expect.poll(() => lastSaved(api)?.[2].name).toBe('Leaving the page');
	});
});
