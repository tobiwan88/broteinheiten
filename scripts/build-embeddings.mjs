import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ort from 'onnxruntime-node';
import { VISION_FOODS } from '../src/lib/core/catalog/foods.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const HF_REPO = 'felixhrdyn/mobileclip2-s0-onnx';
const TEXT_MODEL_FILE = 'text_model_quantized.onnx';
const TOKENIZER_FILE = 'tokenizer.json';
const CACHE_DIR = path.join(rootDir, '.cache', 'mobileclip2');
const OUTPUT_FILE = path.join(rootDir, 'static', 'models', 'food-embeddings.json');

const CONTEXT_LENGTH = 77;
const EMBED_DIM = 512;
const SOT_TOKEN_ID = 49406; // <|startoftext|>
const EOT_TOKEN_ID = 49407; // <|endoftext|>
const PAD_TOKEN_ID = 0;

const ANCHOR_PROMPTS = {
  labelAnchor: [
    'a close-up photo of a nutrition facts label or ingredient text table on food packaging',
    'a photo of printed German nutrition information table showing carbohydrates per 100g',
    'a food package back label with small black and white text and numbers',
  ],
  foodAnchor: [
    'a photo of a single loose food item like fruit, pastry, or chocolate',
    'a close-up photo of unpacked everyday food on a plate, table, or in hand',
    'a photo of fresh fruit, bread roll, pretzel, candy, or a meal dish',
  ],
};

async function ensureCachedFile(filename) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const targetPath = path.join(CACHE_DIR, filename);
  if (fs.existsSync(targetPath) && fs.statSync(targetPath).size > 0) {
    console.log(`[build-embeddings] Using cached ${path.relative(rootDir, targetPath)}`);
    return targetPath;
  }

  const url = `https://huggingface.co/${HF_REPO}/resolve/main/${filename}`;
  console.log(`[build-embeddings] Downloading ${url} ...`);
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) {
    throw new Error(`Failed to download ${url}: HTTP ${res.status} ${res.statusText}`);
  }
  const buffer = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(targetPath, buffer);
  console.log(
    `[build-embeddings] Saved ${path.relative(rootDir, targetPath)} (${(buffer.length / 1024 / 1024).toFixed(2)} MB)`
  );
  return targetPath;
}

/**
 * Standard GPT-2 / CLIP byte-to-unicode table used by HuggingFace ByteLevel pre-tokenizer.
 */
function buildByteEncoder() {
  const bs = [];
  for (let b = 33; b <= 126; b++) bs.push(b); // '!'..'~'
  for (let b = 161; b <= 172; b++) bs.push(b); // '¡'..'¬'
  for (let b = 174; b <= 255; b++) bs.push(b); // '®'..'ÿ'
  const cs = [...bs];
  let n = 0;
  for (let b = 0; b < 256; b++) {
    if (!bs.includes(b)) {
      bs.push(b);
      cs.push(256 + n);
      n += 1;
    }
  }
  const map = new Map();
  for (let i = 0; i < bs.length; i++) {
    map.set(bs[i], String.fromCharCode(cs[i]));
  }
  return map;
}

function getPairs(word) {
  const pairs = new Set();
  for (let i = 0; i < word.length - 1; i++) {
    pairs.add(`${word[i]} ${word[i + 1]}`);
  }
  return pairs;
}

function createClipTokenizer(tokenizerJson) {
  const vocab = tokenizerJson.model.vocab;
  const bpeRanks = new Map();
  for (let i = 0; i < tokenizerJson.model.merges.length; i++) {
    const merge = tokenizerJson.model.merges[i];
    const key = Array.isArray(merge) ? `${merge[0]} ${merge[1]}` : merge;
    bpeRanks.set(key, i);
  }
  const endOfWordSuffix = tokenizerJson.model.end_of_word_suffix ?? '</w>';
  const byteEncoder = buildByteEncoder();
  const textEncoder = new TextEncoder();
  const cache = new Map();
  const splitRegex =
    /<\|startoftext\|>|<\|endoftext\|>|'s|'t|'re|'ve|'m|'ll|'d|[\p{L}]+|[\p{N}]|[^\s\p{L}\p{N}]+/gu;

  function bpe(token) {
    if (cache.has(token)) {
      return cache.get(token);
    }
    const chars = Array.from(token);
    if (chars.length === 0) {
      return [];
    }
    let word = [...chars.slice(0, -1), chars[chars.length - 1] + endOfWordSuffix];
    let pairs = getPairs(word);

    if (pairs.size === 0) {
      cache.set(token, word);
      return word;
    }

    while (true) {
      let bestPair = null;
      let bestRank = Infinity;
      for (const pair of pairs) {
        const rank = bpeRanks.get(pair);
        if (rank !== undefined && rank < bestRank) {
          bestRank = rank;
          bestPair = pair;
        }
      }
      if (bestPair === null) {
        break;
      }
      const [first, second] = bestPair.split(' ');
      const newWord = [];
      let i = 0;
      while (i < word.length) {
        const j = word.indexOf(first, i);
        if (j === -1) {
          newWord.push(...word.slice(i));
          break;
        }
        newWord.push(...word.slice(i, j));
        i = j;
        if (word[i] === first && i < word.length - 1 && word[i + 1] === second) {
          newWord.push(first + second);
          i += 2;
        } else {
          newWord.push(word[i]);
          i += 1;
        }
      }
      word = newWord;
      if (word.length === 1) {
        break;
      }
      pairs = getPairs(word);
    }

    cache.set(token, word);
    return word;
  }

  return function encode(text) {
    const normalized = text.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
    const matches = normalized.match(splitRegex) ?? [];
    const ids = [SOT_TOKEN_ID];

    for (const rawToken of matches) {
      if (rawToken === '<|startoftext|>') {
        ids.push(SOT_TOKEN_ID);
        continue;
      }
      if (rawToken === '<|endoftext|>') {
        ids.push(EOT_TOKEN_ID);
        continue;
      }
      const bytes = textEncoder.encode(rawToken);
      let byteLevel = '';
      for (const b of bytes) {
        byteLevel += byteEncoder.get(b);
      }
      for (const subToken of bpe(byteLevel)) {
        const id = vocab[subToken];
        if (id !== undefined) {
          ids.push(id);
        } else {
          throw new Error(`Unknown BPE sub-token "${subToken}" for input "${text}"`);
        }
      }
    }

    const truncated = ids.slice(0, CONTEXT_LENGTH - 1);
    truncated.push(EOT_TOKEN_ID);
    while (truncated.length < CONTEXT_LENGTH) {
      truncated.push(PAD_TOKEN_ID);
    }
    return truncated;
  };
}

function l2Normalize(vec) {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i++) {
    sumSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(sumSq);
  if (norm === 0 || !Number.isFinite(norm)) {
    throw new Error(`Invalid vector norm: ${norm}`);
  }
  const out = new Array(vec.length);
  for (let i = 0; i < vec.length; i++) {
    out[i] = vec[i] / norm;
  }
  return out;
}

function averageAndNormalize(vectors) {
  const dim = vectors[0].length;
  const avg = new Float64Array(dim);
  for (const v of vectors) {
    for (let i = 0; i < dim; i++) {
      avg[i] += v[i];
    }
  }
  for (let i = 0; i < dim; i++) {
    avg[i] /= vectors.length;
  }
  return l2Normalize(avg);
}

function roundVec(vec, digits = 4) {
  const factor = 10 ** digits;
  return vec.map((v) => {
    const r = Math.round(v * factor) / factor;
    return Object.is(r, -0) ? 0 : r;
  });
}

function dot(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    sum += a[i] * b[i];
  }
  return sum;
}

function verifyVector(name, vec) {
  if (!Array.isArray(vec) || vec.length !== EMBED_DIM) {
    throw new Error(`Vector "${name}" has invalid length ${vec?.length} (expected ${EMBED_DIM})`);
  }
  let sumSq = 0;
  for (const v of vec) {
    if (!Number.isFinite(v)) {
      throw new Error(`Vector "${name}" contains non-finite value ${v}`);
    }
    sumSq += v * v;
  }
  const norm = Math.sqrt(sumSq);
  if (norm < 0.99 || norm > 1.01) {
    throw new Error(`Vector "${name}" is not L2-normalized (norm=${norm.toFixed(5)})`);
  }
  return norm;
}

async function main() {
  const modelPath = await ensureCachedFile(TEXT_MODEL_FILE);
  const tokenizerPath = await ensureCachedFile(TOKENIZER_FILE);

  const tokenizerJson = JSON.parse(fs.readFileSync(tokenizerPath, 'utf8'));
  const encode = createClipTokenizer(tokenizerJson);

  console.log(`[build-embeddings] Quick tokenizer check ("a photo of a whole apple fruit"):`);
  const sampleIds = encode('a photo of a whole apple fruit');
  console.log('  ids:', sampleIds.slice(0, 12), '... len:', sampleIds.length);

  console.log(`[build-embeddings] Loading ONNX text encoder: ${TEXT_MODEL_FILE} ...`);
  const session = await ort.InferenceSession.create(modelPath, {
    executionProviders: ['cpu'],
  });
  const inputName = session.inputNames[0];
  const outputName = session.outputNames[0];

  async function encodePromptsBatch(prompts) {
    const batchSize = prompts.length;
    const flatIds = new BigInt64Array(batchSize * CONTEXT_LENGTH);
    for (let b = 0; b < batchSize; b++) {
      const ids = encode(prompts[b]);
      for (let t = 0; t < CONTEXT_LENGTH; t++) {
        flatIds[b * CONTEXT_LENGTH + t] = BigInt(ids[t]);
      }
    }
    const inputTensor = new ort.Tensor('int64', flatIds, [batchSize, CONTEXT_LENGTH]);
    const outputs = await session.run({ [inputName]: inputTensor });
    const data = outputs[outputName].data;
    const vectors = [];
    for (let b = 0; b < batchSize; b++) {
      const slice = Array.from(data.subarray(b * EMBED_DIM, (b + 1) * EMBED_DIM));
      vectors.push(l2Normalize(slice));
    }
    return vectors;
  }

  const labelAnchorVecs = await encodePromptsBatch(ANCHOR_PROMPTS.labelAnchor);
  const foodAnchorVecs = await encodePromptsBatch(ANCHOR_PROMPTS.foodAnchor);
  const labelAnchor = roundVec(averageAndNormalize(labelAnchorVecs));
  const foodAnchor = roundVec(averageAndNormalize(foodAnchorVecs));

  const items = {};
  for (const food of VISION_FOODS) {
    const promptVecs = await encodePromptsBatch(food.promptsEn);
    const meanNorm = averageAndNormalize(promptVecs);
    items[food.id] = roundVec(meanNorm);
  }

  await session.release();

  // Verify every vector before writing
  verifyVector('labelAnchor', labelAnchor);
  verifyVector('foodAnchor', foodAnchor);
  const foodIds = Object.keys(items);
  if (foodIds.length !== VISION_FOODS.length) {
    throw new Error(`Expected ${VISION_FOODS.length} vision food embeddings, got ${foodIds.length}`);
  }
  for (const id of foodIds) {
    verifyVector(id, items[id]);
  }

  const payload = {
    model: 'apple/MobileCLIP2-S0 (felixhrdyn/mobileclip2-s0-onnx)',
    textModelFile: TEXT_MODEL_FILE,
    dimension: EMBED_DIM,
    normalized: true,
    imageSize: 256,
    imageMean: [0.0, 0.0, 0.0],
    imageStd: [1.0, 1.0, 1.0],
    generatedAt: new Date().toISOString(),
    anchorPrompts: ANCHOR_PROMPTS,
    labelAnchor,
    foodAnchor,
    items,
  };

  fs.mkdirSync(path.dirname(OUTPUT_FILE), { recursive: true });
  const json = JSON.stringify(payload);
  fs.writeFileSync(OUTPUT_FILE, json, 'utf8');

  const sizeKb = (Buffer.byteLength(json, 'utf8') / 1024).toFixed(1);
  console.log(
    `[build-embeddings] Wrote ${path.relative(rootDir, OUTPUT_FILE)} (${sizeKb} KB, ${foodIds.length} foods + 2 anchors, ${EMBED_DIM}-dim)`
  );

  // Sanity check semantic similarities
  const pairs = [
    ['mandarine', 'orange'],
    ['mandarine', 'pommes'],
    ['apfel', 'birne'],
    ['praline', 'schokolade'],
    ['praline', 'wassermelone'],
    ['pelmeni', 'wareniki'],
    ['bliny', 'syrniki'],
    ['sefir', 'borschtsch'],
    ['flammkuchen', 'pizza'],
    ['schnitzel', 'apfel'],
    ['kaesekuchen', 'apfelkuchen'],
    ['doener-kebab', 'burger'],
    ['spaetzle', 'nudeln'],
    ['kartoffelchips', 'salzstangen'],
    ['labelAnchor', 'foodAnchor'],
  ];
  console.log('[build-embeddings] Cosine similarity sanity check:');
  for (const [a, b] of pairs) {
    const va = a === 'labelAnchor' ? labelAnchor : a === 'foodAnchor' ? foodAnchor : items[a];
    const vb = b === 'labelAnchor' ? labelAnchor : b === 'foodAnchor' ? foodAnchor : items[b];
    if (va && vb) {
      console.log(`  cos(${a}, ${b}) = ${dot(va, vb).toFixed(4)}`);
    }
  }
}

main().catch((err) => {
  console.error('[build-embeddings] ERROR:', err);
  process.exit(1);
});
