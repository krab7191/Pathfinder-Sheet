<script lang="ts">
	// Thin wiring only: behaviour lives in #lib and is unit-tested there; this
	// file is covered by the Playwright e2e suite (docs/DECISIONS.md D17).
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import Account from '#lib/components/Account.svelte';
	import CharacterList from '#lib/components/CharacterList.svelte';
	import { charactersApi, fetchMe, loginUrl } from '#lib/api.js';

	const signedOut = () => location.assign(loginUrl(location));
</script>

<svelte:head>
	<title>charsheet</title>
</svelte:head>

<main>
	<header class="masthead">
		<h1>charsheet</h1>
		<div class="account"><Account load={() => fetchMe()} onSignedOut={signedOut} /></div>
	</header>
	<CharacterList
		api={charactersApi()}
		onSignedOut={signedOut}
		open={(id: string) => goto(resolve('/characters/[id]', { id }))}
	/>
</main>

<style>
	.masthead {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem 1.5rem;
		border-bottom: 3px double var(--rule);
		margin-bottom: 1.25rem;
	}
	.account :global(p),
	.account :global(form) {
		display: inline-block;
		margin: 0.25rem 0 0.25rem 0.75rem;
	}
</style>
