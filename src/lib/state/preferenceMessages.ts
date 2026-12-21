// German source text maps to English and Russian, in that order.
export const preferenceMessages: Record<string, readonly [string, string]> = {
	'Automatisch': ['Automatic', 'Автоматически'],
	'Gerätesprache': ['Device language', 'Язык устройства'],
	'Auf automatisch zurücksetzen': ['Use device language', 'Автоматически по устройству'],
	'Offline-Nutzung': ['Offline use', 'Офлайн-режим'],
	'Teilweise geladen': ['Partially downloaded', 'Частично загружено'],
	'Erneut versuchen': ['Try again', 'Повторить'],
	'Katalog & Daten': ['Catalog & data', 'Каталог и данные'],
	'Basis-WASM': ['Core WASM', 'Основной WASM'],
	'OCR-Dateien': ['OCR assets', 'Файлы OCR'],
	'WASM-Laufzeit laden …': ['Loading WASM runtime…', 'Загрузка среды WASM…'],
	'OCR-Dateien laden …': ['Loading OCR assets…', 'Загрузка файлов OCR…'],
	'Offline-Dateien konnten nicht geprüft werden.': [
		'Couldn’t check offline files.',
		'Не удалось проверить офлайн-файлы.',
	],
	'Cache API nicht verfügbar.': ['Cache API is unavailable.', 'Cache API недоступен.'],
	'Bereit': ['Ready', 'Готово'],
	'Fehlt': ['Missing', 'Нет'],
	'Lebensmittel und Etiketten ohne Internet erkennen. Einmaliger Download von etwa 70 MB.': [
		'Recognize food and labels without internet access. One-time download of about 70 MB.',
		'Распознавайте еду и этикетки без интернета. Разовая загрузка около 70 МБ.',
	],
	'Ungültige Server-Antwort': ['Invalid server response', 'Неверный ответ сервера'],
	'Download fehlgeschlagen': ['Download failed', 'Ошибка загрузки'],
	'Download-Zeitüberschreitung': ['Download timed out', 'Время загрузки истекло'],
	'Offline-Speicher konnte nicht bestätigt werden.': [
		'Offline storage could not be verified.',
		'Не удалось подтвердить сохранение офлайн-файлов.',
	],
};
