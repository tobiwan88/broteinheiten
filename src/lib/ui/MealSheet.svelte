<script lang="ts">
	import Trash2 from 'lucide-svelte/icons/trash-2';
	import X from 'lucide-svelte/icons/x';
	import { calculateUnits, formatDecimalDe } from '#lib/core/be/calculator.ts';
	import { getFoodEmoji } from '#lib/core/catalog/meta.ts';
	import { mealStore } from '#lib/state/meal.svelte.ts';
	import { settingsStore } from '#lib/state/settings.svelte.ts';

	interface Props {
		open: boolean;
		onClose: () => void;
	}

	let { open, onClose }: Props = $props();

	let unitMode = $derived(settingsStore.unitMode);
	let totalPrimary = $derived(unitMode === 'BE' ? mealStore.totalBe : mealStore.totalKe);

	$effect(() => {
		if (!open) return;
		function onKeyDown(event: KeyboardEvent) {
			if (event.key === 'Escape') {
				onClose();
			}
		}
		window.addEventListener('keydown', onKeyDown);
		return () => window.removeEventListener('keydown', onKeyDown);
	});

	function formatTime(iso: string): string {
		const date = new Date(iso);
		if (Number.isNaN(date.getTime())) return '';
		return date.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
	}
</script>

{#if open}
	<div
		class="sheet-backdrop"
		role="presentation"
		onclick={(e) => {
			if (e.target === e.currentTarget) onClose();
		}}
	>
		<div class="sheet" role="dialog" aria-modal="true" aria-label="Mahlzeit">
			<div class="sheet-handle" aria-hidden="true"></div>
			<header class="sheet-header">
				<h2 class="sheet-title">Mahlzeit ({mealStore.count})</h2>
				<button type="button" class="sheet-close" aria-label="Mahlzeit schließen" onclick={onClose}>
					<X size={18} />
				</button>
			</header>

			<div class="sheet-body meal-body">
				{#if mealStore.count === 0}
					<p class="empty-state">Noch nichts hinzugefügt.</p>
				{:else}
					<section class="total-card">
						<div class="total-primary tabular">
							<span class="total-number">{formatDecimalDe(totalPrimary)}</span>
							<span class="total-unit">{unitMode}</span>
						</div>
						<div class="total-meta tabular">
							<span>{formatDecimalDe(mealStore.totalCarbs)} g KH</span>
							<span aria-hidden="true">·</span>
							<span>{formatDecimalDe(mealStore.totalBe)} BE</span>
							<span aria-hidden="true">·</span>
							<span>{formatDecimalDe(mealStore.totalKe)} KE</span>
						</div>
					</section>

					<ul class="entry-list">
						{#each mealStore.entries as entry (entry.id)}
							<li class="entry-row">
								<span class="entry-emoji" aria-hidden="true">
									{entry.foodId ? getFoodEmoji(entry.foodId) : '🏷️'}
								</span>
								<div class="entry-info">
									<div class="entry-name">
										{entry.name}{#if entry.variantLabel}<span class="entry-variant"> · {entry.variantLabel}</span>{/if}
									</div>
									<div class="entry-sub tabular">
										{Math.round(entry.grams)} g · {formatDecimalDe(entry.carbsGrams)} g KH{#if formatTime(entry.timestamp)} · {formatTime(entry.timestamp)}{/if}
									</div>
								</div>
								<div class="entry-right">
									<span class="entry-value tabular">{formatDecimalDe(calculateUnits(entry.carbsGrams, unitMode))} {unitMode}</span>
									<button
										type="button"
										class="icon-delete"
										aria-label={`${entry.name} entfernen`}
										onclick={() => mealStore.remove(entry.id)}
									>
										<Trash2 size={15} />
									</button>
								</div>
							</li>
						{/each}
					</ul>

					<div class="sheet-footer-actions">
						<button type="button" class="btn btn-danger-ghost" onclick={() => mealStore.clear()}>
							<Trash2 size={15} />
							<span>Leeren</span>
						</button>
						<button type="button" class="btn btn-secondary" onclick={onClose}>Fertig</button>
					</div>
				{/if}
			</div>
		</div>
	</div>
{/if}

<style>
	.meal-body {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	.empty-state {
		padding: 32px 0;
		text-align: center;
		color: var(--muted);
		font-size: 0.94rem;
	}

	.total-card {
		padding: 16px 18px;
		border-radius: var(--radius-md);
		background: var(--accent-soft);
		border: 1px solid var(--accent-border);
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.total-primary {
		display: flex;
		align-items: baseline;
		gap: 6px;
		color: var(--accent);
	}

	.total-number {
		font-size: 2.2rem;
		font-weight: 700;
		letter-spacing: -0.03em;
		line-height: 1.05;
	}

	.total-unit {
		font-size: 1.05rem;
		font-weight: 700;
	}

	.total-meta {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		font-size: 0.85rem;
		color: var(--ink);
		opacity: 0.78;
	}

	.entry-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		border-top: 1px solid var(--border);
	}

	.entry-row {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 12px 0;
		border-bottom: 1px solid var(--border);
	}

	.entry-emoji {
		font-size: 1.35rem;
		line-height: 1;
		width: 28px;
		text-align: center;
		flex-shrink: 0;
	}

	.entry-info {
		flex: 1;
		min-width: 0;
	}

	.entry-name {
		font-size: 0.94rem;
		font-weight: 600;
		color: var(--ink);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.entry-variant {
		font-weight: 400;
		color: var(--muted);
	}

	.entry-sub {
		font-size: 0.8rem;
		color: var(--muted);
		margin-top: 2px;
	}

	.entry-right {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-shrink: 0;
	}

	.entry-value {
		font-size: 0.95rem;
		font-weight: 700;
		color: var(--ink);
	}

	.icon-delete {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 34px;
		height: 34px;
		border-radius: var(--radius-sm);
		color: var(--muted);
	}

	.icon-delete:hover {
		background: var(--danger-soft);
		color: var(--danger);
	}

	.sheet-footer-actions {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding-top: 4px;
	}
</style>
