<script lang="ts">
	import Camera from 'lucide-svelte/icons/camera';
	import { isPortion, type CarbBasis, type EntryDoubt } from '#lib/core/ml/labelEntry.ts';
	import { t } from '#lib/state/i18n.ts';
	import { sessionStore } from '#lib/state/session.svelte.ts';
	import type { PhotoRegion } from '#lib/types/index.ts';
	import ActionButton from './ActionButton.svelte';
	import PhotoPicker from './PhotoPicker.svelte';
	import RadioOptions from './RadioOptions.svelte';
	import TextField from './TextField.svelte';

	let { photo }: { photo: { url: string; table?: PhotoRegion } } = $props();

	const BASES: Record<CarbBasis, string> = {
		'100g': 'pro 100 g',
		'100ml': 'pro 100 ml',
		'portion-g': 'pro Portion (g)',
		'portion-ml': 'pro Portion (ml)',
	};
	const DOUBTS: Record<EntryDoubt, string> = {
		impossible: 'Mehr Kohlenhydrate als Lebensmittel: Bitte Zahl und Bezug prüfen.',
		sugar: 'Weniger als der Zucker auf dem Etikett. Ist es die richtige Zeile?',
		energy: 'Passt nicht zur Kalorienangabe. Ist es die richtige Zeile?',
	};

	let tapped = $derived(sessionStore.tapped);
	let doubt = $derived(sessionStore.doubt);
	let impossible = $derived(doubt === 'impossible');
	let status = $derived.by(() => {
		if (sessionStore.readingNumber) return 'Zahl wird gelesen…';
		if (!tapped) return 'Tippe im Foto auf die Zahl bei „Kohlenhydrate“.';
		return tapped.value === undefined
			? 'Zahl nicht sicher lesbar. Bitte eintippen.'
			: 'Stimmt die Zahl mit dem Ausschnitt überein?';
	});
</script>

<p class="status" role="status">{t(status)}</p>
<PhotoPicker
	url={photo.url}
	region={photo.table}
	onPick={(spot) => void sessionStore.readNumber(spot)}
/>

<div class="value">
	{#if tapped?.cropUrl}
		<img src={tapped.cropUrl} alt={t('Angetippte Stelle')} />
	{/if}
	<div class="field">
		<TextField
			id="suggestions-kh-input"
			label="{t('Kohlenhydrate laut Etikett')} ({t('g')})"
			inputmode="decimal"
			placeholder={t('z. B. 52')}
			invalid={impossible}
			aria-describedby={doubt ? 'label-doubt' : undefined}
			bind:value={sessionStore.khText}
		/>
	</div>
</div>

<p class="question">{t('Worauf bezieht sich die Zahl?')}</p>
<div class="bases">
	<RadioOptions
		label={t('Worauf bezieht sich die Zahl?')}
		layout="segments"
		options={Object.entries(BASES).map(([id, label]) => ({ id, label: t(label) }))}
		selectedId={sessionStore.basis}
		onSelect={(id) => (sessionStore.basis = id as CarbBasis)}
	/>
</div>
{#if isPortion(sessionStore.basis)}
	<TextField
		label={t(sessionStore.basis === 'portion-ml' ? 'Größe der Portion in ml' : 'Größe der Portion in g')}
		inputmode="decimal"
		placeholder={t('z. B. 30')}
		bind:value={sessionStore.portionText}
	/>
{/if}

{#if doubt}
	<p id="label-doubt" class={['doubt', impossible && 'impossible']} role="alert">
		{t(DOUBTS[doubt])}
	</p>
{/if}

<ActionButton
	variant="primary"
	disabled={sessionStore.khPer100g === null}
	onclick={() => sessionStore.confirmNutrition()}
>
	{t('Portion & BE wählen')}
</ActionButton>
<ActionButton variant="wide" onclick={() => sessionStore.photographLabel()}>
	<Camera size={16} aria-hidden="true" />
	<span>{t('Neues Foto aufnehmen')}</span>
</ActionButton>

<style>
	.status {
		font-size: 0.92rem;
		line-height: 1.4;
		color: var(--sheet-text-muted);
	}

	.value {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: 10px 12px;
	}

	.value img {
		max-width: 45%;
		height: 60px;
		border-radius: 12px;
		border: 1px solid var(--sheet-hairline);
		object-fit: contain;
		background: #ffffff;
	}

	.field {
		flex: 1 1 8.5rem;
		min-width: 0;
	}

	.field :global(input) {
		min-height: 48px;
		border-color: rgba(27, 35, 38, 0.5);
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}

	.question {
		margin-bottom: -6px;
		font-size: 0.8rem;
		font-weight: 600;
		color: var(--sheet-text-muted);
	}

	.bases :global(.segments) {
		grid-template-columns: repeat(auto-fit, minmax(min(7.5rem, 100%), 1fr));
	}

	.doubt {
		padding: 9px 12px;
		border-radius: 12px;
		background: var(--sheet-surface);
		border: 1px solid var(--sheet-hairline);
		font-size: 0.84rem;
		font-weight: 600;
		line-height: 1.35;
	}

	.impossible {
		color: var(--danger);
	}
</style>
