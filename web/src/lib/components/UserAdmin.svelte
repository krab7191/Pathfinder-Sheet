<script lang="ts">
	import { onMount } from 'svelte';
	import { NotSignedInError, type Account, type AdminApi, type Role } from '#lib/api.js';

	type Props = {
		api: AdminApi;
		/** The signed-in admin's username: their own row has no actions. */
		me: string;
		/** Called when there's no session (normally: go to the login page). */
		onSignedOut: () => void;
		/** Ask before something drastic. Defaults to the browser's dialog. */
		confirm?: (message: string) => boolean;
		/** Put text on the clipboard. Defaults to the Clipboard API. */
		copy?: (text: string) => Promise<void>;
	};

	let {
		api,
		me,
		onSignedOut,
		confirm = (m) => window.confirm(m),
		copy = (t) => navigator.clipboard.writeText(t)
	}: Props = $props();

	let accounts = $state<Account[]>([]);
	let loaded = $state(false);
	let listError = $state<string | null>(null);
	let actionError = $state<string | null>(null);
	let busy = $state(false);

	let newUsername = $state('');
	let newIsAdmin = $state(false);
	let formError = $state<string | null>(null);

	/** Credentials to hand over. Shown once, never stored. */
	let handover = $state<{ username: string; password: string; reset: boolean } | null>(null);
	let copied = $state(false);

	// Text built here rather than mixed into the markup: one expression per
	// attribute keeps the compiled output free of untestable fallbacks.
	const nameCell = (a: Account) => (a.username === me ? `${a.username} (you)` : a.username);
	const accessVerb = (a: Account) => (a.disabled ? 'Enable' : 'Disable');
	const roleVerb = (a: Account) => (a.role === 'admin' ? 'Make user' : 'Make admin');
	const devices = (a: Account) => (a.sessions === 1 ? '1 device' : `${a.sessions} devices`);

	function message(e: unknown): string {
		return e instanceof Error ? e.message : String(e);
	}

	/** Run an API call; sign-out goes to login, other errors go to `onError`. */
	async function run<T>(call: () => Promise<T>, onError: (m: string) => void): Promise<T | null> {
		busy = true;
		try {
			return await call();
		} catch (e) {
			if (e instanceof NotSignedInError) onSignedOut();
			else onError(message(e));
			return null;
		} finally {
			busy = false;
		}
	}

	async function refresh() {
		listError = null;
		const list = await run(
			() => api.list(),
			(m) => (listError = m)
		);
		if (list) {
			accounts = list;
			loaded = true;
		}
	}

	function replace(updated: Account) {
		accounts = accounts.map((a) => (a.id === updated.id ? updated : a));
	}

	async function create(event: SubmitEvent) {
		event.preventDefault();
		formError = null;
		const role: Role = newIsAdmin ? 'admin' : 'user';
		const created = await run(
			() => api.create(newUsername, role),
			(m) => (formError = m)
		);
		if (!created) return;
		accounts = [...accounts, created.account].sort((a, b) => a.username.localeCompare(b.username));
		handover = { username: created.account.username, password: created.password, reset: false };
		copied = false;
		newUsername = '';
		newIsAdmin = false;
	}

	async function act<T>(question: string | null, call: () => Promise<T>, done: (r: T) => void) {
		if (question && !confirm(question)) return;
		actionError = null;
		const result = await run(call, (m) => (actionError = m));
		if (result !== null) done(result);
	}

	const resetPassword = (a: Account) =>
		act(
			`Reset ${a.username}'s password? They'll be signed out everywhere.`,
			() => api.resetPassword(a.id),
			(r) => {
				handover = { username: a.username, password: r.password, reset: true };
				copied = false;
				replace({ ...a, sessions: 0 });
			}
		);

	const setEnabled = (a: Account, enabled: boolean) =>
		act(
			enabled ? null : `Disable ${a.username}? They'll be signed out immediately.`,
			() => api.setEnabled(a.id, enabled),
			replace
		);

	const setRole = (a: Account, role: Role) =>
		act(
			role === 'admin'
				? `Make ${a.username} an admin? They'll be able to manage all accounts.`
				: null,
			() => api.setRole(a.id, role),
			replace
		);

	const remove = (a: Account) =>
		act(
			`Remove ${a.username} and everything they own? This can't be undone.`,
			() => api.remove(a.id).then(() => true),
			() => (accounts = accounts.filter((x) => x.id !== a.id))
		);

	async function copyPassword(password: string) {
		try {
			await copy(password);
			copied = true;
		} catch {
			// Clipboard blocked (permissions, old browser): the password is on screen to copy by hand.
			copied = false;
		}
	}

	onMount(refresh);
</script>

<section aria-labelledby="add-heading">
	<h2 id="add-heading">Add a user</h2>
	<form onsubmit={create}>
		<label>
			Username
			<input
				name="username"
				bind:value={newUsername}
				required
				autocomplete="off"
				autocapitalize="none"
				spellcheck="false"
				aria-describedby={formError ? 'add-error' : 'add-hint'}
			/>
		</label>
		<p id="add-hint" class="hint">
			3–32 letters, digits, '.', '_' or '-'. A password is generated for you.
		</p>
		<label class="inline">
			<input type="checkbox" bind:checked={newIsAdmin} />
			Admin (can manage users)
		</label>
		{#if formError}
			<p id="add-error" role="alert">{formError}</p>
		{/if}
		<button type="submit" disabled={busy}>Add user</button>
	</form>
</section>

{#if handover}
	<section class="handover" aria-labelledby="handover-heading" role="status" data-testid="handover">
		<h2 id="handover-heading">
			{`${handover.reset ? 'New password' : 'New user'} for ${handover.username}`}
		</h2>
		<p>Give these to them now. The password is shown only once and isn't stored anywhere.</p>
		<dl>
			<dt>Username</dt>
			<dd><code>{handover.username}</code></dd>
			<dt>Password</dt>
			<dd><code data-testid="handover-password">{handover.password}</code></dd>
		</dl>
		<button type="button" onclick={() => copyPassword(handover!.password)}>
			{copied ? 'Copied' : 'Copy password'}
		</button>
		<button type="button" onclick={() => (handover = null)}>Done</button>
	</section>
{/if}

<section aria-labelledby="users-heading">
	<h2 id="users-heading">Users</h2>
	{#if actionError}
		<p role="alert">{actionError}</p>
	{/if}
	{#if loaded}
		<!-- Focusable so keyboard users can scroll it sideways on small screens. -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div class="scroll" role="region" aria-label="Users table" tabindex="0">
			<table>
				<thead>
					<tr>
						<th scope="col">Username</th>
						<th scope="col">Role</th>
						<th scope="col">Access</th>
						<th scope="col">Signed in</th>
						<th scope="col">Added</th>
						<th scope="col">Actions</th>
					</tr>
				</thead>
				<tbody>
					{#each accounts as a (a.id)}
						<tr data-testid={`account-${a.username}`}>
							<th scope="row">{nameCell(a)}</th>
							<td>{a.role === 'admin' ? 'Admin' : 'User'}</td>
							<td>{a.disabled ? 'Disabled' : 'Active'}</td>
							<td>{devices(a)}</td>
							<td><time datetime={a.created_at}>{a.created_at.slice(0, 10)}</time></td>
							<td class="actions">
								{#if a.username === me}
									<span class="hint">Another admin can change your account.</span>
								{:else}
									<button
										type="button"
										disabled={busy}
										aria-label={`Reset password for ${a.username}`}
										onclick={() => resetPassword(a)}
									>
										Reset password
									</button>
									<button
										type="button"
										disabled={busy}
										aria-label={`${accessVerb(a)} ${a.username}`}
										onclick={() => setEnabled(a, a.disabled)}
									>
										{accessVerb(a)}
									</button>
									<button
										type="button"
										disabled={busy}
										aria-label={`${roleVerb(a)}: ${a.username}`}
										onclick={() => setRole(a, a.role === 'admin' ? 'user' : 'admin')}
									>
										{roleVerb(a)}
									</button>
									<button
										type="button"
										disabled={busy}
										aria-label={`Remove ${a.username}`}
										onclick={() => remove(a)}
									>
										Remove
									</button>
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else if listError}
		<p role="alert">{listError}</p>
		<button type="button" onclick={refresh}>Retry</button>
	{:else}
		<p aria-busy="true">Loading…</p>
	{/if}
</section>

<style>
	section {
		margin-block: 1.5rem;
	}
	label {
		display: block;
	}
	.inline {
		margin-block: 0.5rem;
	}
	.hint {
		font-size: 0.875rem;
		opacity: 0.8;
	}
	.handover {
		border: 2px solid currentColor;
		border-radius: 0.5rem;
		padding: 0.75rem 1rem;
	}
	code {
		font-size: 1.125rem;
	}
	.scroll {
		overflow-x: auto;
	}
	.scroll:focus-visible {
		outline: 2px solid currentColor;
		outline-offset: 2px;
	}
	table {
		border-collapse: collapse;
	}
	th,
	td {
		padding: 0.4rem 0.6rem;
		text-align: left;
		vertical-align: top;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
	}
</style>
