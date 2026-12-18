import { describe, expect, it, vi } from 'vitest';
import { SOURCES, layerUrl } from '../src/config';
import { checkLayer, DataError, exceededLimit, throwIfServerError } from '../src/data/check';
import { fetchLayer } from '../src/data/fetch';

const metro = SOURCES.find((s) => s.id === 'metro')!;
const pt = (fid: number) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [0, 0] }, properties: { fid } });

describe('server responses', () => {
  it('throws on an error object sent with HTTP 200', () => {
    expect(() => throwIfServerError({ error: { code: 400, message: 'Invalid query' } })).toThrow(/Invalid query/);
    expect(() => throwIfServerError({ type: 'FeatureCollection', features: [] })).not.toThrow();
  });

  it('notices the row limit in either place the server puts it', () => {
    expect(exceededLimit({ exceededTransferLimit: true })).toBe(true);
    expect(exceededLimit({ properties: { exceededTransferLimit: true } })).toBe(true);
    expect(exceededLimit({ features: [] })).toBe(false);
  });
});

describe('checkLayer', () => {
  it('rejects empty or malformed layers', () => {
    expect(() => checkLayer(metro, { type: 'FeatureCollection', features: [] })).toThrow(DataError);
    expect(() => checkLayer(metro, { foo: 1 })).toThrow(DataError);
    expect(() => checkLayer(metro, null)).toThrow(DataError);
  });

  it('rejects a layer missing an expected field', () => {
    const j = { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: null, properties: { other: 1 } }] };
    expect(() => checkLayer(metro, j)).toThrow(/fid/);
  });

  it('only warns when the row count changed', () => {
    const { fc, warnings } = checkLayer(metro, { type: 'FeatureCollection', features: [pt(1), pt(2)] });
    expect(fc.features).toHaveLength(2);
    expect(warnings[0]).toMatch(/2 rows, expected 57/);
  });
});

describe('fetchLayer', () => {
  const respond = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as Response;

  it('pages with resultOffset until the server stops saying there is more', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(respond({ type: 'FeatureCollection', features: [pt(1), pt(2)], properties: { exceededTransferLimit: true } }))
      .mockResolvedValueOnce(respond({ type: 'FeatureCollection', features: [pt(3)] }));
    const { fc } = await fetchLayer(metro, fetchFn as unknown as typeof fetch);
    expect(fc.features.map((f) => f.properties.fid)).toEqual([1, 2, 3]);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(fetchFn.mock.calls[0][0]).toBe(layerUrl(metro));
    expect(fetchFn.mock.calls[1][0]).toContain('resultOffset=2');
  });

  it('fetches the other pages of a big layer a few at a time, after counting the rows', async () => {
    const gvi = SOURCES.find((s) => s.id === 'gvi')!;
    const page = (from: number, n: number, more: boolean) =>
      respond({
        type: 'FeatureCollection',
        features: Array.from({ length: n }, (_, i) => ({ ...pt(from + i), properties: { greenview: from + i } })),
        ...(more ? { exceededTransferLimit: true } : {}),
      });
    const fetchFn = vi.fn(async (url: string) => {
      if (url.includes('returnCountOnly')) return respond({ count: 7 });
      const off = Number(/resultOffset=(\d+)/.exec(url)?.[1] ?? 0);
      return page(off, Math.min(2, 7 - off), off + 2 < 7);
    });
    const { fc } = await fetchLayer(gvi, fetchFn as unknown as typeof fetch);
    expect(fc.features.map((f) => f.properties.greenview)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    // First page, the count, then offsets 2, 4 and 6.
    expect(fetchFn).toHaveBeenCalledTimes(5);
    expect(fetchFn.mock.calls.every(([u]) => String(u).includes('orderByFields=fid'))).toBe(true);
  });

  it('rejects a big layer whose pages do not add up to the count', async () => {
    const gvi = SOURCES.find((s) => s.id === 'gvi')!;
    const fetchFn = vi.fn(async (url: string) => {
      if (url.includes('returnCountOnly')) return respond({ count: 6 });
      const off = Number(/resultOffset=(\d+)/.exec(url)?.[1] ?? 0);
      // The page at offset 4 comes back empty.
      const n = off === 4 ? 0 : 2;
      return respond({ type: 'FeatureCollection', features: Array.from({ length: n }, (_, i) => ({ ...pt(off + i), properties: { greenview: 1 } })), exceededTransferLimit: true });
    });
    await expect(fetchLayer(gvi, fetchFn as unknown as typeof fetch)).rejects.toThrow(/4 of 6/);
  });

  it('fails on an HTTP error or a server error object', async () => {
    const http = vi.fn().mockResolvedValue({ ok: false, status: 503 });
    await expect(fetchLayer(metro, http as unknown as typeof fetch)).rejects.toThrow(/503/);
    const err = vi.fn().mockResolvedValue(respond({ error: { message: 'down' } }));
    await expect(fetchLayer(metro, err as unknown as typeof fetch)).rejects.toThrow(/down/);
  });
});

describe('layer URLs', () => {
  it('ask for GeoJSON in WGS84 with only the fields used', () => {
    const u = layerUrl(SOURCES.find((s) => s.id === 'parishes')!);
    expect(u).toContain('f=geojson');
    expect(u).toContain('outSR=4326');
    expect(u).toContain('outFields=dpa_despar,pob_t,superf_ha');
    expect(u).not.toContain('resultOffset');
  });
});
