# E2E Test Fixtures

Real royalty-free food photographs and synthetic high-contrast nutrition label images used by the Playwright E2E test suite (`e2e/broteinheiten.spec.ts`).

## Food Photos (Wikimedia Commons)

All photos are downscaled ~500 px wide JPEGs fetched via the Wikimedia Commons API.

| File | Dimensions | Source | Author | License |
| --- | --- | --- | --- | --- |
| `apple.jpg` | 500×453 | [File:Red Apple.jpg](https://commons.wikimedia.org/wiki/File:Red_Apple.jpg) | Abhijit Tembhekar | CC BY 2.0 |
| `banana.jpg` | 500×332 | [File:Bananas.jpg](https://commons.wikimedia.org/wiki/File:Bananas.jpg) | Steve Hopson | CC BY-SA 2.5 |
| `pretzel.jpg` | 500×375 | [File:Laugenbrezel (fcm).jpg](https://commons.wikimedia.org/wiki/File:Laugenbrezel_(fcm).jpg) | Frank C. Müller | CC BY-SA 2.5 |
| `chocolate.jpg` | 500×333 | [File:013 Austrian chocolates in Vienna - assorted fancy chocolate pralines.jpg](https://commons.wikimedia.org/wiki/File:013_Austrian_chocolates_in_Vienna_-_assorted_fancy_chocolate_pralines.jpg) | Marek Ślusarczyk (Tupungato) | CC BY 3.0 |

## Synthetic Nutrition Label Fixtures (OCR)

Generated locally via `node e2e/scripts/generate-label-fixtures.mjs` (Playwright HTML/CSS screenshot at 2× DPR) to test real Tesseract.js OCR end-to-end in the browser.

| File | Dimensions | Language | Key Values |
| --- | --- | --- | --- |
| `label-de.png` | 1280×1276 | German (`de`) | `Kohlenhydrate 52,0 g`, `davon Zucker 24,5 g` (pro 100 g) |
| `label-ru.png` | 1320×970 | Russian (`ru`) | `Углеводы 79,0 г` (на 100 г) |

To regenerate the nutrition label PNGs:

```bash
node e2e/scripts/generate-label-fixtures.mjs
```

## Offline Test Fixtures (`e2e/fixtures/offline/`)

Additional real CC/Public-Domain photos and synthetic edge-case fixtures used for strict offline E2E testing.

### Food & Non-Food Photos (Wikimedia Commons)

| File | Dimensions | Source | Author | License |
| --- | --- | --- | --- | --- |
| `offline/kaki.jpg` | 500×375 | [File:A Persimmon Fruit (1).JPG](https://commons.wikimedia.org/wiki/File:A_Persimmon_Fruit_(1).JPG) | Haydnaston at English Wikipedia | Public domain |
| `offline/lemon.jpg` | 500×353 | [File:Lemon.jpg](https://commons.wikimedia.org/wiki/File:Lemon.jpg) | André Karwath aka Aka | CC BY-SA 2.5 |
| `offline/nonfood-mug.jpg` | 500×333 | [File:1982 Mug Masahiro-Mori.jpg](https://commons.wikimedia.org/wiki/File:1982_Mug_Masahiro-Mori.jpg) | 森正洋デザイン研究所 (Mori Masahiro Design Studio, LLC.) | CC BY 3.0 |

*(Note: `File:A_Persimmon_Fruit_(1).JPG` was used instead of `File:Fuyu_persimmon.jpg` because the latter is a botanical illustration rather than a photograph.)*

### Synthetic Offline Labels & Non-Food Fixture

Generated locally via `node e2e/scripts/generate-offline-fixtures.mjs` (Playwright HTML/CSS/SVG screenshot at 2× DPR).

| File | Dimensions | Type / Language | Key Content |
| --- | --- | --- | --- |
| `offline/label-de-drink-ml.png` | 1320×1302 | German (`de`, beverage) | `Nährwerte pro 100 ml`, `Kohlenhydrate 10,6 g`, `davon Zucker 10,6 g`, ingredients list |
| `offline/label-de-serving.png` | 1240×812 | German (`de`, two columns) | `Kohlenhydrate 52,4 g`, `pro Portion (30 g)` 15,7 g — serving is preselected |
| `offline/label-de-tilted.png` | 1600×1352 | German (`de`, ~5° tilted, matte) | `Kohlenhydrate 64,2 g`, `davon Zucker 12,8 g`, `pro Portion 30 g`, ingredients list |
| `offline/label-de-ingredients-only.png` | 1320×724 | German (`de`, no table) | Pure ingredients list (`Weizenmehl, Wasser, Rapsöl, ...`) — verifies no guessed carbs |
| `offline/label-ru-sefir.png` | 1360×1144 | Russian (`ru`) | `Пищевая ценность на 100 г`, `Углеводы 79,0 г`, `в т.ч. сахара 68,0 г`, `Пищевые волокна 1,5 г` |
| `ean13.png` | 1000×800 | EAN-13 barcode | Self-made bar pattern; the product lookup is mocked in `usability.spec.ts` |
| `offline/nonfood-desk-mug.png` | 1280×960 | Non-food scene | Minimalist desk flatlay (blank notebook, pen, empty mug, keyboard) |

To regenerate the offline synthetic fixtures:

```bash
node e2e/scripts/generate-offline-fixtures.mjs
```
