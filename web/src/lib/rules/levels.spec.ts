import { describe, expect, it } from 'vitest';
import { deriveAbilities } from './abilities';
import { deriveLevels, earnedLevelUps, ordinal } from './levels';
import { blankSheet, type Level, type Sheet } from './sheet';
import type { ClassId } from './classes';

const level = (
	c: ClassId | null,
	hp: number | null = null,
	favored: Level['favored'] = null
): Level => ({
	class: c,
	hp,
	favored
});

function character(change: (s: Sheet) => void): Sheet {
	const s = blankSheet();
	for (const a of ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const) s.abilities[a].base = 10;
	change(s);
	return s;
}

const derive = (s: Sheet) => deriveLevels(s, deriveAbilities(s));

describe('ordinal', () => {
	it('writes levels the way the book does', () => {
		expect([1, 2, 3, 4, 11, 12, 13, 20, 21, 22].map(ordinal)).toEqual([
			'1st',
			'2nd',
			'3rd',
			'4th',
			'11th',
			'12th',
			'13th',
			'20th',
			'21st',
			'22nd'
		]);
	});
});

describe('no levels yet', () => {
	it('everything is zero and nothing is missing', () => {
		const r = derive(character(() => {}));
		expect(r.characterLevel).toBe(0);
		expect(r.bab).toEqual({ value: 0, parts: [] });
		expect(r.saves.fort.value).toBe(0);
		expect(r.hp).toBeNull();
		expect(r.missingRolls).toEqual([]);
		expect(r.skillRanks.value).toBe(0);
		expect(r.problems).toEqual([]);
	});
});

describe('multiclassing adds each class (Core Rulebook pg. 30)', () => {
	it('fighter 5 / wizard 1', () => {
		const s = character((x) => {
			x.abilities.con.base = 14;
			x.abilities.dex.base = 12;
			x.levels = [
				level('fighter'),
				level('fighter', 6),
				level('fighter', 3),
				level('fighter', 10),
				level('fighter', 1),
				level('wizard', 4)
			];
		});
		const r = derive(s);
		expect(r.characterLevel).toBe(6);
		expect(r.classLevels).toEqual([
			{ class: 'fighter', levels: 5 },
			{ class: 'wizard', levels: 1 }
		]);
		expect(r.bab.value).toBe(5);
		expect(r.bab.parts.map((p) => [p.label, p.value])).toEqual([
			['Fighter 5', 5],
			['Wizard 1', 0]
		]);
		// Fighter 5 good Fort +4, wizard 1 poor +0, Con +2.
		expect(r.saves.fort.parts.map((p) => [p.label, p.value])).toEqual([
			['Fighter 5 (good save)', 4],
			['Wizard 1 (poor save)', 0],
			['Constitution modifier', 2]
		]);
		expect(r.saves.ref.value).toBe(1 + 0 + 1);
		expect(r.saves.will.value).toBe(1 + 2 + 0);
	});

	it('saves leave out abilities that have no score yet', () => {
		const s = character((x) => {
			x.abilities.wis.base = null;
			x.levels = [level('cleric')];
		});
		expect(derive(s).saves.will.parts).toEqual([
			{ label: 'Cleric 1 (good save)', value: 2, applied: true }
		]);
	});
});

describe('hit points', () => {
	it('1st level takes the maximum; later levels add their rolls and Con each level', () => {
		const s = character((x) => {
			x.abilities.con.base = 14;
			x.levels = [level('barbarian', 3), level('barbarian', 7), level('barbarian', 12)];
		});
		const hp = derive(s).hp;
		expect(hp?.parts.map((p) => [p.label, p.value])).toEqual([
			['1st level: Barbarian d12, maximum', 12],
			['Hit Die rolls, levels 2–3', 19],
			['Constitution +2 × 3 levels', 6]
		]);
		expect(hp?.value).toBe(37);
	});

	it('a Constitution penalty never drops a level below 1 hit point', () => {
		const s = character((x) => {
			x.abilities.con.base = 6; // –2
			x.levels = [level('wizard'), level('wizard', 1), level('wizard', 2), level('wizard', 6)];
		});
		const hp = derive(s).hp;
		// 6–2=4, 1–2→1, 2–2→1, 6–2=4: total 10 from rolls 15.
		expect(hp?.value).toBe(10);
		expect(hp?.parts.at(-1)).toEqual({
			label: 'Constitution –2 × 4 levels (at least 1 hp per level)',
			value: -5,
			applied: true
		});
	});

	it('without a Constitution score, no Con line; with +0, none either', () => {
		const s = character((x) => {
			x.abilities.con.base = null;
			x.levels = [level('fighter')];
		});
		expect(derive(s).hp).toEqual({
			value: 10,
			parts: [{ label: '1st level: Fighter d10, maximum', value: 10, applied: true }]
		});
	});

	it('favored class levels that took +1 hit point add it', () => {
		const s = character((x) => {
			x.favoredClass = 'rogue';
			x.levels = [
				level('rogue', null, 'hp'),
				level('rogue', 4, 'skill'),
				level('fighter', 5, 'hp')
			];
		});
		expect(derive(s).hp?.parts.at(-1)).toEqual({
			label: 'Favored class: +1 × 1',
			value: 1,
			applied: true
		});
		expect(derive(s).hp?.value).toBe(8 + 4 + 5 + 1);
	});

	it('is unknown until every level has a class and a roll', () => {
		const s = character((x) => {
			x.levels = [level('fighter'), level('fighter'), level('fighter', 4), level('fighter')];
		});
		expect(derive(s).hp).toBeNull();
		expect(derive(s).missingRolls).toEqual([2, 4]);
		s.levels = [level('fighter'), level(null, 3)];
		expect(derive(s).hp).toBeNull();
		expect(derive(s).problems).toEqual(['2nd level has no class yet.']);
		s.levels = [level(null)];
		expect(derive(s).hp).toBeNull();
	});
});

describe('skill ranks to spend', () => {
	it('class ranks + Int each level, at least 1; humans +1; favored +1', () => {
		const s = character((x) => {
			x.race = 'human';
			x.raceAbility = 'str';
			x.abilities.int.base = 6; // –2
			x.favoredClass = 'fighter';
			x.levels = [level('fighter', null, 'skill'), level('fighter', 5, 'skill'), level('rogue', 4)];
		});
		const r = derive(s).skillRanks;
		expect(r.parts.map((p) => [p.label, p.value])).toEqual([
			['Fighter 2: (2 + Int –2, at least 1) × 2', 2],
			['Rogue 1: (8 + Int –2, at least 1) × 1', 6],
			['Human: +1 per level', 3],
			['Favored class: +1 × 2', 2]
		]);
		expect(r.value).toBe(13);
	});

	it('a positive Int modifier adds each level', () => {
		const s = character((x) => {
			x.abilities.int.base = 14;
			x.levels = [level('wizard'), level('wizard', 3)];
		});
		expect(derive(s).skillRanks.parts[0].label).toBe('Wizard 2: (2 + Int +2, at least 1) × 2');
		expect(derive(s).skillRanks.value).toBe(8);
	});
});

describe('rules problems', () => {
	it('names alignment conflicts with the class rule', () => {
		const s = character((x) => {
			x.identity.alignment = 'cn';
			x.levels = [level('paladin'), level('monk', 3), level('barbarian', 5), level('cleric', 2)];
		});
		expect(derive(s).problems).toEqual([
			'Paladins must be lawful good; this character is Chaotic Neutral.',
			'Monks must be any lawful; this character is Chaotic Neutral.'
		]);
	});
});

describe('level-up increases earned', () => {
	it('one at each of 4th, 8th, 12th, 16th and 20th level', () => {
		const at = (n: number) =>
			earnedLevelUps(
				character((x) => (x.levels = Array.from({ length: n }, () => level('fighter'))))
			);
		expect([0, 3, 4, 7, 8, 19, 20].map(at)).toEqual([0, 0, 1, 1, 2, 4, 5]);
	});
});
