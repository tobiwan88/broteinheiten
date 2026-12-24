<script lang="ts">
	interface Props {
		label: string;
		description?: string;
		checked: boolean;
		onChange: (checked: boolean) => void;
	}

	let { label, description, checked, onChange }: Props = $props();
</script>

<label class="toggle-row">
	<span class="toggle-copy">
		<span class="toggle-label">{label}</span>
		{#if description}<span class="toggle-desc">{description}</span>{/if}
	</span>
	<input type="checkbox" {checked} onchange={(event) => onChange(event.currentTarget.checked)} />
</label>

<style>
	.toggle-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		min-height: 44px;
		padding: 8px 0;
		border-bottom: 1px solid var(--sheet-hairline);
		cursor: pointer;
	}

	.toggle-copy {
		display: flex;
		flex-direction: column;
		gap: 1px;
		min-width: 0;
	}

	.toggle-label {
		font-size: 0.9rem;
		font-weight: 600;
	}

	.toggle-desc {
		font-size: 0.78rem;
		color: var(--sheet-text-muted);
	}

	input {
		width: 22px;
		height: 22px;
		margin: 0;
		accent-color: var(--accent);
		flex-shrink: 0;
	}
</style>
