import { describe, expect, it } from 'vitest';
import {
	abilityModifier,
	baseInRange,
	deriveAbilities,
	deriveAbility,
	scoreRules,
	signed
} from './abilities';
import { RULES } from './text';
import { RACES, isRaceId, raceFromText } from './races';
import { blankSheet, type Sheet } from './sheet';

function sheetWith(patch: (s: Sheet) => void): Sheet {
	const s = blankSheet();
	patch(s);
	return s;
}

describe('abilityModifier (Core Rulebook table "Ability Modifiers and Bonus Spells")', () => {
	it.each([
		[1, -5],
		[2, -4],
		[3, -4],
		[8, -1],
		[9, -1],
		[10, 0],
		[11, 0],
		[12, 1],
		[13, 1],
		[18, 4],
		[19, 4],
		[20, 5],
		[0, -5],
		[45, 17]
	])('score %i → %i', (score, mod) => {
		expect(abilityModifier(score)).toBe(mod);
	});
});

describe('signed', () => {
	it('writes modifiers the way the books do', () => {
		expect([signed(2), signed(0), signed(-1)]).toEqual(['+2', '0', '–1']);
	});
});

describe('core races (aonprd.com, Core Rulebook)', () => {
	it('has the seven core races with their published numbers', () => {
		expect(Object.keys(RACES)).toEqual([
			'dwarf',
			'elf',
			'gnome',
			'half-elf',
			'half-orc',
			'halfling',
			'human'
		]);
		expect(RACES.dwarf).toMatchObject({
			abilities: { con: 2, wis: 2, cha: -2 },
			size: 'Medium',
			speed: 20,
			speedNeverReducedByLoad: true
		});
		expect(RACES.gnome).toMatchObject({ size: 'Small', speed: 20 });
		expect(RACES.halfling.abilities).toEqual({ dex: 2, cha: 2, str: -2 });
		for (const id of ['human', 'half-elf', 'half-orc'] as const) {
			expect(RACES[id]).toMatchObject({ chooseOneAbility: true, abilities: {}, speed: 30 });
		}
		for (const r of Object.values(RACES)) {
			expect(r.url).toMatch(/^https:\/\/aonprd\.com\/RacesDisplay\.aspx\?ItemName=/);
		}
	});

	it('recognises race ids and names', () => {
		expect(isRaceId('half-orc')).toBe(true);
		expect(isRaceId('toString')).toBe(false);
		expect(isRaceId(3)).toBe(false);
		expect(raceFromText('  half-ORC ')).toBe('half-orc');
		expect(raceFromText('Tiefling')).toBeNull();
	});
});

describe('deriveAbility', () => {
	it('has nothing to show until a base score is entered', () => {
		expect(deriveAbility(blankSheet(), 'str')).toEqual({
			ability: 'str',
			score: null,
			modifier: null,
			state: 'normal'
		});
	});

	it('a plain score and its modifier', () => {
		const r = deriveAbility(
			sheetWith((s) => (s.abilities.str.base = 15)),
			'str'
		);
		expect(r.score).toEqual({
			value: 15,
			parts: [{ label: 'Base score', value: 15, applied: true }]
		});
		expect(r.modifier).toEqual({
			value: 2,
			parts: [{ label: 'Strength 15', value: 2, applied: true }]
		});
	});

	it('applies fixed racial adjustments (dwarf: +2 Con, –2 Cha)', () => {
		const s = sheetWith((s) => {
			s.race = 'dwarf';
			s.abilities.con.base = 14;
			s.abilities.cha.base = 10;
			s.abilities.str.base = 10;
		});
		const all = deriveAbilities(s);
		expect(all.con.score?.value).toBe(16);
		expect(all.con.score?.parts[1]).toEqual({
			label: 'Dwarf racial trait',
			value: 2,
			applied: true
		});
		expect(all.cha.score?.value).toBe(8);
		expect(all.cha.modifier?.value).toBe(-1);
		expect(all.str.score?.parts).toHaveLength(1);
		expect(Object.keys(all)).toEqual(['str', 'dex', 'con', 'int', 'wis', 'cha']);
	});

	it('applies the chosen +2 for humans, half-elves and half-orcs, only to the chosen ability', () => {
		const s = sheetWith((s) => {
			s.race = 'half-orc';
			s.raceAbility = 'str';
			s.abilities.str.base = 15;
			s.abilities.dex.base = 12;
		});
		expect(deriveAbility(s, 'str').score?.parts[1]).toEqual({
			label: 'Half-orc: +2 to one ability score',
			value: 2,
			applied: true
		});
		expect(deriveAbility(s, 'str').score?.value).toBe(17);
		expect(deriveAbility(s, 'dex').score?.value).toBe(12);
		// No choice made yet: no bonus anywhere.
		s.raceAbility = null;
		expect(deriveAbility(s, 'str').score?.value).toBe(15);
	});

	it('adds active effects with the stacking rules, and explains what does not count', () => {
		const s = sheetWith((s) => {
			s.abilities.str.base = 14;
			s.effects = [
				{
					id: 'a',
					name: "Bull's Strength",
					active: true,
					modifiers: [{ target: 'ability.str', type: 'enhancement', value: 4 }]
				},
				{
					id: 'b',
					name: 'Belt of giant strength +2',
					active: true,
					modifiers: [{ target: 'ability.str', type: 'enhancement', value: 2 }]
				},
				{
					id: 'c',
					name: 'Rage',
					active: false,
					modifiers: [{ target: 'ability.str', type: 'morale', value: 4 }]
				},
				{
					id: 'd',
					name: '',
					active: true,
					modifiers: [
						{ target: 'ability.dex', type: 'untyped', value: 2 },
						{ target: 'ability.str', type: 'inherent', value: 1 }
					]
				}
			];
		});
		const r = deriveAbility(s, 'str');
		expect(r.score?.value).toBe(19);
		expect(r.score?.parts).toEqual([
			{ label: 'Base score', value: 14, applied: true },
			{ label: "Bull's Strength (enhancement)", value: 4, applied: true },
			{
				label: 'Belt of giant strength +2 (enhancement)',
				value: 2,
				applied: false,
				reason: "Doesn't stack: only the highest enhancement bonus applies."
			},
			{ label: 'Unnamed effect (inherent)', value: 1, applied: true }
		]);
		expect(r.modifier?.value).toBe(4);
	});

	it('drain lowers the score itself', () => {
		const s = sheetWith((s) => {
			s.abilities.wis.base = 14;
			s.abilities.wis.drain = 3;
		});
		const r = deriveAbility(s, 'wis');
		expect(r.score?.value).toBe(11);
		expect(r.score?.parts[1]).toEqual({ label: 'Ability drain', value: -3, applied: true });
		expect(r.modifier?.value).toBe(0);
	});

	describe('base scores and level-up increases (Core Rulebook pg. 15, 30)', () => {
		it('a base is what creation can produce: 3 to 18', () => {
			expect([2, 3, 18, 19].map(baseInRange)).toEqual([false, true, true, false]);
		});

		it('each level-up slot adds +1 to its ability, so scores can pass 18', () => {
			const s = sheetWith((x) => {
				x.abilities.str.base = 18;
				x.levelUps = ['str', 'dex', 'str', null, null];
				x.levels = Array.from({ length: 12 }, () => ({ class: 'fighter', hp: 5, favored: null }));
			});
			expect(deriveAbility(s, 'str').score).toEqual({
				value: 20,
				parts: [
					{ label: 'Base score', value: 18, applied: true },
					{ label: 'Level-up increases (4th, 12th level)', value: 2, applied: true }
				]
			});
			s.abilities.dex.base = 10;
			expect(deriveAbility(s, 'dex').score?.parts[1]).toEqual({
				label: 'Level-up increase (8th level)',
				value: 1,
				applied: true
			});
		});

		it('increases count only once the character reaches that level', () => {
			const s = sheetWith((x) => {
				x.abilities.str.base = 10;
				x.levelUps = ['str', 'str', null, null, null];
				x.levels = Array.from({ length: 7 }, () => ({ class: 'fighter', hp: 5, favored: null }));
			});
			expect(deriveAbility(s, 'str').score?.value).toBe(11);
			s.levels.pop();
			s.levels.pop();
			s.levels.pop();
			s.levels.pop();
			expect(deriveAbility(s, 'str').score?.value).toBe(10);
		});

		it('a score explains itself with only the rules that changed it', () => {
			const s = sheetWith((x) => (x.abilities.str.base = 12));
			expect(scoreRules(s, 'str')).toEqual([RULES.generation]);
			s.levelUps[0] = 'str';
			expect(scoreRules(s, 'str')).toEqual([RULES.generation]); // not 4th level yet
			s.levels = Array.from({ length: 4 }, () => ({ class: 'fighter', hp: 5, favored: null }));
			s.race = 'human';
			s.identity.age = 40;
			s.abilities.str.drain = 1;
			s.effects = [
				{
					id: 'a',
					name: 'Off',
					active: false,
					modifiers: [{ target: 'ability.str', type: 'morale', value: 2 }]
				},
				{
					id: 'b',
					name: 'Other',
					active: true,
					modifiers: [{ target: 'ability.dex', type: 'morale', value: 2 }]
				}
			];
			expect(scoreRules(s, 'str')).toEqual([
				RULES.generation,
				RULES.levelUp,
				RULES.aging,
				RULES.abilityDamage
			]);
			s.effects[0].active = true;
			expect(scoreRules(s, 'str')).toContain(RULES.stacking);
			s.identity.age = 20;
			expect(scoreRules(s, 'str')).not.toContain(RULES.aging);
		});
	});

	describe('aging (Core Rulebook pg. 168, Table 7-2)', () => {
		const aged = (age: number | null, base = 14, race: Sheet['race'] = 'human') =>
			sheetWith((s) => {
				s.race = race;
				s.raceAbility = race === 'human' ? 'cha' : null;
				s.identity.age = age;
				for (const a of ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const)
					s.abilities[a].base = base;
			});

		it('adults are unchanged; no race or no age means no aging', () => {
			expect(deriveAbility(aged(30), 'str').score?.value).toBe(14);
			expect(deriveAbility(aged(null), 'str').score?.value).toBe(14);
			expect(deriveAbility(aged(80, 14, null), 'str').score?.value).toBe(14);
		});

		it('physical scores fall and mental scores rise, cumulatively', () => {
			const old = aged(60);
			expect(deriveAbility(old, 'str').score).toEqual({
				value: 11,
				parts: [
					{ label: 'Base score', value: 14, applied: true },
					{ label: 'Old (age 60)', value: -3, applied: true }
				]
			});
			expect(deriveAbility(old, 'wis').score?.value).toBe(16);
			// Human +2 Cha, then aging.
			expect(deriveAbility(old, 'cha').score?.value).toBe(18);
			expect(deriveAbility(aged(70), 'dex').score?.value).toBe(8);
			expect(deriveAbility(aged(35), 'con').score?.value).toBe(13);
		});

		it('never takes a score below 1', () => {
			const s = aged(300, 4, 'dwarf');
			expect(deriveAbility(s, 'str').score?.value).toBe(1);
			expect(deriveAbility(s, 'str').score?.parts.at(-1)).toEqual({
				label: 'Venerable (age 300)',
				value: -3,
				applied: true
			});
			const weakest = aged(300, 1, 'dwarf');
			expect(deriveAbility(weakest, 'str').score?.value).toBe(1);
		});
	});

	describe('damage and penalties (Core Rulebook pg. 555)', () => {
		const withLoss = (damage: number, penalty: number, base = 14, ability: 'str' | 'con' = 'str') =>
			deriveAbility(
				sheetWith((s) => {
					s.abilities[ability] = { base, damage, penalty, drain: 0 };
				}),
				ability
			);

		it('damage leaves the score alone: –1 to the modifier for every 2 points', () => {
			expect(withLoss(1, 0).modifier?.value).toBe(2);
			expect(withLoss(1, 0).modifier?.parts).toHaveLength(1);
			const r = withLoss(5, 0);
			expect(r.score?.value).toBe(14);
			expect(r.modifier?.value).toBe(0);
			expect(r.modifier?.parts[1]).toEqual({
				label: '5 ability damage',
				value: -2,
				applied: true
			});
		});

		it('temporary penalties work like damage, and the points add up', () => {
			expect(withLoss(0, 2).modifier?.parts[1]).toEqual({
				label: '2 ability penalty',
				value: -1,
				applied: true
			});
			expect(withLoss(1, 1).modifier?.parts[1]).toEqual({
				label: '1 damage + 1 penalty',
				value: -1,
				applied: true
			});
		});

		it('penalties cannot take the score below 1', () => {
			// Score 6, penalty 10: only 5 points count (6 → 1), so –2 not –5.
			const r = withLoss(0, 10, 6);
			expect(r.modifier?.value).toBe(abilityModifier(6) - 2);
			expect(r.state).toBe('normal');
		});

		it('damage equal to the score knocks you out; for Constitution it kills', () => {
			expect(withLoss(13, 0).state).toBe('normal');
			expect(withLoss(14, 0).state).toBe('unconscious');
			expect(withLoss(14, 0, 14, 'con').state).toBe('dead');
		});

		it('penalties never knock you out or kill', () => {
			expect(withLoss(0, 40, 14, 'con').state).toBe('normal');
		});
	});
});
