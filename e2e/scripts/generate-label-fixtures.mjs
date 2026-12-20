import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = path.resolve(__dirname, '../fixtures');

fs.mkdirSync(FIXTURES_DIR, { recursive: true });

const LABEL_DE_HTML = `<!doctype html>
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
      width: 640px;
      background: #ffffff;
      border: 4px solid #111827;
      padding: 28px 32px;
    }
    h1 {
      margin: 0 0 6px;
      font-size: 32px;
      font-weight: 800;
      letter-spacing: -0.01em;
    }
    .subtitle {
      font-size: 20px;
      color: #374151;
      margin: 0 0 18px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 24px;
    }
    th, td {
      padding: 12px 6px;
      border-bottom: 2px solid #d1d5db;
      text-align: left;
    }
    th {
      border-top: 4px solid #111827;
      border-bottom: 4px solid #111827;
      font-size: 22px;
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
    <h1>Nährwertinformationen</h1>
    <p class="subtitle">Durchschnittliche Nährwerte pro 100 g</p>
    <table>
      <thead>
        <tr>
          <th>Nährwerte</th>
          <th class="num">pro 100 g</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>Energie</td>
          <td class="num">1680 kJ / 400 kcal</td>
        </tr>
        <tr>
          <td>Fett</td>
          <td class="num">14,0 g</td>
        </tr>
        <tr class="indent">
          <td>davon gesättigte Fettsäuren</td>
          <td class="num">4,2 g</td>
        </tr>
        <tr class="strong">
          <td>Kohlenhydrate</td>
          <td class="num">52,0 g</td>
        </tr>
        <tr class="indent">
          <td>davon Zucker</td>
          <td class="num">24,5 g</td>
        </tr>
        <tr>
          <td>Ballaststoffe</td>
          <td class="num">6,5 g</td>
        </tr>
        <tr>
          <td>Eiweiß</td>
          <td class="num">10,0 g</td>
        </tr>
        <tr>
          <td>Salz</td>
          <td class="num">0,45 g</td>
        </tr>
      </tbody>
    </table>
  </div>
</body>
</html>`;

const LABEL_RU_HTML = `<!doctype html>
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
      width: 660px;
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
      font-size: 24px;
    }
    th, td {
      padding: 13px 6px;
      border-bottom: 2px solid #d1d5db;
      text-align: left;
    }
    th {
      border-top: 4px solid #111827;
      border-bottom: 4px solid #111827;
      font-size: 22px;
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
    tr:last-child td {
      border-bottom: none;
    }
  </style>
</head>
<body>
  <div class="label" id="card">
    <h1>Пищевая ценность</h1>
    <p class="subtitle">Средние значения на 100 г продукта</p>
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
          <td class="num">350 ккал</td>
        </tr>
        <tr>
          <td>Белки</td>
          <td class="num">4,5 г</td>
        </tr>
        <tr>
          <td>Жиры</td>
          <td class="num">1,2 г</td>
        </tr>
        <tr class="strong">
          <td>Углеводы</td>
          <td class="num">79,0 г</td>
        </tr>
        <tr>
          <td>Соль</td>
          <td class="num">0,01 г</td>
        </tr>
      </tbody>
    </table>
  </div>
</body>
</html>`;

async function main() {
  const launchOptions = process.env.CI ? {} : { channel: 'chrome' };
  const browser = await chromium.launch({ headless: true, ...launchOptions });
  try {
    const context = await browser.newContext({
      viewport: { width: 900, height: 800 },
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();

    await page.setContent(LABEL_DE_HTML, { waitUntil: 'load' });
    await page.locator('#card').screenshot({
      path: path.join(FIXTURES_DIR, 'label-de.png'),
    });

    await page.setContent(LABEL_RU_HTML, { waitUntil: 'load' });
    await page.locator('#card').screenshot({
      path: path.join(FIXTURES_DIR, 'label-ru.png'),
    });

    console.log('Generated label-de.png and label-ru.png in', FIXTURES_DIR);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
