import { describe, expect, it } from 'vitest';
import { ageHint, bodyHint, rollBlocker } from './identity';
import { blankSheet, type Sheet } from './sheet';

function sheet(change: (s: Sheet) => void = () => {}): Sheet {
	const s = blankSheet();
	change(s);
	return s;
}

describe('age hint', () => {
	it('asks for a race first', () => {
		expect(ageHint(sheet())).toMatchObject({
			text: 'Choose a race to check this against the rules.',
			problem: false,
			source: 'Core Rulebook pg. 168, Tables 7-1 and 7-2'
		});
	});

	it('shows the race’s age table until an age is entered', () => {
		expect(ageHint(sheet((s) => (s.race = 'dwarf'))).text).toBe(
			'Dwarf: adult at 40, middle age at 125, old at 188, venerable at 250.'
		);
	});

	it('names the age category and its effect', () => {
		const at = (age: number) =>
			ageHint(
				sheet((s) => {
					s.race = 'human';
					s.identity.age = age;
				})
			);
		expect(at(20).text).toBe('Adult.');
		expect(at(40).text).toBe(
			'Middle age: –1 Str, Dex and Con; +1 Int, Wis and Cha (included in ability scores).'
		);
		expect(at(80).text).toBe(
			'Venerable: –6 Str, Dex and Con; +3 Int, Wis and Cha (included in ability scores).'
		);
		expect(at(12).problem).toBe(true);
		expect(at(12).text).toContain('Younger');
	});
});

describe('height and weight hints', () => {
	it('ask for a race first', () => {
		expect(bodyHint(sheet(), 'height').text).toBe('Choose a race to check this against the rules.');
	});

	it('give the usual range, for the row the gender picks', () => {
		const s = sheet((x) => (x.race = 'dwarf'));
		expect(bodyHint(s, 'height').text).toBe('Usual for a dwarf: 3 ft. 9 in. to 4 ft. 5 in.');
		s.identity.gender = 'Female';
		expect(bodyHint(s, 'weight')).toMatchObject({
			text: 'Usual for a female dwarf: 134 lbs. to 176 lbs.',
			problem: false,
			source: 'Core Rulebook pg. 169, Table 7-3'
		});
		s.identity.weight = 300;
		expect(bodyHint(s, 'weight')).toMatchObject({ problem: true });
	});
});

describe('rolling height and weight', () => {
	it('needs a race and a table row', () => {
		expect(rollBlocker(sheet())).toBe('Choose a race to roll height and weight.');
		const s = sheet((x) => (x.race = 'elf'));
		expect(rollBlocker(s)).toContain('enter Male or Female');
		s.identity.gender = 'male';
		expect(rollBlocker(s)).toBeNull();
	});
});
