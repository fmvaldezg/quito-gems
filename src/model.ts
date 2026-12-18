// Everything barrio and hexagon modes need that does not depend on the sliders. Pure functions.
// Built once after loading, in a Web Worker: both modes share one census spread and one index
// of the gems, so adding barrios costs little on top of the hexagons.

import { latLngToCell } from 'h3-js';
import { CELL_RES } from './config';
import { barrioCells, measureBarrios, type BarrioMeasure } from './barrio';
import { bbox, unionBox, type Geometry } from './geo';
import { buildHexModel, walkIndex, type HexInput, type HexModel } from './hex';

export interface ModelInput extends HexInput {
  /** Barrio shapes, in the order of the barrio list. Absent if the barrio file did not load. */
  barrios?: (Geometry | null)[];
}

export interface Model {
  hex: HexModel;
  /** One entry per barrio shape, or null without barrios. */
  barrios: BarrioMeasure[] | null;
}

export function buildModel(d: ModelInput): Model {
  const index = walkIndex(d);
  if (!d.barrios?.length) return { hex: buildHexModel(d, { index }), barrios: null };

  const bc = barrioCells(d.barrios);
  const popByCell = new Map<string, number>();
  const hex = buildHexModel(d, {
    index,
    // Some barrios reach a little past the urban parishes: spread the census over them too.
    box: unionBox([...d.parishes.map((p) => p.box), ...d.barrios.map((g) => bbox(g))]),
    onCell: (c, n) => {
      if (bc.owner.has(c)) popByCell.set(c, (popByCell.get(c) ?? 0) + n);
    },
  });
  for (const h of hex.hexes) h.barrio = bc.owner.get(latLngToCell(h.center[1], h.center[0], CELL_RES)) ?? -1;
  return { hex, barrios: measureBarrios(bc, popByCell, index) };
}
