/**
 * Rules text shown beside calculated numbers (RTM RULES-10, RULES-12).
 * Quotes are Open Game Content from the Pathfinder Roleplaying Game Core
 * Rulebook, checked against the linked pages. See /legal for the OGL.
 */

export type RuleText = {
	/** Short verbatim quotes, joined by the UI. */
	quotes: string[];
	/** Book and page. */
	source: string;
	url: string;
};

const ABILITY_SCORES_URL = 'https://www.d20pfsrd.com/basics-ability-scores/ability-scores/';

export const RULES = {
	abilityModifier: {
		quotes: [
			'Each ability, after changes made because of race, has a modifier ranging from –5 to +5.',
			'A positive modifier is called a bonus, and a negative modifier is called a penalty.'
		],
		source: 'Core Rulebook pg. 17, Ability Modifiers',
		url: ABILITY_SCORES_URL
	},
	abilityDamage: {
		quotes: [
			'Damage: “…does not actually reduce an ability…”',
			'For every 2 points of damage you take to a single ability, apply a –1 penalty…',
			'Drain: “…actually reduces the relevant ability score…”',
			'Penalties cannot decrease your ability score to less than 1.'
		],
		source: 'Core Rulebook pg. 555, Ability Score Damage, Penalty, and Drain',
		url: 'https://aonprd.com/Rules.aspx?Name=Ability%20Score%20Damage,%20Penalty,%20and%20Drain&Category=Special%20Abilities'
	},
	generation: {
		quotes: [
			'Racial modifiers ... are applied after the scores are generated.',
			'No score can be reduced below 7 or raised above 18 using this method.'
		],
		source: 'Core Rulebook pg. 15, Generating Ability Scores',
		url: 'https://aonprd.com/Rules.aspx?Name=Generating%20Ability%20Scores&Category=Ability%20Scores'
	},
	levelUp: {
		quotes: [
			'Adding a level generally gives you … possibly a permanent +1 increase to one ability score of your choice…',
			'Second, apply any ability score increases due to gaining a level.'
		],
		source: 'Core Rulebook pg. 30, Table 3-1',
		url: 'https://aonprd.com/Rules.aspx?Name=Advancing%20Your%20Character&Category=Classes'
	},
	hitPoints: {
		quotes: [
			'A level 1 character begins with maximum hit points for its Hit Die roll.',
			'…a character always gains at least 1 hit point each time he advances in level.',
			'Whenever a character gains a level in his favored class, he receives either + 1 hit point or + 1 skill rank.'
		],
		source: 'Core Rulebook pg. 14, 16 and 31',
		url: 'https://aonprd.com/Rules.aspx?ID=84'
	},
	saves: {
		quotes: [
			'Your saving throw modifier is: Base save bonus + ability modifier',
			'…adds all of the hit points, base attack bonuses, and saving throw bonuses from a 1st-level wizard…'
		],
		source: 'Core Rulebook pg. 30 and 180',
		url: 'https://aonprd.com/Rules.aspx?ID=88'
	},
	skillRanks: {
		quotes: [
			'Each level, your character gains a number of skill ranks dependent upon your class plus your Intelligence modifier.',
			'…your character always gets at least 1 skill point per level.',
			'Humans gain 1 additional skill rank at 1st level and 1 additional rank whenever they gain a level.'
		],
		source: 'Core Rulebook pg. 16, 27 and 86',
		url: 'https://aonprd.com/Rules.aspx?ID=86'
	},
	aging: {
		quotes: [
			'At middle age, -1 to Str, Dex, and Con; +1 to Int, Wis, and Cha',
			'At old age, -2 to Str, Dex, and Con; +1 to Int, Wis, and Cha',
			'…at venerable age, -3 to Str, Dex, and Con; +1 to Int, Wis, and Cha',
			'The effects of each aging step are cumulative.'
		],
		source: 'Core Rulebook pg. 168, Table 7-2: Aging Effects',
		url: 'https://aonprd.com/Rules.aspx?Name=Age&Category=Vital%20Statistics'
	},
	stacking: {
		quotes: [
			'…bonuses of the same type are not cumulative (do not "stack")—only the greater bonus granted applies.',
			'Bonuses without a type always stack, unless they are from the same source.'
		],
		source: 'Core Rulebook, Glossary: Bonus',
		url: 'https://www.d20pfsrd.com/basics-ability-scores/glossary/'
	}
} as const satisfies Record<string, RuleText>;
