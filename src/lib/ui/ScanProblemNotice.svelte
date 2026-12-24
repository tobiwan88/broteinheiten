<script lang="ts">
	import Camera from 'lucide-svelte/icons/camera';
	import PencilLine from 'lucide-svelte/icons/pencil-line';
	import RotateCcw from 'lucide-svelte/icons/rotate-ccw';
	import Search from 'lucide-svelte/icons/search';
	import type { ScanProblem } from '#lib/core/ml/scanProblem.ts';
	import { t } from '#lib/state/i18n.ts';
	import ActionButton from './ActionButton.svelte';

	interface Props {
		problem: ScanProblem;
		onRetry: () => void;
		photoLabel: string;
		onPhoto: () => void;
		onSearch: () => void;
		/** Offered when the carbs can be typed in for this product */
		onEnterManually?: () => void;
	}

	let { problem, onRetry, photoLabel, onPhoto, onSearch, onEnterManually }: Props = $props();

	const TEXTS: Record<ScanProblem, string> = {
		offline: 'Prüfe deine Internetverbindung und versuche es noch einmal. Die Suche und eigene Eingaben gehen auch ohne.',
		image: 'Dieses Bild kann nicht geöffnet werden. Nimm ein neues Foto auf oder wähle ein anderes.',
		failed: 'Das hat nicht geklappt. Versuche es noch einmal oder nutze die Suche.',
		'product-unknown': 'Dieser Barcode ist nicht in der Produktdatenbank. Die Nährwerttabelle auf der Packung hilft weiter.',
		'product-incomplete': 'Zu diesem Produkt fehlen die Kohlenhydrate. Die Nährwerttabelle auf der Packung hilft weiter.',
		'product-implausible': 'Die Kohlenhydrate in Open Food Facts passen nicht zu den übrigen Angaben und werden deshalb nicht verwendet. Bitte die Nährwerttabelle auf der Packung nutzen.',
		'product-unavailable': 'Die Produktdatenbank antwortet gerade nicht. Versuche es später oder fotografiere das Etikett.',
	};

	let canRetry = $derived(
		problem === 'offline' || problem === 'failed' || problem === 'product-unavailable'
	);
</script>

<div class="problem" role="alert">
	<p>{t(TEXTS[problem])}</p>
</div>
<div class="actions">
	{#if canRetry}
		<ActionButton variant="primary" onclick={onRetry}>
			<RotateCcw size={16} aria-hidden="true" />
			<span>{t('Erneut versuchen')}</span>
		</ActionButton>
	{/if}
	<ActionButton variant={canRetry ? 'wide' : 'primary'} onclick={onPhoto}>
		<Camera size={16} aria-hidden="true" />
		<span>{photoLabel}</span>
	</ActionButton>
	<ActionButton variant="wide" onclick={onSearch}>
		<Search size={16} aria-hidden="true" />
		<span>{t('Suche öffnen')}</span>
	</ActionButton>
	{#if onEnterManually}
		<ActionButton variant="wide" onclick={onEnterManually}>
			<PencilLine size={16} aria-hidden="true" />
			<span>{t('Selbst eingeben')}</span>
		</ActionButton>
	{/if}
</div>

<style>
	.problem {
		font-size: 0.92rem;
		line-height: 1.45;
		color: var(--sheet-text-muted);
	}

	.actions {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
</style>
