// Builds the hexagon model off the main thread: it takes a few seconds on the real data.

import { buildHexModel, type HexInput } from './hex';

self.onmessage = (e: MessageEvent<HexInput>) => {
  try {
    const t = performance.now();
    const model = buildHexModel(e.data);
    self.postMessage({ ok: true, model, ms: performance.now() - t });
  } catch (err) {
    self.postMessage({ ok: false, error: String(err) });
  }
};
