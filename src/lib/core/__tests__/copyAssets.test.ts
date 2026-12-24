import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

let root: string;

function write(file: string, content: string | Uint8Array): void {
  const target = path.join(root, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
}

function run(...args: string[]) {
  return spawnSync(process.execPath, [path.join(root, 'scripts/copy-assets.mjs'), ...args], {
    encoding: 'utf8',
    env: { ...process.env, TESSDATA_BASE_URL: 'http://127.0.0.1:9' },
  });
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'copy-assets-'));
  write('scripts/copy-assets.mjs', fs.readFileSync('scripts/copy-assets.mjs'));
  write('assets/icon.svg', '<svg/>');
  for (const build of ['', '.asyncify']) {
    for (const ext of ['mjs', 'wasm']) {
      write(`node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded${build}.${ext}`, 'x');
    }
  }
  write('node_modules/zxing-wasm/dist/reader/zxing_reader.wasm', 'x');
  write('node_modules/tesseract.js/dist/worker.min.js', 'x');
  for (const core of ['', '-simd', '-relaxedsimd']) {
    write(`node_modules/tesseract.js-core/tesseract-core${core}-lstm.wasm.js`, 'x');
  }
  for (const lang of ['deu', 'eng', 'rus']) {
    write(`static/tessdata/${lang}.traineddata.gz`, gzipSync('model'));
  }
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('copy-assets --strict', () => {
  it('passes when everything is there', () => {
    expect(run('--strict').status).toBe(0);
  });

  it('fails when a language model is missing and cannot be downloaded', () => {
    fs.rmSync(path.join(root, 'static/tessdata/deu.traineddata.gz'));
    const { status, stderr } = run('--strict');
    expect(status).toBe(1);
    expect(stderr).toContain('deu.traineddata.gz');
    expect(run().status).toBe(0);
  });

  it('fails when a language model is cut off', () => {
    write('static/tessdata/rus.traineddata.gz', gzipSync('model'.repeat(50)).subarray(0, 20));
    expect(run('--strict').status).toBe(1);
  });

  it('fails when a runtime file is missing', () => {
    fs.rmSync(path.join(root, 'node_modules/tesseract.js/dist/worker.min.js'));
    expect(run('--strict').status).toBe(1);
  });
});
