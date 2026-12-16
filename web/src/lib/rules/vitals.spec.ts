import { describe, expect, it } from 'vitest';
import {
	AGES,
	ALIGNMENTS,
	BODIES,
	ageCategory,
	ageIssue,
	agingAdjustment,
	alignmentFromText,
	bodyIssue,
	bodyRange,
	feetAndInches,
	isAlignmentId,
	parseAge,
	parseHeight,
	parseWeight,
	rollBody,
	genderFromText,
	sexFromGender
} from './vitals';
import { RACES } from './races';

describe('alignments (Core Rulebook pg. 166)', () => {
	it('are the nine, named as in the book', () => {
		expect(Object.values(ALIGNMENTS)).toEqual([
			'Lawful Good',
			'Neutral Good',
			'Chaotic Good',
			'Lawful Neutral',
			'Neutral',
			'Chaotic Neutral',
			'Lawful Evil',
			'Neutral Evil',
			'Chaotic Evil'
		]);
		expect(isAlignmentId('cn')).toBe(true);
		expect(isAlignmentId('toString')).toBe(false);
	});

	it('reads how people write them', () => {
		expect(['CN', ' chaotic   neutral ', 'Chaotic Neutral', 'cn'].map(alignmentFromText)).toEqual(
			Array(4).fill('cn')
		);
		expect(['True Neutral', 'TN', 'NN', 'Neutral', 'n'].map(alignmentFromText)).toEqual(
			Array(5).fill('n')
		);
		expect(['good-ish', '', 7, null].map(alignmentFromText)).toEqual(Array(4).fill(null));
	});
});

describe('age (Tables 7-1, 7-2)', () => {
	it('has every core race, in order', () => {
		expect(Object.keys(AGES).sort()).toEqual(Object.keys(RACES).sort());
		for (const t of Object.values(AGES)) {
			expect(t.adulthood).toBeLessThan(t.middle);
			expect(t.middle).toBeLessThan(t.old);
			expect(t.old).toBeLessThan(t.venerable);
		}
	});

	it('categories start exactly at the table ages', () => {
		const at = (n: number) => ageCategory('human', n);
		expect([14, 15, 34, 35, 52, 53, 69, 70, 200].map(at)).toEqual([
			'young',
			'adult',
			'adult',
			'middle',
			'middle',
			'old',
			'old',
			'venerable',
			'venerable'
		]);
	});

	it('aging effects are cumulative: –1/+1, then –3/+2, then –6/+3', () => {
		const steps = ['young', 'adult', 'middle', 'old', 'venerable'] as const;
		expect(steps.map((c) => agingAdjustment(c, 'str'))).toEqual([0, 0, -1, -3, -6]);
		expect(steps.map((c) => agingAdjustment(c, 'con'))).toEqual([0, 0, -1, -3, -6]);
		expect(steps.map((c) => agingAdjustment(c, 'wis'))).toEqual([0, 0, 1, 2, 3]);
	});

	it('flags ages below adulthood or past the oldest possible', () => {
		expect(ageIssue(null, '', 5)).toBeNull();
		expect(ageIssue('dwarf', 'Dwarf', null)).toBeNull();
		expect(ageIssue('dwarf', 'Dwarf', 40)).toBeNull();
		expect(ageIssue('dwarf', 'Dwarf', 450)).toBeNull();
		expect(ageIssue('dwarf', 'Dwarf', 39)?.message).toBe(
			'Younger than an adult dwarf (40 years). Starting characters begin at adulthood.'
		);
		expect(ageIssue('dwarf', 'Dwarf', 451)?.message).toBe(
			'Older than any dwarf can live: maximum age is 250 + 2d% years (at most 450).'
		);
		expect(ageIssue('human', 'Human', 111)?.message).toContain('70 + 2d20 years (at most 110)');
	});
});

describe('height and weight (Table 7-3)', () => {
	it('has a male and female row for every core race', () => {
		expect(Object.keys(BODIES).sort()).toEqual(Object.keys(RACES).sort());
	});

	it('ranges are base + 2 to base + 2 × die', () => {
		// Dwarf male: 3 ft. 9 in. + 2d4; 150 lbs. + 2d4 × 7.
		expect(bodyRange('dwarf', 'male', 'height')).toEqual({ min: 47, max: 53 });
		expect(bodyRange('dwarf', 'male', 'weight')).toEqual({ min: 164, max: 206 });
		// Elf female rolls 2d6, male 2d8; without a row, the widest of both.
		expect(bodyRange('elf', 'female', 'height')).toEqual({ min: 66, max: 76 });
		expect(bodyRange('elf', null, 'height')).toEqual({ min: 66, max: 80 });
		expect(bodyRange('elf', null, 'weight')).toEqual({ min: 96, max: 148 });
	});

	it('reads genders typed on old sheets only when they are clear', () => {
		expect(['Male', ' m ', 'man', 'boy'].map(genderFromText)).toEqual(Array(4).fill('male'));
		expect(['FEMALE', 'f', 'woman', 'girl'].map(genderFromText)).toEqual(Array(4).fill('female'));
		expect(['Other', 'nonbinary', 'Non-binary', 'enby'].map(genderFromText)).toEqual(
			Array(4).fill('other')
		);
		expect(['', 'Penis', 7, null].map(genderFromText)).toEqual(Array(4).fill(null));
	});

	it('only Male and Female pick a table row', () => {
		expect(['male', 'female', 'other', null].map((g) => sexFromGender(g as never))).toEqual([
			'male',
			'female',
			null,
			null
		]);
	});

	it('flags values outside the table', () => {
		expect(bodyIssue(null, '', null, 'height', 10)).toBeNull();
		expect(bodyIssue('dwarf', 'Dwarf', 'male', 'height', null)).toBeNull();
		expect(bodyIssue('dwarf', 'Dwarf', 'male', 'height', 47)).toBeNull();
		expect(bodyIssue('dwarf', 'Dwarf', 'male', 'height', 54)?.message).toBe(
			'Outside the usual height for a male dwarf: 3 ft. 11 in. to 4 ft. 5 in.'
		);
		expect(bodyIssue('gnome', 'Gnome', 'other', 'weight', 10)?.message).toBe(
			'Outside the usual weight for a gnome: 32 lbs. to 43 lbs.'
		);
		expect(bodyIssue('gnome', 'Gnome', null, 'weight', 10)?.source).toBe(
			'Core Rulebook pg. 169, Table 7-3'
		);
	});

	it('one roll sets both height and weight', () => {
		const lowest = rollBody('half-orc', 'male', () => 0);
		expect(lowest).toEqual({ height: 58 + 2, weight: 150 + 2 * 7 });
		const highest = rollBody('half-orc', 'male', () => 0.9999);
		expect(highest).toEqual({ height: 58 + 24, weight: 150 + 24 * 7 });
		const r = rollBody('human', 'female');
		expect(r.height).toBeGreaterThanOrEqual(55);
		expect(r.weight - 85).toBe((r.height - 53) * 5);
	});

	it('writes heights the way the book does', () => {
		expect(feetAndInches(70)).toBe('5 ft. 10 in.');
		expect(feetAndInches(36)).toBe('3 ft. 0 in.');
	});
});

describe('reading typed values', () => {
	it('heights', () => {
		const ok = [`5'10"`, `5' 10`, '5 ft. 10 in.', '5 ft 10', '5ft', `5'`, '70 in.', '70"', 70];
		expect(ok.map(parseHeight)).toEqual([70, 70, 70, 70, 60, 60, 70, 70, 70]);
		const bad = ['180 cm', '70', `5'12"`, `0'`, '0 in', -5, 5.5, '', null];
		expect(bad.map(parseHeight)).toEqual(Array(bad.length).fill(null));
	});

	it('weights', () => {
		expect([180, '180', '180 lbs.', '180 lb', '180 pounds', '1 pound'].map(parseWeight)).toEqual([
			180, 180, 180, 180, 180, 1
		]);
		const bad = ['heavy', '0', 0, -1, 1.5, '80 kg', null];
		expect(bad.map(parseWeight)).toEqual(Array(bad.length).fill(null));
	});

	it('ages', () => {
		expect([23, 0, '23', '23 years', '1 year old', '40 yrs.'].map(parseAge)).toEqual([
			23, 0, 23, 23, 1, 40
		]);
		const bad = ['ancient', -3, '-3', 2.5, '', null];
		expect(bad.map(parseAge)).toEqual(Array(bad.length).fill(null));
	});
});
