import { settingsStore } from './settings.svelte.ts';
import { messages } from './messages.ts';

export function t(source: string): string {
	const language = settingsStore.language;
	if (language === 'de' || !Object.hasOwn(messages, source)) return source;
	return messages[source]?.[language === 'en' ? 0 : 1] ?? source;
}

export function progressText(message: string) {
	const warning = /^Unplausibler (?:Kohlenhydratwert|Zuckerwert) \(([\d.]+) g\) wurde ignoriert\.$/.exec(message);
	if (warning?.[1]) {
		return t(message.replace(warning[1], '{value}')).replace('{value}', warning[1]);
	}
	for (const prefix of ['Lade Vision-Modell (FP32):', 'Lese Text…']) {
		if (message.startsWith(prefix)) return t(prefix) + message.slice(prefix.length);
	}
	return t(message);
}

export function decimal(value: number, digits = 1) {
	return value.toLocaleString(settingsStore.language, {
		minimumFractionDigits: digits,
		maximumFractionDigits: digits,
	});
}

export function itemCount(count: number) {
	const language = settingsStore.language;
	const form = new Intl.PluralRules(language).select(count);
	if (language === 'ru') return count + ' ' + (form === 'one' ? 'позиция' : form === 'few' ? 'позиции' : 'позиций');
	if (language === 'en') return count + (form === 'one' ? ' item' : ' items');
	return count + (form === 'one' ? ' Teil' : ' Teile');
}
