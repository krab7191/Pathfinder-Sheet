/**
 * Core Rulebook races (RTM RULES-5). Open Game Content, checked against
 * Archives of Nethys, e.g. https://aonprd.com/RacesDisplay.aspx?ItemName=Dwarf
 * (Core Rulebook pg. 21–27).
 */
import type { Ability } from './sheet';

export type Size = 'Small' | 'Medium';

export type Race = {
	name: string;
	/** Fixed ability adjustments. Empty for races that choose one ability instead. */
	abilities: Partial<Record<Ability, number>>;
	/** "+2 to One Ability Score": the player picks which. */
	chooseOneAbility: boolean;
	size: Size;
	/** Feet. */
	speed: number;
	/** Dwarves' "Slow and Steady". */
	speedNeverReducedByLoad: boolean;
	languages: string;
	source: string;
	url: string;
};

const aon = (name: string) => `https://aonprd.com/RacesDisplay.aspx?ItemName=${name}`;
const CRB = 'Core Rulebook';

export const RACES = {
	dwarf: {
		name: 'Dwarf',
		abilities: { con: 2, wis: 2, cha: -2 },
		chooseOneAbility: false,
		size: 'Medium',
		speed: 20,
		speedNeverReducedByLoad: true,
		languages: 'Common and Dwarven',
		source: CRB,
		url: aon('Dwarf')
	},
	elf: {
		name: 'Elf',
		abilities: { dex: 2, int: 2, con: -2 },
		chooseOneAbility: false,
		size: 'Medium',
		speed: 30,
		speedNeverReducedByLoad: false,
		languages: 'Common and Elven',
		source: CRB,
		url: aon('Elf')
	},
	gnome: {
		name: 'Gnome',
		abilities: { con: 2, cha: 2, str: -2 },
		chooseOneAbility: false,
		size: 'Small',
		speed: 20,
		speedNeverReducedByLoad: false,
		languages: 'Common, Gnome and Sylvan',
		source: CRB,
		url: aon('Gnome')
	},
	'half-elf': {
		name: 'Half-elf',
		abilities: {},
		chooseOneAbility: true,
		size: 'Medium',
		speed: 30,
		speedNeverReducedByLoad: false,
		languages: 'Common and Elven',
		source: CRB,
		url: aon('Half-Elf')
	},
	'half-orc': {
		name: 'Half-orc',
		abilities: {},
		chooseOneAbility: true,
		size: 'Medium',
		speed: 30,
		speedNeverReducedByLoad: false,
		languages: 'Common and Orc',
		source: CRB,
		url: aon('Half-Orc')
	},
	halfling: {
		name: 'Halfling',
		abilities: { dex: 2, cha: 2, str: -2 },
		chooseOneAbility: false,
		size: 'Small',
		speed: 20,
		speedNeverReducedByLoad: false,
		languages: 'Common and Halfling',
		source: CRB,
		url: aon('Halfling')
	},
	human: {
		name: 'Human',
		abilities: {},
		chooseOneAbility: true,
		size: 'Medium',
		speed: 30,
		speedNeverReducedByLoad: false,
		languages: 'Common, plus one ethnic language',
		source: CRB,
		url: aon('Human')
	}
} as const satisfies Record<string, Race>;

export type RaceId = keyof typeof RACES;

export function isRaceId(id: unknown): id is RaceId {
	return typeof id === 'string' && Object.hasOwn(RACES, id);
}

/** The race whose name matches `text` (case-insensitive, e.g. from an old free-text sheet). */
export function raceFromText(text: string): RaceId | null {
	const t = text.trim().toLowerCase();
	const hit = (Object.keys(RACES) as RaceId[]).find((id) => RACES[id].name.toLowerCase() === t);
	return hit ?? null;
}
