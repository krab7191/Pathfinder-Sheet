import { describe, expect, it } from 'vitest';
import { ABILITIES, blankIdentity, blankSheet, isAbility, readSheet, wholeNumber } from './sheet';

describe('blankSheet', () => {
	it('is a schema-2 sheet with every input empty', () => {
		const s = blankSheet();
		expect(s.schema).toBe(2);
		expect(s.name).toBe('');
		expect(s.race).toBeNull();
		expect(Object.keys(s.abilities)).toEqual([...ABILITIES]);
		expect(s.abilities.str).toEqual({ base: null, damage: 0, penalty: 0, drain: 0 });
		expect(s.identity).toEqual({
			player: '',
			deity: '',
			homeland: '',
			hair: '',
			eyes: '',
			alignment: null,
			gender: null,
			age: null,
			height: null,
			weight: null
		});
		expect(s.levelUps).toEqual([null, null, null, null, null]);
		expect(s.legacy).toEqual({});
	});
});

describe('helpers', () => {
	it('wholeNumber accepts numbers and numeric text only', () => {
		expect([14, '14', ' 8 ', '-2'].map(wholeNumber)).toEqual([14, 14, 8, -2]);
		expect(['', '  ', '1.5', 'abc', null, undefined, 1.5, {}].map(wholeNumber)).toEqual(
			Array(8).fill(null)
		);
	});

	it('isAbility', () => {
		expect(isAbility('dex')).toBe(true);
		expect(isAbility('luck')).toBe(false);
		expect(isAbility(1)).toBe(false);
	});
});

describe('readSheet', () => {
	it('anything that is not an object becomes a blank sheet', () => {
		for (const x of [null, undefined, 'x', 3, []]) expect(readSheet(x)).toEqual(blankSheet());
	});

	it('a current sheet round-trips exactly', () => {
		const s = blankSheet();
		s.name = 'Harsko';
		s.identity = { ...s.identity, alignment: 'cn', age: 23, height: 70, weight: 180, deity: 'x' };
		s.race = 'half-orc';
		s.raceAbility = 'str';
		s.abilities.str = { base: 17, damage: 1, penalty: 2, drain: 3 };
		s.levelUps = ['str', 'str', null, 'con', null];
		s.levels = [
			{ class: 'fighter', hp: null, favored: 'hp' },
			{ class: 'wizard', hp: 4, favored: null }
		];
		s.favoredClass = 'fighter';
		s.effects = [
			{
				id: 'rage',
				name: 'Rage',
				active: false,
				modifiers: [{ target: 'ability.str', type: 'morale', value: 4 }]
			}
		];
		s.notes = 'Notes';
		s.legacy = { gear: 'rope' };
		expect(readSheet(JSON.parse(JSON.stringify(s)))).toEqual(s);
	});

	it('repairs a damaged current sheet instead of failing', () => {
		const s = readSheet({
			schema: 2,
			name: 7,
			identity: 'nope',
			race: 'tiefling',
			raceAbility: 'luck',
			abilities: { str: { base: '16', damage: -3, penalty: 'x', drain: 2 }, dex: 'bad' },
			effects: [
				'junk',
				{ name: 'Haste', modifiers: 'none' },
				{
					id: 'x',
					name: 'Mix',
					active: true,
					modifiers: [
						'junk',
						{ target: 'ability.dex', type: 'dodge', value: '2' },
						{ target: 'ability.luck', type: 'dodge', value: 1 },
						{ target: 'ac', type: 'dodge', value: 1 },
						{ target: 3, type: 'dodge', value: 1 },
						{ target: 'ability.str', type: 'awesome', value: 1 },
						{ target: 'ability.str', type: 'luck', value: 'many' }
					]
				}
			],
			notes: null,
			legacy: []
		});
		expect(s.name).toBe('7');
		expect(s.identity).toEqual(blankIdentity());
		expect(s.race).toBeNull();
		expect(s.raceAbility).toBeNull();
		expect(s.abilities.str).toEqual({ base: 16, damage: 0, penalty: 0, drain: 2 });
		expect(s.abilities.dex).toEqual({ base: null, damage: 0, penalty: 0, drain: 0 });
		expect(s.effects).toEqual([
			{ id: 'effect-2', name: 'Haste', active: true, modifiers: [] },
			{
				id: 'x',
				name: 'Mix',
				active: true,
				modifiers: [{ target: 'ability.dex', type: 'dodge', value: 2 }]
			}
		]);
		expect(s.notes).toBe('');
		expect(s.legacy).toEqual({});
	});

	it('maps an old free-text sheet into inputs and keeps everything else', () => {
		const old = {
			name: 'Harsko',
			race: 'Half-Orc',
			alignment: 'CN',
			age: 23,
			abilities: { str: '17', dex: '14', con: '', tempStr: '21', int: 'ten' },
			skills: { climb: { ranks: '5' } },
			notes: 'Hates boats'
		};
		const s = readSheet(old);
		expect(s.schema).toBe(2);
		expect(s.name).toBe('Harsko');
		expect(s.race).toBe('half-orc');
		expect(s.identity.alignment).toBe('cn');
		expect(s.identity.age).toBe(23);
		expect(s.abilities.str.base).toBe(17);
		expect(s.abilities.dex.base).toBe(14);
		expect(s.abilities.con.base).toBeNull();
		expect(s.notes).toBe('Hates boats');
		// Nothing lost: what didn't map is kept as entered.
		expect(s.legacy).toEqual({
			abilities: { con: '', tempStr: '21', int: 'ten' },
			skills: { climb: { ranks: '5' } }
		});
	});

	it('reads identity the way people write it', () => {
		const s = readSheet({
			alignment: 'true neutral',
			age: '120 years',
			height: `4' 2"`,
			weight: '151 lbs.',
			deity: 'The Forge',
			gender: 'female'
		});
		expect(s.identity).toMatchObject({
			alignment: 'n',
			age: 120,
			height: 50,
			weight: 151,
			deity: 'The Forge',
			gender: 'female'
		});
		expect(s.legacy).toEqual({});
	});

	it('keeps identity values it cannot read, as entered', () => {
		const s = readSheet({ alignment: 'Mostly good', age: 'ancient', height: '180 cm', weight: '' });
		expect(s.identity).toMatchObject({ alignment: null, age: null, height: null, weight: null });
		expect(s.legacy).toEqual({ alignment: 'Mostly good', age: 'ancient', height: '180 cm' });
	});

	it('a current sheet with unreadable identity keeps it in legacy too', () => {
		const s = readSheet({
			schema: 2,
			identity: { alignment: 'CN', age: -3, height: null, weight: 'heavy' },
			legacy: { gear: 'rope' }
		});
		expect(s.identity).toMatchObject({ alignment: 'cn', age: null, height: null, weight: null });
		expect(s.legacy).toEqual({ age: -3, weight: 'heavy', gear: 'rope' });
	});

	it('keeps an unrecognised race as entered', () => {
		const s = readSheet({ race: 'Tiefling', abilities: { str: 10 } });
		expect(s.race).toBeNull();
		expect(s.legacy).toEqual({ race: 'Tiefling' });
	});

	it('level-up slots are always five, holding abilities or nothing', () => {
		expect(readSheet({ schema: 2, levelUps: ['str', 'luck', 3] }).levelUps).toEqual([
			'str',
			null,
			null,
			null,
			null
		]);
		expect(
			readSheet({ schema: 2, levelUps: ['dex', 'dex', 'dex', 'dex', 'dex', 'dex'] }).levelUps
		).toEqual(['dex', 'dex', 'dex', 'dex', 'dex']);
		expect(readSheet({ schema: 2, levelUps: 'str' }).levelUps).toHaveLength(5);
	});

	it('levels are repaired, never more than 20', () => {
		const s = readSheet({
			schema: 2,
			favoredClass: 'gunslinger',
			levels: [
				'junk',
				{ class: 'rogue', hp: '6', favored: 'skill' },
				{ class: 'witch', hp: 0, favored: 'gold' },
				...Array.from({ length: 30 }, () => ({ class: 'monk', hp: 3 }))
			]
		});
		expect(s.favoredClass).toBeNull();
		expect(s.levels).toHaveLength(20);
		expect(s.levels.slice(0, 4)).toEqual([
			{ class: null, hp: null, favored: null },
			{ class: 'rogue', hp: 6, favored: 'skill' },
			{ class: null, hp: null, favored: null },
			{ class: 'monk', hp: 3, favored: null }
		]);
		expect(readSheet({ schema: 2, levels: 'many' }).levels).toEqual([]);
	});

	it('a current sheet with parts missing fills them in', () => {
		expect(readSheet({ schema: 2 })).toEqual(blankSheet());
	});

	it('a blank or empty old sheet is just blank', () => {
		expect(readSheet({})).toEqual(blankSheet());
		expect(readSheet({ schema: 1 })).toEqual(blankSheet());
	});
});
