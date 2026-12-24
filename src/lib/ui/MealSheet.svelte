<script lang="ts">
	import { tick } from 'svelte';
	import BookmarkPlus from 'lucide-svelte/icons/bookmark-plus';
	import ChevronLeft from 'lucide-svelte/icons/chevron-left';
	import History from 'lucide-svelte/icons/history';
	import Plus from 'lucide-svelte/icons/plus';
	import Trash2 from 'lucide-svelte/icons/trash-2';
	import { isEstimatedEntry } from '#lib/core/meal/entry.ts';
	import { decimal, t } from '#lib/state/i18n.ts';
	import { mealStore } from '#lib/state/meal.svelte.ts';
	import { formatMealDate } from '#lib/state/mealFormat.ts';
	import { settingsStore } from '#lib/state/settings.svelte.ts';
	import BottomSheet from './BottomSheet.svelte';
	import CarbsForm from './CarbsForm.svelte';
	import MealEntryForm from './MealEntryForm.svelte';
	import MealEntryRow from './MealEntryRow.svelte';
	import MealHistory from './MealHistory.svelte';
	import SaveMealForm from './SaveMealForm.svelte';
	import StaleMeal from './StaleMeal.svelte';
	import StorageNotice from './StorageNotice.svelte';
	import UndoBar from './UndoBar.svelte';

	let { open, onClose, onAddFood }: { open: boolean; onClose: () => void; onAddFood: () => void } =
		$props();

	const CLOCK_INTERVAL_MS = 60_000;

	let showHistory = $state(false);
	let form = $state<'carbs' | 'save' | null>(null);
	let editingId = $state<string | null>(null);
	let justSaved = $state(false);
	let bodyEl = $state<HTMLElement | null>(null);

	let unitMode = $derived(settingsStore.unitMode);
	let total = $derived(unitMode === 'BE' ? mealStore.totalBe : mealStore.totalKe);
	let estimated = $derived(mealStore.entries.some(isEstimatedEntry));
	let approx = $derived(estimated ? '~' : '');
	let otherUnit = $derived(
		`${approx}${unitMode === 'BE' ? `${decimal(mealStore.totalKe)} KE` : `${decimal(mealStore.totalBe)} BE`}`
	);
	let title = $derived(t(showHistory ? 'Verlauf' : 'Mahlzeit'));
	let hasCurrentMeal = $derived(mealStore.count > 0 && !mealStore.stale);

	$effect(() => {
		if (open) return;
		showHistory = false;
		resetForms();
	});

	// This component stays mounted, so the meal also goes stale while the camera is showing.
	$effect(() => {
		const timer = setInterval(() => mealStore.refreshClock(), CLOCK_INTERVAL_MS);
		return () => clearInterval(timer);
	});

	function resetForms() {
		form = null;
		editingId = null;
		justSaved = false;
	}

	/** Runs an action that replaces the focused button, and keeps the focus inside the sheet. */
	async function change(action: () => void) {
		resetForms();
		action();
		await tick();
		if (!bodyEl?.contains(document.activeElement)) bodyEl?.focus({ preventScroll: true });
	}

	function openForm(next: 'carbs' | 'save') {
		resetForms();
		form = next;
	}

	function close() {
		mealStore.dismissUndo();
		onClose();
	}

	function reuse(id: string) {
		const meal = mealStore.history.find((item) => item.id === id);
		if (!meal) return;
		void change(() => {
			mealStore.appendEntries(meal.entries);
			showHistory = false;
		});
	}
</script>

<svelte:document
	onvisibilitychange={() => {
		if (!document.hidden) mealStore.refreshClock();
	}}
/>

{#snippet footer()}
	<div class="footer-actions">
		<button type="button" class="clear-btn" onclick={() => change(() => mealStore.clear())}>
			<Trash2 size={16} aria-hidden="true" />
			{t('Leeren')}
		</button>
		<button type="button" class="finish-btn" onclick={() => change(() => mealStore.finish())}>
			{t('Abschließen')}
		</button>
	</div>
{/snippet}

<BottomSheet
	{open}
	variant="modal"
	label={title}
	title={hasCurrentMeal && !showHistory ? `${title} (${mealStore.count})` : title}
	subtitle={hasCurrentMeal && !showHistory ? formatMealDate(mealStore.touchedAt) : undefined}
	closeLabel={t('Mahlzeit schließen')}
	onClose={close}
	footer={hasCurrentMeal && !showHistory && !form && !editingId ? footer : undefined}
>
	<div class="body" bind:this={bodyEl} tabindex="-1">
		<StorageNotice error={mealStore.persistError} />
		{#if mealStore.undoAction}
			<UndoBar action={mealStore.undoAction} onUndo={() => change(() => mealStore.undo())} />
		{/if}

		{#if showHistory}
			<button type="button" class="tool back" onclick={() => change(() => (showHistory = false))}>
				<ChevronLeft size={16} aria-hidden="true" />
				{t('Zurück')}
			</button>
			<MealHistory
				onReuse={reuse}
				onRemove={(id) => change(() => mealStore.removeFinished(id))}
			/>
		{:else}
			{#if mealStore.stale}
				<StaleMeal
					onFinish={() => change(() => mealStore.finish())}
					onContinue={() => change(() => mealStore.continueMeal())}
				/>
			{:else if mealStore.count === 0}
				<p class="empty-state">{t('Noch nichts hinzugefügt.')}</p>
			{:else}
				<section class="total-card">
					<div class="total-primary tabular">
						{#if estimated}<span class="total-estimate" aria-hidden="true">~</span><span class="sr-only">{t('Geschätzt')}</span>{/if}
						<span class="total-number">{decimal(total)}</span>
						<span class="total-unit">{unitMode}</span>
					</div>
					<div class="total-meta tabular">
						<span>{approx}{decimal(mealStore.totalCarbs)} {t('g')} {t('KH')}</span>
						<span aria-hidden="true">·</span>
						<span>{otherUnit}</span>
					</div>
				</section>

				<ul class="entry-list">
					{#each mealStore.entries as entry (entry.id)}
						<li class="entry-row">
							{#if editingId === entry.id}
								<MealEntryForm {entry} onClose={() => change(() => {})} />
							{:else}
								<MealEntryRow
									{entry}
									onEdit={() => {
										resetForms();
										editingId = entry.id;
									}}
									onRemove={() => change(() => mealStore.remove(entry.id))}
								/>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}

			{#if form === 'carbs'}
				<CarbsForm onAdded={() => change(() => {})} onCancel={() => change(() => {})} />
			{:else if form === 'save' && hasCurrentMeal}
				<SaveMealForm
					onSaved={() => change(() => {}).then(() => (justSaved = true))}
					onCancel={() => change(() => {})}
				/>
			{:else}
				<div class="tools">
					{#if !mealStore.stale}
						<button
							type="button"
							class="tool add-food"
							onclick={() => {
								mealStore.dismissUndo();
								onAddFood();
							}}
						>
							<Plus size={16} aria-hidden="true" />
							{t('Lebensmittel hinzufügen')}
						</button>
						<button type="button" class="tool" onclick={() => openForm('carbs')}>
							<Plus size={16} aria-hidden="true" />
							{t('KH direkt eingeben')}
						</button>
					{/if}
					{#if hasCurrentMeal}
						<button
							type="button"
							class="tool"
							data-testid="saved-meal-open-save"
							onclick={() => openForm('save')}
						>
							<BookmarkPlus size={16} aria-hidden="true" />
							{t('Mahlzeit speichern')}
						</button>
					{/if}
					{#if mealStore.history.length > 0}
						<button type="button" class="tool" onclick={() => change(() => (showHistory = true))}>
							<History size={16} aria-hidden="true" />
							{t('Verlauf')}
						</button>
					{/if}
				</div>
				{#if justSaved}
					<p class="saved-notice" role="status" data-testid="saved-meal-saved-notice">
						{t('Gespeichert')}
					</p>
				{/if}
			{/if}
		{/if}
	</div>
</BottomSheet>

<style>
	.body {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}

	.body:focus {
		outline: none;
	}

	.empty-state {
		padding: 36px 0;
		text-align: center;
		color: var(--sheet-text-muted);
		font-size: 0.94rem;
	}

	.total-card {
		padding: 18px 20px;
		border-radius: 18px;
		background: var(--sheet-surface);
		border: 1px solid var(--sheet-hairline);
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.total-primary {
		display: flex;
		align-items: baseline;
		gap: 6px;
	}

	.total-number {
		font-size: 2.35rem;
		font-weight: 700;
		letter-spacing: -0.035em;
		line-height: 1.02;
	}

	.total-estimate {
		font-size: 1.5rem;
		color: var(--sheet-text-muted);
	}

	.total-unit {
		font-size: 1.1rem;
		font-weight: 700;
		color: var(--accent-strong);
	}

	.total-meta {
		display: flex;
		flex-wrap: wrap;
		gap: 0 6px;
		font-size: 0.84rem;
		color: var(--sheet-text-muted);
	}

	.entry-list {
		list-style: none;
		margin: 0;
		padding: 0;
		border-top: 1px solid var(--sheet-hairline);
	}

	.entry-row {
		display: flex;
		align-items: center;
		gap: 4px;
		padding: 4px 0;
		border-bottom: 1px solid var(--sheet-hairline);
	}

	.tools {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	.tool {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 44px;
		padding: 0 12px;
		border-radius: 12px;
		background: var(--sheet-surface);
		border: 1px solid var(--sheet-hairline);
		font-size: 0.86rem;
		font-weight: 500;
	}

	.add-food {
		flex: 1 1 100%;
		justify-content: center;
		border-color: var(--accent);
		color: var(--accent-strong);
		font-weight: 600;
	}

	.back {
		align-self: flex-start;
	}

	.saved-notice {
		font-size: 0.84rem;
		font-weight: 600;
		color: var(--accent-strong);
	}

	.footer-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}

	.clear-btn,
	.finish-btn {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 46px;
		padding: 0 12px;
		border-radius: 14px;
		font-size: 0.9rem;
		font-weight: 600;
		color: var(--danger);
	}

	.finish-btn {
		padding: 0 22px;
		background: var(--accent);
		color: var(--accent-text);
	}
</style>
