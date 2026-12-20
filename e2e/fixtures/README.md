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
