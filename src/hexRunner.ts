// Runs buildModel in a Web Worker, or on the main thread if workers are not available.

import type { Model, ModelInput } from './model';

type Reply = { ok: true; model: Model; ms: number } | { ok: false; error: string };

async function onMainThread(input: ModelInput): Promise<{ model: Model; ms: number }> {
  const { buildModel } = await import('./model');
  const t = performance.now();
  return { model: buildModel(input), ms: performance.now() - t };
}

export function computeModel(input: ModelInput): Promise<{ model: Model; ms: number }> {
  let worker: Worker;
  try {
    worker = new Worker(new URL('./hex.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return onMainThread(input);
  }
  return new Promise((resolve, reject) => {
    worker.onmessage = (e: MessageEvent<Reply>) => {
      worker.terminate();
      if (e.data.ok) resolve({ model: e.data.model, ms: e.data.ms });
      else reject(new Error(e.data.error));
    };
    worker.onerror = (e) => {
      // The worker script itself failed to load or run: try once on the main thread.
      e.preventDefault();
      worker.terminate();
      onMainThread(input).then(resolve, reject);
    };
    worker.postMessage(input);
  });
}
