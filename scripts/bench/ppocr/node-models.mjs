// Load time, inference time and memory of the ONNX models alone in onnxruntime-node (one thread, zero input).
//   node scripts/bench/ppocr/node-models.mjs            every model, each in its own process
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const file = fileURLToPath(import.meta.url);
const models = path.resolve(path.dirname(file), '../../../.cache/ppocr-models');
const name = process.argv[2];
if (!name) {
  for (const n of fs.readdirSync(models).filter((n) => fs.existsSync(path.join(models, n, 'inference.onnx')))) {
    process.stdout.write(execFileSync(process.execPath, [file, n], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
  }
} else {
  const ort = await import('onnxruntime-node');
  const mb = () => Math.round(process.memoryUsage().rss / 1e6);
  const before = mb();
  let at = performance.now();
  const session = await ort.InferenceSession.create(path.join(models, name, 'inference.onnx'), {
    intraOpNumThreads: 1, interOpNumThreads: 1, enableCpuMemArena: false, enableMemPattern: false,
  });
  const loadMs = Math.round(performance.now() - at);
  // Detection: one 1280x960 page. Recognition: one 48x640 line.
  const dims = name.startsWith('det') ? [1, 3, 960, 1280] : [1, 3, 48, 640];
  const times = [];
  for (let i = 0; i < 6; i++) {
    at = performance.now();
    await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', new Float32Array(dims.reduce((a, b) => a * b)), dims) });
    times.push(performance.now() - at);
  }
  const peak = Math.round(process.resourceUsage().maxRSS / 1024);
  console.log(`${name.padEnd(14)} load ${loadMs} ms, run ${times.slice(1).sort((a, b) => a - b)[2].toFixed(1)} ms, peak RSS ${peak} MB (+${peak - before})`);
}
