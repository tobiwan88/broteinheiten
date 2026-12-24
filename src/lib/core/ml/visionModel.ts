import type { CacheStatus } from './cache.ts';

export const MODEL_SPEC = {
  key: 'mobileclip2-s0-vision-fp32.onnx',
  // Pinned: the food embeddings only fit this exact file
  url: 'https://huggingface.co/felixhrdyn/mobileclip2-s0-onnx/resolve/99ca0cde6c76c0c56fcfeace07eb3a340ba17fc0/vision_model.onnx',
  bytes: 45_555_784,
  sha256: '13d20ebfa8a8f63890eb2727fe4dc63009ff970f43e0f7d9d2ed999659f70c8a',
} as const;

export function hasVisionModel(status: CacheStatus): boolean {
  return status.cachedModels.some((entry) => entry.name === MODEL_SPEC.key && entry.bytes === MODEL_SPEC.bytes);
}
