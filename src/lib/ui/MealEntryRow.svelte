<script lang="ts">
	import Pencil from 'lucide-svelte/icons/pencil';
	import Trash2 from 'lucide-svelte/icons/trash-2';
	import { FOOD_MAP } from '#lib/core/catalog/foods.ts';
	import { isEstimatedEntry } from '#lib/core/meal/entry.ts';
	import { t } from '#lib/state/i18n.ts';
	import { entryName, formatEntryAmount, formatTime, formatUnits } from '#lib/state/mealFormat.ts';
	import { settingsStore } from '#lib/state/settings.svelte.ts';
	import type { StoredMealEntry } from '#lib/types/index.ts';
	import FoodIcon from './FoodIcon.svelte';

	interface Props {
		entry: StoredMealEntry;
		onEdit: () => void;
		onRemove: () => void;
	}

	let { entry, onEdit, onRemove }: Props = $props();

	let name = $derived(entryName(entry));
	let category = $derived(
		(entry.foodId ? FOOD_MAP[entry.foodId]?.category : undefined) ??
			(entry.unit === 'ml' ? ('getraenke' as const) : undefined)
	);
	let kind = $derived(
		entry.source === 'barcode' ? ('barcode' as const) : entry.source === 'ocr' ? ('label' as const) : undefined
	);
	let time = $derived(new Date(entry.timestamp));
</script>

<button type="button" class="edit" onclick={onEdit}>
	<FoodIcon {category} {kind} size={20} slot={true} />
	<span class="info">
		<span class="entry-name">{name}</span>
		{#if entry.variantLabel}
			<span class="entry-variant">{entry.variantLabel.split(' · ').map(t).join(' · ')}</span>
		{/if}
		<span class="entry-sub tabular">
			{formatEntryAmount(entry)}{#if !Number.isNaN(time.getTime())}{` · ${formatTime(time)}`}{/if}
			<Pencil size={13} class="pencil" aria-hidden="true" />
		</span>
	</span>
	<span class="entry-value tabular">{formatUnits(entry.carbsGrams, isEstimatedEntry(entry))}</span>
	<span class="sr-only">{t('Bearbeiten')}</span>
</button>
<button
	type="button"
	class="icon-delete"
	aria-label={settingsStore.language === 'de' ? `${name} entfernen` : `${t('Entfernen')} ${name}`}
	onclick={onRemove}
>
	<Trash2 size={16} aria-hidden="true" />
</button>

<style>
	.edit {
		position: relative;
		flex: 1;
		min-width: 0;
		min-height: 56px;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 10px;
		padding: 8px 0;
		border-radius: 12px;
		text-align: left;
	}

	.edit :global(.pencil) {
		display: inline;
		margin-left: 2px;
		vertical-align: -1px;
	}

	.info {
		flex: 1 1 110px;
		min-width: 0;
		display: flex;
		flex-direction: column;
		overflow-wrap: anywhere;
	}

	.entry-name,
	.entry-value {
		font-size: 0.94rem;
		font-weight: 600;
	}

	.entry-value {
		white-space: nowrap;
	}

	.entry-variant,
	.entry-sub {
		font-size: 0.8rem;
		color: var(--sheet-text-muted);
	}

	.icon-delete {
		display: grid;
		place-items: center;
		flex-shrink: 0;
		width: 44px;
		height: 44px;
		border-radius: var(--radius-slot);
		color: var(--sheet-text-muted);
	}

	.icon-delete:hover {
		background: rgba(180, 35, 24, 0.08);
		color: var(--danger);
	}
</style>
