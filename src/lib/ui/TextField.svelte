<script lang="ts">
	import type { HTMLInputAttributes } from 'svelte/elements';

	interface Props extends Omit<HTMLInputAttributes, 'value'> {
		label: string;
		value: string;
		invalid?: boolean;
		focusOnMount?: boolean;
	}

	let { label, value = $bindable(), invalid = false, focusOnMount = false, ...rest }: Props = $props();
</script>

<label>
	<span>{label}</span>
	<input
		type="text"
		autocomplete="off"
		aria-invalid={invalid}
		{...rest}
		bind:value
		{@attach (input) => {
			if (focusOnMount) input.focus();
		}}
	/>
</label>

<style>
	label {
		display: flex;
		flex-direction: column;
		justify-content: flex-end;
		gap: 4px;
		min-width: 0;
	}

	span {
		font-size: 0.8rem;
		font-weight: 600;
		color: var(--sheet-text-muted);
	}

	input {
		width: 100%;
		min-height: 44px;
		padding: 0 12px;
		border-radius: 12px;
		border: 1px solid var(--sheet-hairline);
		background: #ffffff;
		font-size: max(16px, 1rem);
		color: var(--sheet-text);
	}

	input[aria-invalid='true'] {
		border-color: var(--danger);
	}

	input::placeholder {
		color: var(--sheet-text-muted);
	}
</style>
