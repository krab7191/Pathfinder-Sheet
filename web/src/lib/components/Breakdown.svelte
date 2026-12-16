<script lang="ts">
	// A calculated number that explains itself (RTM RULES-10): the value is a
	// button; it opens a panel with every contribution and the rule behind it.
	// Uses the native popover: keyboard, touch, Escape and light-dismiss for free.
	import { signed, type Derived } from '#lib/rules/abilities.js';
	import type { RuleText } from '#lib/rules/text.js';

	type Props = {
		/** What the number is ("Strength modifier"). */
		label: string;
		result: Derived;
		/** How to show values (default: plain). */
		format?: (n: number) => string;
		rules?: readonly RuleText[];
	};

	let { label, result, format = String, rules = [] }: Props = $props();

	const id = $props.id();
	const shown = $derived(format(result.value));
	const buttonLabel = $derived(`${label}: ${shown}. Show how it's worked out`);
	const heading = $derived(`${label}: ${shown}`);
</script>

<button type="button" class="value" popovertarget={id} aria-label={buttonLabel}>{shown}</button>
<div popover="auto" {id} class="panel" role="dialog" aria-label={heading}>
	<p class="heading"><strong>{heading}</strong></p>
	<table>
		<tbody>
			{#each result.parts as part, i (i)}
				<tr class:ignored={!part.applied}>
					<th scope="row">{part.label}</th>
					<!-- The first part is the starting value; the rest are adjustments: +2, –1. -->
					<td>{i === 0 ? format(part.value) : signed(part.value)}</td>
				</tr>
				{#if part.reason}
					<tr class="reason">
						<td colspan="2">{`Not counted: ${part.reason}`}</td>
					</tr>
				{/if}
			{/each}
		</tbody>
	</table>
	{#each rules as rule (rule.url)}
		<blockquote cite={rule.url}>
			{#each rule.quotes as quote (quote)}
				<p>{quote}</p>
			{/each}
			<footer>
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- external rules page, not an app route -->
				<a href={rule.url} target="_blank" rel="noopener noreferrer">{rule.source}</a>
			</footer>
		</blockquote>
	{/each}
	<button type="button" popovertarget={id} popovertargetaction="hide">Close</button>
</div>

<style>
	/* The number itself: a stat badge you can open. */
	.value {
		min-width: 3.25ch;
		padding: 0.15rem 0.5rem;
		min-height: 2rem;
		font-family: var(--serif);
		font-size: 1.1rem;
		font-variant-numeric: tabular-nums;
		letter-spacing: 0;
		color: var(--ink);
		background: var(--field);
		border: 1px solid var(--rule);
		border-radius: 0.35rem;
		box-shadow: inset 0 -2px 0 var(--rule-soft);
	}
	.value:hover {
		border-color: var(--accent);
	}
	.panel {
		max-width: min(32rem, 92vw);
		padding: 0.9rem 1.1rem;
		color: var(--ink);
		background: var(--panel);
		border: 1px solid var(--rule);
		border-radius: var(--radius);
		box-shadow:
			var(--shadow),
			inset 0 0 0 3px var(--panel),
			inset 0 0 0 4px var(--rule-soft);
	}
	.panel::backdrop {
		background: rgb(0 0 0 / 0.15);
	}
	.heading {
		margin-block: 0 0.5rem;
		font-family: var(--display);
		border-bottom: 1px solid var(--rule);
		padding-bottom: 0.35rem;
	}
	table {
		border-collapse: collapse;
		margin-block-end: 0.5rem;
		width: 100%;
	}
	th,
	td {
		padding: 0.2rem 0.5rem 0.2rem 0;
		text-align: left;
		font-weight: normal;
		border: 0;
	}
	td {
		text-align: right;
		font-variant-numeric: tabular-nums;
		font-weight: 700;
	}
	.ignored th,
	.ignored td {
		text-decoration: line-through;
		color: var(--ink-soft);
	}
	.reason td {
		text-align: left;
		font-weight: normal;
		font-size: 0.875rem;
		color: var(--ink-soft);
	}
	blockquote {
		margin: 0.6rem 0;
		padding: 0.25rem 0 0.25rem 0.75rem;
		border-inline-start: 3px solid var(--rule);
		font-size: 0.9rem;
		font-style: italic;
	}
	blockquote p {
		margin-block: 0.25rem;
	}
	blockquote footer {
		font-style: normal;
		font-size: 0.85rem;
	}
</style>
