<script lang="ts">
	// A calculated number that explains itself (RTM RULES-10): the value is a
	// button; it opens a panel with every contribution and the rule behind it.
	// Uses the native popover: keyboard, touch, Escape and light-dismiss for free.
	import type { Derived } from '#lib/rules/abilities.js';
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
					<td>{format(part.value)}</td>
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
	.value {
		min-width: 3ch;
		font-variant-numeric: tabular-nums;
		font-weight: bold;
	}
	.panel {
		max-width: min(32rem, 92vw);
		padding: 0.75rem 1rem;
		border: 2px solid currentColor;
		border-radius: 0.5rem;
	}
	.heading {
		margin-block: 0 0.5rem;
	}
	table {
		border-collapse: collapse;
		margin-block-end: 0.5rem;
	}
	th,
	td {
		padding: 0.15rem 0.5rem 0.15rem 0;
		text-align: left;
		font-weight: normal;
	}
	td {
		text-align: right;
		font-variant-numeric: tabular-nums;
	}
	.ignored th,
	.ignored td {
		text-decoration: line-through;
	}
	.reason td {
		text-align: left;
		font-size: 0.875rem;
	}
	blockquote {
		margin: 0.5rem 0;
		padding-inline-start: 0.75rem;
		border-inline-start: 3px solid currentColor;
		font-size: 0.875rem;
	}
	blockquote p {
		margin-block: 0.25rem;
	}
</style>
