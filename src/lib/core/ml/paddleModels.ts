import type { CacheStatus, ModelFile } from './cache.ts';

/** PP-OCR models: `detector` finds lines of text, the others read one line at a time. */
export type PaddleRecognizer = 'latin' | 'cyrillic' | 'script';

interface RecognizerFiles {
  model: ModelFile;
  /** `inference.yml` with the characters the model knows */
  config: ModelFile;
}

const HUB = 'https://huggingface.co';
const V6_TINY = `${HUB}/PaddlePaddle/PP-OCRv6_tiny_rec_onnx/resolve/2612ab37152ae0a677521bae4e1e3d4fb4cf7c30`;
const ESLAV = `${HUB}/PaddlePaddle/eslav_PP-OCRv5_mobile_rec_onnx/resolve/9a32171fc5718746875e1a261818884517975013`;
const SCRIPT = `${HUB}/metrika-labs/PP-OCRv6_tiny_rec_cyrillic_onnx/resolve/4c81739cc05ca5e0c03e5718d97030b2c450759e`;

export const PADDLE_DETECTOR: ModelFile = {
  key: 'ppocrv6-tiny-det.onnx',
  url: `${HUB}/PaddlePaddle/PP-OCRv6_tiny_det_onnx/resolve/2ba1506c0380b8f0b03dd142459aac66d4421f6c/inference.onnx`,
  bytes: 1_780_590,
  sha256: '193bab7a04fca699a6c82e6abb5b81bdb28177f0abd4062552b04908dafb19f8',
};

/** All Apache-2.0; measurements behind the choice in docs/RESEARCH.md, section 9. */
export const PADDLE_RECOGNIZERS: Record<PaddleRecognizer, RecognizerFiles> = {
  latin: {
    model: {
      key: 'ppocrv6-tiny-rec.onnx',
      url: `${V6_TINY}/inference.onnx`,
      bytes: 4_462_639,
      sha256: '9ef676d6ed3c88256a2d92c640c44f25b0c40947e111b14b8be8f594091563e6',
    },
    config: {
      key: 'ppocrv6-tiny-rec.yml',
      url: `${V6_TINY}/inference.yml`,
      bytes: 55_571,
      sha256: '66170210bad538e83fff3c4a3867e547d6bf20b50d64b20347c4b913f3034ea1',
    },
  },
  // The smallest of the two Cyrillic models without a single wrong value
  cyrillic: {
    model: {
      key: 'ppocrv5-eslav-rec.onnx',
      url: `${ESLAV}/inference.onnx`,
      bytes: 7_887_627,
      sha256: 'b3018ef2b09a0250b6e0c8e871c927098363e5fd4df890cc68e8358eb0aaf1bd',
    },
    config: {
      key: 'ppocrv5-eslav-rec.yml',
      url: `${ESLAV}/inference.yml`,
      bytes: 4_538,
      sha256: '025039bac23eb4a308efcefa4d58eab3af440767815c6ba6938468bf6353ee5a',
    },
  },
  // Knows both alphabets, but misreads more values: only good for telling them apart
  script: {
    model: {
      key: 'ppocrv6-tiny-cyrillic-rec.onnx',
      url: `${SCRIPT}/inference.onnx`,
      bytes: 2_497_089,
      sha256: 'd771f6c56dcab919552b7e2e86aa502a8aec465d186cb72a47022afd8a829559',
    },
    config: {
      key: 'ppocrv6-tiny-cyrillic-rec.yml',
      url: `${SCRIPT}/inference.yml`,
      bytes: 7_796,
      sha256: 'eba45b9eb2de5ebd81524208742aa2dd680e70db4d4bb491d94416affad3e444',
    },
  },
};

export const PADDLE_FILES: readonly ModelFile[] = [
  PADDLE_DETECTOR,
  ...Object.values(PADDLE_RECOGNIZERS).flatMap(({ model, config }) => [model, config]),
];

export const PADDLE_BYTES = PADDLE_FILES.reduce((sum, { bytes }) => sum + bytes, 0);

export function isModelCached({ cachedModels }: CacheStatus, { key, bytes }: ModelFile): boolean {
  return cachedModels.some((entry) => entry.name === key && entry.bytes === bytes);
}

export function hasPaddleModels(status: CacheStatus): boolean {
  return PADDLE_FILES.every((file) => isModelCached(status, file));
}
