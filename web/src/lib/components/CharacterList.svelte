<script lang="ts">
	// The signed-in user's characters: open, create, delete (D26).
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { NotSignedInError, type CharacterSummary, type CharactersApi } from '#lib/api.js';
	import { blankSheet } from '#lib/rules/sheet.js';
	import { RACES, isRaceId } from '#lib/rules/races.js';

	type Props = {
		api: CharactersApi;
		onSignedOut: () => void;
		/** Go to a character (normally: navigate to its page). */
		open: (id: string) => void;
		confirm?: (message: string) => boolean;
	};

	let { api, onSignedOut, open, confirm = (m) => window.confirm(m) }: Props = $props();

	let characters = $state<CharacterSummary[]>([]);
	let loaded = $state(false);
	let busy = $state(false);
	let error = $state<string | null>(null);

	function fail(e: unknown) {
		if (e instanceof NotSignedInError) onSignedOut();
		else error = e instanceof Error ? e.message : String(e);
	}

	async function refresh() {
		error = null;
		try {
			characters = await api.list();
			loaded = true;
		} catch (e) {
			fail(e);
		}
	}

	async function create() {
		busy = true;
		error = null;
		try {
			const c = await api.create(blankSheet());
			open(c.id);
		} catch (e) {
			fail(e);
		} finally {
			busy = false;
		}
	}

	async function remove(c: CharacterSummary) {
		if (!confirm(`Delete ${c.name}? This can't be undone.`)) return;
		error = null;
		try {
			await api.remove(c.id);
			characters = characters.filter((x) => x.id !== c.id);
		} catch (e) {
			fail(e);
		}
	}

	/** "Half-orc · Barbarian 5", or nothing. Current sheets store a race id; old ones, text. */
	function details(c: CharacterSummary): string {
		const race = isRaceId(c.race) ? RACES[c.race].name : c.race;
		return [race, c.level].filter((x) => x.trim() !== '').join(' · ');
	}

	onMount(refresh);
</script>

<section aria-labelledby="characters-heading">
	<h2 id="characters-heading">Your characters</h2>
	<button type="button" class="primary" onclick={create} disabled={busy}>New character</button>

	{#if error}
		<p role="alert">{error}</p>
		<button type="button" onclick={refresh}>Retry</button>
	{/if}

	{#if !loaded}
		{#if !error}<p aria-busy="true">Loading…</p>{/if}
	{:else if characters.length === 0}
		<p>No characters yet. Start one with <strong>New character</strong>.</p>
	{:else}
		<ul>
			{#each characters as c (c.id)}
				<li data-testid="character">
					<a href={resolve('/characters/[id]', { id: c.id })}>{c.name}</a>
					{#if details(c)}<span class="details">{details(c)}</span>{/if}
					<button type="button" aria-label={`Delete ${c.name}`} onclick={() => remove(c)}>
						Delete
					</button>
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	ul {
		list-style: none;
		padding: 0;
		margin: 1rem 0 0;
		display: grid;
		gap: 0.5rem;
	}
	li {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 0.75rem;
		align-items: center;
		padding: 0.6rem 0.75rem;
		background: var(--field);
		border: 1px solid var(--rule-soft);
		border-left: 4px solid var(--accent);
		border-radius: 0.25rem;
	}
	a {
		font-family: var(--display);
		font-weight: 700;
		font-size: 1.1rem;
		letter-spacing: 0.03em;
	}
	.details {
		color: var(--ink-soft);
		font-style: italic;
	}
	li button {
		margin-left: auto;
	}
</style>
