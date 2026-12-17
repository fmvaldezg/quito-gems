// Runs buildHexModel in a Web Worker, or on the main thread if workers are not available.

import type { HexInput, HexModel } from './hex';

type Reply = { ok: true; model: HexModel; ms: number } | { ok: false; error: string };

async function onMainThread(input: HexInput): Promise<{ model: HexModel; ms: number }> {
  const { buildHexModel } = await import('./hex');
  const t = performance.now();
  return { model: buildHexModel(input), ms: performance.now() - t };
}

export function computeHexes(input: HexInput): Promise<{ model: HexModel; ms: number }> {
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
