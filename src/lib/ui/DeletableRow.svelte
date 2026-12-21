<script lang="ts">
	import Trash2 from 'lucide-svelte/icons/trash-2';
	import type { Snippet } from 'svelte';
	import { t } from '#lib/state/i18n.ts';

	let { name, label, onDelete, children }: {
		name: string;
		label: string;
		onDelete: () => boolean;
		children: Snippet;
	} = $props();

	let confirming = $state(false);
	let failed = $state(false);
</script>

{#if confirming}
	<span class="name">{#if failed}<span role="alert">{t('Löschen nicht möglich.')}</span>{:else}{name}{/if}</span>
	<button type="button" onclick={() => { confirming = false; failed = false; }}>{t('Abbrechen')}</button>
	<button type="button" class="danger" onclick={() => (failed = !onDelete())}>{t('Löschen')}</button>
{:else}
	{@render children()}
	<button type="button" class="trash" aria-label={label + ' · ' + name} onclick={() => (confirming = true)}>
		<Trash2 size={16} aria-hidden="true" />
	</button>
{/if}

<style>
	.name {
		flex: 1;
		min-width: 0;
		text-overflow: ellipsis;
		overflow: hidden;
		white-space: nowrap;
		font-size: 0.88rem;
	}
	button {
		min-height: 44px;
		padding: 0 10px;
		border-radius: var(--radius-slot);
		font-size: 0.83rem;
		font-weight: 600;
	}
	.trash {
		display: grid;
		place-items: center;
		min-width: 44px;
		color: var(--sheet-text-muted);
	}
	.danger, .trash:hover {
		color: var(--danger);
		background: rgba(180, 35, 24, 0.08);
	}
	[role="alert"] {
		color: var(--danger);
		font-size: 0.8rem;
	}
</style>
