/**
 * Core Rulebook classes (RTM RULES-4). Open Game Content, checked against
 * Archives of Nethys class pages; extracts in docs/rules/classes.md.
 */
import type { AlignmentId } from './vitals';

export type Progression = 'full' | 'threeQuarters' | 'half';
export type Save = 'good' | 'poor';
export type SaveName = 'fort' | 'ref' | 'will';

export type ClassInfo = {
	name: string;
	hitDie: 6 | 8 | 10 | 12;
	/** "N + Int modifier" skill ranks each level. */
	skillRanks: number;
	bab: Progression;
	saves: Record<SaveName, Save>;
	/** Alignment rule as written, and a check for it (null: can't be checked here). */
	alignmentText: string;
	allowed: ((a: AlignmentId) => boolean) | null;
	classSkills: readonly string[];
	page: number;
	url: string;
};

const aon = (name: string) => `https://aonprd.com/ClassDisplay.aspx?ItemName=${name}`;

/** Law/chaos and good/evil axes of an alignment: 'n' is neutral on both. */
export function axes(a: AlignmentId): { law: string; good: string } {
	return a === 'n' ? { law: 'n', good: 'n' } : { law: a[0], good: a[1] };
}

const any = () => true;
const saves = (fort: Save, ref: Save, will: Save) => ({ fort, ref, will });

export const CLASSES = {
	barbarian: {
		name: 'Barbarian',
		hitDie: 12,
		skillRanks: 4,
		bab: 'full',
		saves: saves('good', 'poor', 'poor'),
		alignmentText: 'Any nonlawful.',
		allowed: (a) => axes(a).law !== 'l',
		classSkills: [
			'Acrobatics',
			'Climb',
			'Craft',
			'Handle Animal',
			'Intimidate',
			'Knowledge (nature)',
			'Perception',
			'Ride',
			'Survival',
			'Swim'
		],
		page: 31,
		url: aon('Barbarian')
	},
	bard: {
		name: 'Bard',
		hitDie: 8,
		skillRanks: 6,
		bab: 'threeQuarters',
		saves: saves('poor', 'good', 'good'),
		alignmentText: 'Any.',
		allowed: any,
		classSkills: [
			'Acrobatics',
			'Appraise',
			'Bluff',
			'Climb',
			'Craft',
			'Diplomacy',
			'Disguise',
			'Escape Artist',
			'Intimidate',
			'Knowledge (all)',
			'Linguistics',
			'Perception',
			'Perform',
			'Profession',
			'Sense Motive',
			'Sleight of Hand',
			'Spellcraft',
			'Stealth',
			'Use Magic Device'
		],
		page: 34,
		url: aon('Bard')
	},
	cleric: {
		name: 'Cleric',
		hitDie: 8,
		skillRanks: 2,
		bab: 'threeQuarters',
		saves: saves('good', 'poor', 'good'),
		alignmentText:
			"A cleric's alignment must be within one step of her deity's, along either the law/chaos axis or the good/evil axis",
		// Depends on the deity's alignment, which the sheet doesn't know yet (D29).
		allowed: null,
		classSkills: [
			'Appraise',
			'Craft',
			'Diplomacy',
			'Heal',
			'Knowledge (arcana)',
			'Knowledge (history)',
			'Knowledge (nobility)',
			'Knowledge (planes)',
			'Knowledge (religion)',
			'Linguistics',
			'Profession',
			'Sense Motive',
			'Spellcraft'
		],
		page: 38,
		url: aon('Cleric')
	},
	druid: {
		name: 'Druid',
		hitDie: 8,
		skillRanks: 4,
		bab: 'threeQuarters',
		saves: saves('good', 'poor', 'good'),
		alignmentText: 'Any neutral.',
		allowed: (a) => axes(a).law === 'n' || axes(a).good === 'n',
		classSkills: [
			'Climb',
			'Craft',
			'Fly',
			'Handle Animal',
			'Heal',
			'Knowledge (geography)',
			'Knowledge (nature)',
			'Perception',
			'Profession',
			'Ride',
			'Spellcraft',
			'Survival',
			'Swim'
		],
		page: 48,
		url: aon('Druid')
	},
	fighter: {
		name: 'Fighter',
		hitDie: 10,
		skillRanks: 2,
		bab: 'full',
		saves: saves('good', 'poor', 'poor'),
		alignmentText: 'Any.',
		allowed: any,
		classSkills: [
			'Climb',
			'Craft',
			'Handle Animal',
			'Intimidate',
			'Knowledge (dungeoneering)',
			'Knowledge (engineering)',
			'Profession',
			'Ride',
			'Survival',
			'Swim'
		],
		page: 55,
		url: aon('Fighter')
	},
	monk: {
		name: 'Monk',
		hitDie: 8,
		skillRanks: 4,
		bab: 'threeQuarters',
		saves: saves('good', 'good', 'good'),
		alignmentText: 'Any lawful.',
		allowed: (a) => axes(a).law === 'l',
		classSkills: [
			'Acrobatics',
			'Climb',
			'Craft',
			'Escape Artist',
			'Intimidate',
			'Knowledge (history)',
			'Knowledge (religion)',
			'Perception',
			'Perform',
			'Profession',
			'Ride',
			'Sense Motive',
			'Stealth',
			'Swim'
		],
		page: 56,
		url: aon('Monk')
	},
	paladin: {
		name: 'Paladin',
		hitDie: 10,
		skillRanks: 2,
		bab: 'full',
		saves: saves('good', 'poor', 'good'),
		alignmentText: 'Lawful good.',
		allowed: (a) => a === 'lg',
		classSkills: [
			'Craft',
			'Diplomacy',
			'Handle Animal',
			'Heal',
			'Knowledge (nobility)',
			'Knowledge (religion)',
			'Profession',
			'Ride',
			'Sense Motive',
			'Spellcraft'
		],
		page: 60,
		url: aon('Paladin')
	},
	ranger: {
		name: 'Ranger',
		hitDie: 10,
		skillRanks: 6,
		bab: 'full',
		saves: saves('good', 'good', 'poor'),
		alignmentText: 'Any.',
		allowed: any,
		classSkills: [
			'Climb',
			'Craft',
			'Handle Animal',
			'Heal',
			'Intimidate',
			'Knowledge (dungeoneering)',
			'Knowledge (geography)',
			'Knowledge (nature)',
			'Perception',
			'Profession',
			'Ride',
			'Spellcraft',
			'Stealth',
			'Survival',
			'Swim'
		],
		page: 64,
		url: aon('Ranger')
	},
	rogue: {
		name: 'Rogue',
		hitDie: 8,
		skillRanks: 8,
		bab: 'threeQuarters',
		saves: saves('poor', 'good', 'poor'),
		alignmentText: 'Any.',
		allowed: any,
		classSkills: [
			'Acrobatics',
			'Appraise',
			'Bluff',
			'Climb',
			'Craft',
			'Diplomacy',
			'Disable Device',
			'Disguise',
			'Escape Artist',
			'Intimidate',
			'Knowledge (dungeoneering)',
			'Knowledge (local)',
			'Linguistics',
			'Perception',
			'Perform',
			'Profession',
			'Sense Motive',
			'Sleight of Hand',
			'Stealth',
			'Swim',
			'Use Magic Device'
		],
		page: 67,
		url: aon('Rogue')
	},
	sorcerer: {
		name: 'Sorcerer',
		hitDie: 6,
		skillRanks: 2,
		bab: 'half',
		saves: saves('poor', 'poor', 'good'),
		alignmentText: 'Any.',
		allowed: any,
		classSkills: [
			'Appraise',
			'Bluff',
			'Craft',
			'Fly',
			'Intimidate',
			'Knowledge (arcana)',
			'Profession',
			'Spellcraft',
			'Use Magic Device'
		],
		page: 70,
		url: aon('Sorcerer')
	},
	wizard: {
		name: 'Wizard',
		hitDie: 6,
		skillRanks: 2,
		bab: 'half',
		saves: saves('poor', 'poor', 'good'),
		alignmentText: 'Any.',
		allowed: any,
		classSkills: [
			'Appraise',
			'Craft',
			'Fly',
			'Knowledge (all)',
			'Linguistics',
			'Profession',
			'Spellcraft'
		],
		page: 77,
		url: aon('Wizard')
	}
} as const satisfies Record<string, ClassInfo>;

export type ClassId = keyof typeof CLASSES;

export function isClassId(x: unknown): x is ClassId {
	return typeof x === 'string' && Object.hasOwn(CLASSES, x);
}

/** Class ids in book order, for lists. */
export const CLASS_IDS = Object.keys(CLASSES) as ClassId[];

/** Base attack bonus for `levels` levels of one class (read off the class tables). */
export function baseAttack(p: Progression, levels: number): number {
	if (p === 'full') return levels;
	if (p === 'threeQuarters') return Math.floor((3 * levels) / 4);
	return Math.floor(levels / 2);
}

/** Base save bonus for `levels` levels of one class. */
export function baseSave(s: Save, levels: number): number {
	return s === 'good' ? 2 + Math.floor(levels / 2) : Math.floor(levels / 3);
}
