<script lang="ts">
	import type { CameraProblem } from '#lib/state/camera.svelte.ts';
	import { t } from '#lib/state/i18n.ts';
	import { install } from '#lib/state/install.svelte.ts';

	interface Props {
		problem: CameraProblem;
		onRetry: () => void;
		onUpload: () => void;
	}

	let { problem, onRetry, onUpload }: Props = $props();

	const TEXTS = {
		denied: {
			title: 'Kein Zugriff auf die Kamera',
			text: 'Die App braucht die Kamera, um Essen, Etiketten und Barcodes zu erkennen. Fotos bleiben auf deinem Gerät.',
		},
		unavailable: {
			title: 'Kamera nicht verfügbar',
			text: 'Vielleicht nutzt gerade eine andere App die Kamera. Du kannst auch ein Foto auswählen.',
		},
	};
</script>

<div class="camera-problem">
	<div role="alert">
		<h2>{t(TEXTS[problem].title)}</h2>
		<p>{t(TEXTS[problem].text)}</p>
		{#if problem === 'denied'}
			<p>
				{install.platform === 'ios'
					? t('iPhone und iPad: Öffne die Einstellungen, suche nach „Safari“ und erlaube dort die Kamera. Tippe danach auf „Erneut versuchen“.')
					: t('Erlaube die Kamera in den Website-Einstellungen deines Browsers. Tippe danach auf „Erneut versuchen“.')}
			</p>
		{/if}
	</div>
	<div class="actions">
		<button type="button" class="retry" onclick={onRetry}>{t('Erneut versuchen')}</button>
		<button type="button" onclick={onUpload}>{t('Foto hochladen')}</button>
	</div>
</div>

<style>
	.camera-problem {
		pointer-events: auto;
		display: flex;
		flex-direction: column;
		gap: 14px;
		max-width: 440px;
		max-height: 100%;
		padding: 4px 0;
		overflow-y: auto;
		color: #ffffff;
		font-size: 0.9rem;
		line-height: 1.45;
		text-align: center;
		overflow-wrap: break-word;
	}

	h2 {
		font-size: 1.05rem;
		font-weight: 600;
	}

	p {
		margin-top: 8px;
		color: rgba(255, 255, 255, 0.86);
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 8px;
	}

	button {
		min-height: 44px;
		padding: 8px 18px;
		border: 1px solid var(--glass-border);
		border-radius: 22px;
		background: rgba(255, 255, 255, 0.1);
		font-weight: 600;
	}

	.retry {
		border-color: transparent;
		background: var(--accent);
	}
</style>
