<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { NotSignedInError, type Me } from '#lib/api.js';

	type Props = {
		/** Loads the signed-in user. */
		load: () => Promise<Me>;
		/** Called when there's no session (normally: go to the login page). */
		onSignedOut: () => void;
	};

	let { load, onSignedOut }: Props = $props();

	let me = $state<Me | null>(null);
	let error = $state<string | null>(null);

	function refresh() {
		error = null;
		load().then(
			(user) => (me = user),
			(e: unknown) => {
				if (e instanceof NotSignedInError) onSignedOut();
				else error = e instanceof Error ? e.message : String(e);
			}
		);
	}

	onMount(refresh);
</script>

{#if me}
	<p>Signed in as <strong>{me.username}</strong></p>
	{#if me.role === 'admin'}
		<p><a href={resolve('/admin')}>Manage users</a></p>
	{/if}
	<form method="post" action="/logout">
		<button type="submit">Sign out</button>
	</form>
{:else if error}
	<p role="alert">{error}</p>
	<button type="button" onclick={refresh}>Retry</button>
{:else}
	<p aria-busy="true">Loading…</p>
{/if}
