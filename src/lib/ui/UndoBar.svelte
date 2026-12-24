<script lang="ts">
	import { t } from '#lib/state/i18n.ts';
	import type { UndoAction } from '#lib/state/meal.svelte.ts';

	let { action, onUndo }: { action: UndoAction; onUndo: () => void } = $props();

	const MESSAGES: Record<UndoAction, string> = {
		remove: 'Eintrag entfernt',
		clear: 'Mahlzeit geleert. Sie bleibt im Verlauf.',
		finish: 'Mahlzeit abgeschlossen',
		removeFinished: 'Aus dem Verlauf gelöscht',
	};
</script>

<!-- No timeout: people who read or move slowly must be able to reach the button. -->
<div role="status" data-testid="undo-bar">
	<span>{t(MESSAGES[action])}</span>
	<button type="button" onclick={onUndo}>{t('Rückgängig')}</button>
</div>

<style>
	div {
		position: sticky;
		top: 0;
		z-index: 1;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0 12px;
		padding: 2px 6px 2px 14px;
		border-radius: 14px;
		background: var(--sheet-text);
		color: #ffffff;
		font-size: 0.88rem;
	}

	span {
		flex: 1 1 6rem;
	}

	button {
		min-height: 44px;
		padding: 0 10px;
		font-weight: 700;
	}

	button:focus-visible {
		outline-color: #ffffff;
		outline-offset: -4px;
	}
</style>
