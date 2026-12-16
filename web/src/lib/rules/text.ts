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
