import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '../fixtures/offline');

fs.mkdirSync(OUT_DIR, { recursive: true });

const LABEL_DE_DRINK_ML_HTML = `<!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8" />
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 36px;
      background: #f1f5f9;
      font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif;
      color: #111827;
      display: inline-block;
    }
    .label {
      width: 660px;
      background: #ffffff;
      border: 4px solid #111827;
      padding: 26px 32px;
    }
    h1 {
      margin: 0 0 4px;
      font-size: 30px;
      font-weight: 800;
      letter-spacing: -0.01em;
    }
    .subtitle {
      font-size: 19px;
      color: #374151;
      margin: 0 0 16px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 23px;
    }
    th, td {
      padding: 11px 6px;
      border-bottom: 2px solid #d1d5db;
      text-align: left;
    }
    th {
      border-top: 4px solid #111827;
      border-bottom: 4px solid #111827;
      font-size: 21px;
      font-weight: 700;
    }
    td.num, th.num {
      text-align: right;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    tr.strong td {
      font-weight: 800;
      color: #000000;
      border-bottom: 3px solid #111827;
    }
    tr.indent td:first-child {
      padding-left: 28px;
      font-weight: 500;
    }
    .ingredients {
      margin-top: 18px;
      padding-top: 14px;
      border-top: 3px solid #111827;
      font-size: 17px;
      line-height: 1.45;
      color: #1f2937;
    }
    .ingredients strong {
      color: #111827;
    }
  </style>
</head>
<body>
  <div class="label" id="card">
    <h1>Nährwerte pro 100 ml</h1>
    <p class="subtitle">Erfrischungsgetränk – durchschnittliche Angaben</p>
    <table>
      <thead>
        <tr>
          <th>Nährwerte</th>
          <th class="num">pro 100 ml</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>Energie</td>
          <td class="num">180 kJ / 42 kcal</td>
        </tr>
        <tr>
          <td>Fett</td>
          <td class="num">0 g</td>
        </tr>
        <tr class="indent">
          <td>davon gesättigte Fettsäuren</td>
          <td class="num">0 g</td>
        </tr>
        <tr class="strong">
          <td>Kohlenhydrate</td>
          <td class="num">10,6 g</td>
        </tr>
        <tr class="indent">
          <td>davon Zucker</td>
          <td class="num">10,6 g</td>
        </tr>
        <tr>
          <td>Eiweiß</td>
          <td class="num">0 g</td>
        </tr>
        <tr>
          <td>Salz</td>
          <td class="num">0 g</td>
        </tr>
      </tbody>
    </table>
    <p class="ingredients">
      <strong>Zutaten:</strong> Wasser, Zucker, Kohlensäure, Farbstoff E 150d,
      Säuerungsmittel Phosphorsäure, natürliches Aroma, Aroma Koffein.
    </p>
  </div>
</body>
</html>`;

/** A second column states the serving size. Below 1280 px wide, so browsers do not resample it. */
const LABEL_DE_SERVING_HTML = LABEL_DE_DRINK_ML_HTML.replace('width: 660px', 'width: 620px').replace(
  /<h1>[\s\S]*<\/p>\s*<\/div>/,
  `<h1>Nährwertinformationen</h1>
    <table>
      ${[
        ['Nährwerte', 'pro 100 g', 'pro Portion (30 g)'],
        ['Fett', '14,2 g', '4,3 g'],
        ['Kohlenhydrate', '52,4 g', '15,7 g'],
        ['davon Zucker', '24,2 g', '7,3 g'],
        ['Eiweiß', '10,4 g', '3,1 g'],
        ['Salz', '0,45 g', '0,14 g'],
      ]
        .map(([name, ...cells]) => `<tr${name === 'Kohlenhydrate' ? ' class="strong"' : ''}><td>${name}</td>${cells.map((cell) => `<td class="num" style="word-spacing: 0.2em">${cell}</td>`).join('')}</tr>`)
        .join('\n      ')}
    </table>
  </div>`
);

const LABEL_DE_TILTED_HTML = `<!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8" />
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 64px;
      background:
        radial-gradient(circle at 20% 15%, rgba(255,255,255,0.22), transparent 48%),
        linear-gradient(135deg, #d7d2c8 0%, #c8c2b7 100%);
      font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif;
      color: #36393f;
      display: inline-block;
    }
    .stage {
      padding: 46px 40px;
      display: inline-block;
    }
    .label {
      width: 720px;
      transform: rotate(-5deg);
      background:
        linear-gradient(160deg, #eeece6 0%, #e5e2da 55%, #dedad1 100%);
      border: 3px solid #595e66;
      padding: 26px 30px;
      box-shadow: 0 10px 26px rgba(32, 34, 38, 0.16);
      filter: contrast(0.92);
    }
    h1 {
      margin: 0 0 6px;
      font-size: 27px;
      font-weight: 700;
      color: #2f3338;
    }
    .subtitle {
      font-size: 17px;
      color: #50555d;
      margin: 0 0 14px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 21px;
    }
    th, td {
      padding: 10px 6px;
      border-bottom: 1.5px solid #abaeb3;
      text-align: left;
    }
    th {
      border-top: 3px solid #595e66;
      border-bottom: 3px solid #595e66;
      font-size: 18px;
      font-weight: 700;
      color: #2f3338;
    }
    td.num, th.num {
      text-align: right;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      padding-left: 14px;
    }
    tr.strong td {
      font-weight: 700;
      color: #25282c;
      border-bottom: 2.5px solid #595e66;
    }
    tr.indent td:first-child {
      padding-left: 24px;
      font-weight: 400;
    }
    .ingredients {
      margin-top: 14px;
      padding-top: 12px;
      border-top: 2px solid #595e66;
      font-size: 16px;
      line-height: 1.45;
      color: #464a51;
    }
  </style>
</head>
<body>
  <div class="stage" id="card">
    <div class="label">
      <h1>Nährwertinformationen</h1>
      <p class="subtitle">Knusper-Hafergebäck – Angaben pro 100 g und pro Portion 30 g</p>
      <table>
        <thead>
          <tr>
            <th>Nährwerte</th>
            <th class="num">pro 100 g</th>
            <th class="num">pro Portion 30 g</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Energie</td>
            <td class="num">1840 kJ / 438 kcal</td>
            <td class="num">552 kJ / 131 kcal</td>
          </tr>
          <tr>
            <td>Fett</td>
            <td class="num">16,2 g</td>
            <td class="num">4,9 g</td>
          </tr>
          <tr class="strong">
            <td>Kohlenhydrate</td>
            <td class="num">64,2 g</td>
            <td class="num">19,3 g</td>
          </tr>
          <tr class="indent">
            <td>davon Zucker</td>
            <td class="num">12,8 g</td>
            <td class="num">3,8 g</td>
          </tr>
          <tr>
            <td>Ballaststoffe</td>
            <td class="num">7,4 g</td>
            <td class="num">2,2 g</td>
          </tr>
          <tr>
            <td>Eiweiß</td>
            <td class="num">8,1 g</td>
            <td class="num">2,4 g</td>
          </tr>
          <tr>
            <td>Salz</td>
            <td class="num">0,62 g</td>
            <td class="num">0,19 g</td>
          </tr>
        </tbody>
      </table>
      <p class="ingredients">
        <strong>Zutaten:</strong> Hafervollkornflocken (54 %), Weizenmehl, Zucker,
        Sonnenblumenöl, Gerstenmalzextrakt, Backtriebmittel: Natriumcarbonate, Speisesalz.
      </p>
    </div>
  </div>
</body>
</html>`;

const LABEL_DE_INGREDIENTS_ONLY_HTML = `<!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8" />
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 36px;
      background: #f8fafc;
      font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif;
      color: #111827;
      display: inline-block;
    }
    .label {
      width: 660px;
      background: #ffffff;
      border: 4px solid #111827;
      padding: 32px 34px;
    }
    h1 {
      margin: 0 0 10px;
      font-size: 30px;
      font-weight: 800;
      border-bottom: 3px solid #111827;
      padding-bottom: 10px;
    }
    p {
      font-size: 24px;
      line-height: 1.5;
      margin: 0 0 18px;
    }
    .note {
      font-size: 20px;
      color: #374151;
      border-top: 2px solid #d1d5db;
      padding-top: 14px;
      margin-bottom: 0;
    }
  </style>
</head>
<body>
  <div class="label" id="card">
    <h1>Zutatenliste</h1>
    <p>
      <strong>Zutaten:</strong> Weizenmehl, Wasser, Rapsöl, Hefe, Speisesalz,
      Gerstenmalzextrakt, Säuerungsmittel: Ascorbinsäure, Dextrose.
    </p>
    <p class="note">
      Kann Spuren von Sesam, Soja und Milch enthalten.<br />
      Trocken lagern und vor Wärme schützen. Mindestens haltbar bis: siehe Verschlussclip.
    </p>
  </div>
</body>
</html>`;

const LABEL_RU_SEFIR_HTML = `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 36px;
      background: #f8fafc;
      font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif;
      color: #111827;
      display: inline-block;
    }
    .label {
      width: 680px;
      background: #ffffff;
      border: 4px solid #111827;
      padding: 28px 32px;
    }
    h1 {
      margin: 0 0 6px;
      font-size: 30px;
      font-weight: 800;
    }
    .subtitle {
      font-size: 20px;
      color: #374151;
      margin: 0 0 18px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 23px;
    }
    th, td {
      padding: 12px 6px;
      border-bottom: 2px solid #d1d5db;
      text-align: left;
    }
    th {
      border-top: 4px solid #111827;
      border-bottom: 4px solid #111827;
      font-size: 21px;
      font-weight: 700;
    }
    td.num, th.num {
      text-align: right;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    tr.strong td {
      font-weight: 800;
      color: #000000;
      border-bottom: 3px solid #111827;
    }
    tr.indent td:first-child {
      padding-left: 28px;
      font-weight: 500;
    }
    tr:last-child td {
      border-bottom: none;
    }
  </style>
</head>
<body>
  <div class="label" id="card">
    <h1>Пищевая ценность на 100 г</h1>
    <p class="subtitle">Зефир ванильный – средние значения</p>
    <table>
      <thead>
        <tr>
          <th>Показатель</th>
          <th class="num">на 100 г</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>Энергетическая ценность</td>
          <td class="num">1344 кДж / 321 ккал</td>
        </tr>
        <tr>
          <td>Белки</td>
          <td class="num">0,8 г</td>
        </tr>
        <tr>
          <td>Жиры</td>
          <td class="num">0 г</td>
        </tr>
        <tr class="strong">
          <td>Углеводы</td>
          <td class="num">79,0 г</td>
        </tr>
        <tr class="indent">
          <td>в т.ч. сахара</td>
          <td class="num">68,0 г</td>
        </tr>
        <tr>
          <td>Пищевые волокна</td>
          <td class="num">1,5 г</td>
        </tr>
        <tr>
          <td>Соль</td>
          <td class="num">0,04 г</td>
        </tr>
      </tbody>
    </table>
  </div>
</body>
</html>`;

const NONFOOD_DESK_MUG_HTML = `<!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8" />
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      background: #4b5563;
      display: inline-block;
    }
    #card {
      width: 640px;
      height: 480px;
      position: relative;
      overflow: hidden;
      background:
        repeating-linear-gradient(
          90deg,
          #7c6248 0px,
          #7c6248 62px,
          #755c43 62px,
          #755c43 124px
        );
    }
  </style>
</head>
<body>
  <div id="card">
    <svg width="640" height="480" viewBox="0 0 640 480" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <radialGradient id="mugInner" cx="50%" cy="48%" r="55%">
          <stop offset="0%" stop-color="#c9cdd3" />
          <stop offset="70%" stop-color="#e5e7eb" />
          <stop offset="100%" stop-color="#9ca3af" />
        </radialGradient>
        <linearGradient id="deskLight" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#ffffff" stop-opacity="0.14" />
          <stop offset="100%" stop-color="#000000" stop-opacity="0.22" />
        </linearGradient>
        <filter id="shadow" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="6" dy="10" stdDeviation="8" flood-color="#1f1812" flood-opacity="0.45" />
        </filter>
      </defs>

      <!-- Subtle wooden desk lighting -->
      <rect width="640" height="480" fill="url(#deskLight)" />

      <!-- Desk mat -->
      <rect x="28" y="34" width="584" height="412" rx="18" fill="#2f353d" filter="url(#shadow)" />

      <!-- Blank grid notebook -->
      <g transform="translate(76 82) rotate(-6)" filter="url(#shadow)">
        <rect x="0" y="0" width="210" height="292" rx="8" fill="#20252c" />
        <rect x="10" y="10" width="190" height="272" rx="4" fill="#f3f1ec" />
        <g stroke="#d1d5db" stroke-width="1">
          <line x1="10" y1="42" x2="200" y2="42" />
          <line x1="10" y1="68" x2="200" y2="68" />
          <line x1="10" y1="94" x2="200" y2="94" />
          <line x1="10" y1="120" x2="200" y2="120" />
          <line x1="10" y1="146" x2="200" y2="146" />
          <line x1="10" y1="172" x2="200" y2="172" />
          <line x1="10" y1="198" x2="200" y2="198" />
          <line x1="10" y1="224" x2="200" y2="224" />
          <line x1="10" y1="250" x2="200" y2="250" />
        </g>
        <!-- Spiral binding -->
        <g fill="#4b5563">
          <rect x="-6" y="28" width="22" height="6" rx="3" />
          <rect x="-6" y="54" width="22" height="6" rx="3" />
          <rect x="-6" y="80" width="22" height="6" rx="3" />
          <rect x="-6" y="106" width="22" height="6" rx="3" />
          <rect x="-6" y="132" width="22" height="6" rx="3" />
          <rect x="-6" y="158" width="22" height="6" rx="3" />
          <rect x="-6" y="184" width="22" height="6" rx="3" />
          <rect x="-6" y="210" width="22" height="6" rx="3" />
          <rect x="-6" y="236" width="22" height="6" rx="3" />
        </g>
      </g>

      <!-- Metal pen -->
      <g transform="translate(328 242) rotate(22)" filter="url(#shadow)">
        <rect x="0" y="0" width="14" height="168" rx="7" fill="#374151" />
        <rect x="2" y="18" width="10" height="44" rx="2" fill="#9ca3af" />
        <polygon points="0,162 14,162 7,184" fill="#d1d5db" />
        <polygon points="5,178 9,178 7,184" fill="#111827" />
      </g>

      <!-- Cork coaster -->
      <circle cx="468" cy="182" r="78" fill="#a88057" stroke="#85623f" stroke-width="3" filter="url(#shadow)" />

      <!-- Empty ceramic mug (overhead) -->
      <g transform="translate(468 182)" filter="url(#shadow)">
        <!-- Handle -->
        <path d="M56,-14 L92,-14 C104,-14 104,14 92,14 L56,14" fill="none" stroke="#f3f4f6" stroke-width="18" stroke-linecap="round" />
        <!-- Outer rim -->
        <circle cx="0" cy="0" r="64" fill="#f3f4f6" />
        <!-- Empty ceramic interior -->
        <circle cx="0" cy="0" r="53" fill="url(#mugInner)" />
        <!-- Inner base shadow -->
        <circle cx="0" cy="0" r="32" fill="#d1d5db" opacity="0.55" />
      </g>

      <!-- Compact keyboard edge at bottom right -->
      <g transform="translate(322 332)" filter="url(#shadow)">
        <rect x="0" y="0" width="256" height="84" rx="10" fill="#d1d5db" />
        <g fill="#f9fafb">
          <rect x="12" y="12" width="22" height="18" rx="3" />
          <rect x="38" y="12" width="22" height="18" rx="3" />
          <rect x="64" y="12" width="22" height="18" rx="3" />
          <rect x="90" y="12" width="22" height="18" rx="3" />
          <rect x="116" y="12" width="22" height="18" rx="3" />
          <rect x="142" y="12" width="22" height="18" rx="3" />
          <rect x="168" y="12" width="22" height="18" rx="3" />
          <rect x="194" y="12" width="22" height="18" rx="3" />
          <rect x="220" y="12" width="24" height="18" rx="3" />

          <rect x="12" y="34" width="28" height="18" rx="3" />
          <rect x="44" y="34" width="22" height="18" rx="3" />
          <rect x="70" y="34" width="22" height="18" rx="3" />
          <rect x="96" y="34" width="22" height="18" rx="3" />
          <rect x="122" y="34" width="22" height="18" rx="3" />
          <rect x="148" y="34" width="22" height="18" rx="3" />
          <rect x="174" y="34" width="22" height="18" rx="3" />
          <rect x="200" y="34" width="44" height="18" rx="3" />

          <rect x="12" y="56" width="38" height="18" rx="3" />
          <rect x="54" y="56" width="128" height="18" rx="3" />
          <rect x="186" y="56" width="26" height="18" rx="3" />
          <rect x="216" y="56" width="28" height="18" rx="3" />
        </g>
      </g>
    </svg>
  </div>
</body>
</html>`;

const FIXTURES = [
  { file: 'label-de-drink-ml.png', html: LABEL_DE_DRINK_ML_HTML },
  { file: 'label-de-serving.png', html: LABEL_DE_SERVING_HTML },
  { file: 'label-de-tilted.png', html: LABEL_DE_TILTED_HTML },
  { file: 'label-de-ingredients-only.png', html: LABEL_DE_INGREDIENTS_ONLY_HTML },
  { file: 'label-ru-sefir.png', html: LABEL_RU_SEFIR_HTML },
  { file: 'nonfood-desk-mug.png', html: NONFOOD_DESK_MUG_HTML },
];

async function main() {
  const launchOptions = process.env.CI ? {} : { channel: 'chrome' };
  const browser = await chromium.launch({ headless: true, ...launchOptions });
  try {
    const context = await browser.newContext({
      viewport: { width: 1100, height: 900 },
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();

    for (const fixture of FIXTURES) {
      await page.setContent(fixture.html, { waitUntil: 'load' });
      const outPath = path.join(OUT_DIR, fixture.file);
      await page.locator('#card').screenshot({ path: outPath });
      console.log('Generated', fixture.file);
    }

    console.log(`Generated ${FIXTURES.length} offline fixtures in`, OUT_DIR);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
