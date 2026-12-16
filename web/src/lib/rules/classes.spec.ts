import { describe, expect, it } from 'vitest';
import { CLASSES, CLASS_IDS, axes, baseAttack, baseSave, isClassId, type ClassId } from './classes';
import { ALIGNMENTS, type AlignmentId } from './vitals';

/**
 * Rows of each class's level table, from docs/rules/classes.md:
 * BAB / Fort / Ref / Will at levels 1, 2, 3, 4, 5 and 20.
 */
const TABLES: Record<ClassId, [number, number, number, number][]> = {
	barbarian: [
		[1, 2, 0, 0],
		[2, 3, 0, 0],
		[3, 3, 1, 1],
		[4, 4, 1, 1],
		[5, 4, 1, 1],
		[20, 12, 6, 6]
	],
	bard: [
		[0, 0, 2, 2],
		[1, 0, 3, 3],
		[2, 1, 3, 3],
		[3, 1, 4, 4],
		[3, 1, 4, 4],
		[15, 6, 12, 12]
	],
	cleric: [
		[0, 2, 0, 2],
		[1, 3, 0, 3],
		[2, 3, 1, 3],
		[3, 4, 1, 4],
		[3, 4, 1, 4],
		[15, 12, 6, 12]
	],
	druid: [
		[0, 2, 0, 2],
		[1, 3, 0, 3],
		[2, 3, 1, 3],
		[3, 4, 1, 4],
		[3, 4, 1, 4],
		[15, 12, 6, 12]
	],
	fighter: [
		[1, 2, 0, 0],
		[2, 3, 0, 0],
		[3, 3, 1, 1],
		[4, 4, 1, 1],
		[5, 4, 1, 1],
		[20, 12, 6, 6]
	],
	monk: [
		[0, 2, 2, 2],
		[1, 3, 3, 3],
		[2, 3, 3, 3],
		[3, 4, 4, 4],
		[3, 4, 4, 4],
		[15, 12, 12, 12]
	],
	paladin: [
		[1, 2, 0, 2],
		[2, 3, 0, 3],
		[3, 3, 1, 3],
		[4, 4, 1, 4],
		[5, 4, 1, 4],
		[20, 12, 6, 12]
	],
	ranger: [
		[1, 2, 2, 0],
		[2, 3, 3, 0],
		[3, 3, 3, 1],
		[4, 4, 4, 1],
		[5, 4, 4, 1],
		[20, 12, 12, 6]
	],
	rogue: [
		[0, 0, 2, 0],
		[1, 0, 3, 0],
		[2, 1, 3, 1],
		[3, 1, 4, 1],
		[3, 1, 4, 1],
		[15, 6, 12, 6]
	],
	sorcerer: [
		[0, 0, 0, 2],
		[1, 0, 0, 3],
		[1, 1, 1, 3],
		[2, 1, 1, 4],
		[2, 1, 1, 4],
		[10, 6, 6, 12]
	],
	wizard: [
		[0, 0, 0, 2],
		[1, 0, 0, 3],
		[1, 1, 1, 3],
		[2, 1, 1, 4],
		[2, 1, 1, 4],
		[10, 6, 6, 12]
	]
};
const LEVELS = [1, 2, 3, 4, 5, 20];

describe('core classes (Core Rulebook ch. 3)', () => {
	it('are the eleven, in book order', () => {
		expect(CLASS_IDS.map((c) => CLASSES[c].name)).toEqual([
			'Barbarian',
			'Bard',
			'Cleric',
			'Druid',
			'Fighter',
			'Monk',
			'Paladin',
			'Ranger',
			'Rogue',
			'Sorcerer',
			'Wizard'
		]);
		expect(isClassId('wizard')).toBe(true);
		expect(isClassId('gunslinger')).toBe(false);
		expect(isClassId('toString')).toBe(false);
	});

	it.each(CLASS_IDS)('%s matches its level table', (id) => {
		const c = CLASSES[id];
		const rows = LEVELS.map((l) => [
			baseAttack(c.bab, l),
			baseSave(c.saves.fort, l),
			baseSave(c.saves.ref, l),
			baseSave(c.saves.will, l)
		]);
		expect(rows).toEqual(TABLES[id]);
	});

	it('hit dice and skill ranks match Table 4-1 and the class pages', () => {
		expect(CLASS_IDS.map((c) => [CLASSES[c].hitDie, CLASSES[c].skillRanks])).toEqual([
			[12, 4],
			[8, 6],
			[8, 2],
			[8, 4],
			[10, 2],
			[8, 4],
			[10, 2],
			[10, 6],
			[8, 8],
			[6, 2],
			[6, 2]
		]);
	});
});

describe('alignment restrictions', () => {
	const ids = Object.keys(ALIGNMENTS) as AlignmentId[];
	const allowed = (c: ClassId) => ids.filter((a) => CLASSES[c].allowed?.(a) ?? true);

	it('reads both axes', () => {
		expect(axes('n')).toEqual({ law: 'n', good: 'n' });
		expect(axes('cg')).toEqual({ law: 'c', good: 'g' });
	});

	it('barbarians: any nonlawful', () => {
		expect(allowed('barbarian')).toEqual(['ng', 'cg', 'n', 'cn', 'ne', 'ce']);
	});
	it('druids: any neutral', () => {
		expect(allowed('druid')).toEqual(['ng', 'ln', 'n', 'cn', 'ne']);
	});
	it('monks: any lawful', () => {
		expect(allowed('monk')).toEqual(['lg', 'ln', 'le']);
	});
	it('paladins: lawful good', () => {
		expect(allowed('paladin')).toEqual(['lg']);
	});
	it('clerics depend on the deity, which the sheet cannot check yet', () => {
		expect(CLASSES.cleric.allowed).toBeNull();
		expect(allowed('fighter')).toEqual(ids);
	});
});
