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
	<h1>charsheet</h1>
	<Account load={() => fetchMe()} onSignedOut={signedOut} />
	<CharacterList
		api={charactersApi()}
		onSignedOut={signedOut}
		open={(id: string) => goto(resolve('/characters/[id]', { id }))}
	/>
</main>
