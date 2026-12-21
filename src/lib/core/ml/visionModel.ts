import type { CacheStatus } from './cache.ts';

export const MODEL_SPEC = {
  key: 'mobileclip2-s0-vision-fp32.onnx',
  url: 'https://huggingface.co/felixhrdyn/mobileclip2-s0-onnx/resolve/main/vision_model.onnx',
} as const;

export function hasVisionModel(status: CacheStatus): boolean {
  return status.cachedModels.some((entry) => entry.name === MODEL_SPEC.key && entry.bytes > 0);
}
