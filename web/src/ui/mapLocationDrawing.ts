import type { StarMapData, SystemObjectRow } from "../app/api.ts";
import { mapBrowserConnections, projectMap } from "./mapBrowserConnections.ts";
import { solarGeometry } from "./mapBrowserSolarGeometry.ts";

// infoContentBase.update_window_icon draws a Map2D with a 128-pixel surface.
export const MAP_ICON_SIZE = 128;
const scale = MAP_ICON_SIZE / 100;
interface Point { x: number; y: number; size: number; color: string; }
interface Line { x1: number; y1: number; x2: number; y2: number; color: string; }
export interface MapDrawing { points: Point[]; orbits: number[]; lines: Line[]; }

/** Region -> constellations, constellation -> systems. Outside jumps use the
 * scale of the selection. Only the portion inside the header is visible. */
export function areaDrawing(map: StarMapData, id: number, region: boolean): MapDrawing {
  const connections = mapBrowserConnections(map);
  const rows = region ? map.constellations ?? [] : map.systems;
  const all = rows.map(row => ({ id: row[0], x: row[1], z: row[3], parent: region ? row[5] : row[6] }));
  const edges = region ? connections.regions.get(id) : connections.constellations.get(id);
  const area = projectMap(all.filter(row => row.parent === id), edges, all, 75, 50);
  const size = region ? 6 : 8;
  return {
    orbits: [],
    points: area.points.map(p => ({ x: p.left * scale, y: p.top * scale, size: p.outside ? size / 2 : size, color: "#fff" })),
    lines: area.lines.map(({ a, b, group }) => ({
      x1: a.left * scale, y1: a.top * scale, x2: b.left * scale, y2: b.top * scale,
      color: ["#00b300", "#0000ff", "#ff0000"][group]!,
    })),
  };
}

const colors: Record<number, string> = { 6: "#fff", 7: "#878787", 9: "#0000ff", 10: "#008700", 15: "#ff3333" };

export function systemDrawing(objects: readonly SystemObjectRow[], abstract: boolean): MapDrawing {
  const source = objects.flatMap(row => row.position ? [{
    id: row.itemID, groupID: row.groupID, orbitID: row.orbitID,
    x: row.position[0], y: row.position[1], z: row.position[2],
  }] : []);
  const sky = solarGeometry(source, MAP_ICON_SIZE, abstract);
  const points: Point[] = [];
  for (const p of sky.points) {
    const gate = p.groupID === 10;
    if (p.groupID !== 6 && p.groupID !== 7 && !gate && p.planetID === undefined) continue;
    // The abstract gate positions already include Map2D's six-pixel offset.
    points.push({
      x: p.left * scale + (gate && !abstract ? 6 : 0), y: p.top * scale,
      color: colors[p.groupID ?? 0] ?? "#999", size: p.planetID === undefined ? 8 : 4,
    });
  }
  return { points, lines: [], orbits: sky.orbits.map(orbit => Math.floor(orbit.diameter * scale / 2)) };
}
