// German source text maps to English and Russian, in that order.
export const preferenceMessages: Record<string, readonly [string, string]> = {
	'Automatisch': ['Automatic', 'Автоматически'],
	'Gerätesprache': ['Device language', 'Язык устройства'],
	'Auf automatisch zurücksetzen': ['Use device language', 'Автоматически по устройству'],
	'Offline-Nutzung': ['Offline use', 'Офлайн-режим'],
	'Erneut versuchen': ['Try again', 'Повторить'],
	'Katalog & Daten': ['Catalog & data', 'Каталог и данные'],
	'Basis-WASM': ['Core WASM', 'Основной WASM'],
	'OCR-Dateien': ['OCR assets', 'Файлы OCR'],
	'Offline-Dateien konnten nicht geprüft werden.': [
		'Couldn’t check offline files.',
		'Не удалось проверить офлайн-файлы.',
	],
	'Bereit': ['Ready', 'Готово'],
	'Fehlt': ['Missing', 'Нет'],
	'Lebensmittel und Etiketten ohne Internet erkennen. Einmaliger Download von etwa 70 MB.': [
		'Recognize food and labels without internet access. One-time download of about 70 MB.',
		'Распознавайте еду и этикетки без интернета. Разовая загрузка около 70 МБ.',
	],
	'Lebensmittel und Etiketten ohne Internet erkennen. Einmaliger Download von etwa 87 MB.': [
		'Recognize food and labels without internet access. One-time download of about 87 MB.',
		'Распознавайте еду и этикетки без интернета. Разовая загрузка около 87 МБ.',
	],
	'PP-OCR-Dateien': ['PP-OCR files', 'Файлы PP-OCR'],
	'Etiketten lesen': ['Label reading', 'Чтение этикеток'],
	'PP-OCR statt Tesseract (experimentell)': [
		'PP-OCR instead of Tesseract (experimental)',
		'PP-OCR вместо Tesseract (экспериментально)',
	],
	'Erkennt die Schrift selbst. Lädt beim ersten Lesen bis zu 17 MB.': [
		'Detects the script by itself. Downloads up to 17 MB when first used.',
		'Сам определяет алфавит. При первом чтении загружает до 17 МБ.',
	],
	'Leser': ['Reader', 'Модель'],
	'Wert': ['Value', 'Значение'],
	'Zuletzt': ['Latest', 'Последнее'],
	'Noch kein Etikett gelesen.': ['No label read yet.', 'Этикетки ещё не считывались.'],
	'Dauer ohne Downloads. „Wert“: Lesungen mit Kohlenhydratwert.': [
		'Time without downloads. “Value”: readings with a carb value.',
		'Время без загрузок. «Значение»: чтения с найденными углеводами.',
	],
	'Download fehlgeschlagen': ['Download failed', 'Ошибка загрузки'],
	'Download-Zeitüberschreitung': ['Download timed out', 'Время загрузки истекло'],
	'Offline-Speicher konnte nicht bestätigt werden.': [
		'Offline storage could not be verified.',
		'Не удалось подтвердить сохранение офлайн-файлов.',
	],
};
