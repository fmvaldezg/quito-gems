// Builds the hexagon and barrio model off the main thread: it takes a few seconds on the real data.

import { buildModel, type ModelInput } from './model';

self.onmessage = (e: MessageEvent<ModelInput>) => {
  try {
    const t = performance.now();
    const model = buildModel(e.data);
    self.postMessage({ ok: true, model, ms: performance.now() - t });
  } catch (err) {
    self.postMessage({ ok: false, error: String(err) });
  }
};
