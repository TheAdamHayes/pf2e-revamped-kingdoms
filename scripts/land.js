/* ------------------------------------------------------------------ */
/* Hex geometry: which scene the kingdom is on, where its hexes are,     */
/* the line round the border, and how roads join up.                     */
/* ------------------------------------------------------------------ */
import { getClaimedHexes } from "./data.js";

export const KINGDOM_SCENE_NAME = "The Stolen Lands";

/** The scene the kingdom is on: wherever it has claimed land, or else the
 *  one called The Stolen Lands, or else whatever is open. */
export function kingdomScene() {
  const scenes = game.scenes;
  const here = canvas?.scene ?? null;
  const ids = new Set(getClaimedHexes().map((h) => h.sceneId).filter((id) => id && scenes?.get?.(id)));
  if (here && ids.has(here.id)) return here;
  for (const id of ids) return scenes.get(id);
  if (here?.name === KINGDOM_SCENE_NAME) return here;
  return scenes?.find?.((s) => s.name === KINGDOM_SCENE_NAME) ?? here;
}

/** Claims and districts remember which scene they were made on. A record
 *  counts as "here" if it's from this scene, has no scene, or points at a
 *  scene that no longer exists (an older, re-imported copy of the map),
 *  so nothing already built quietly disappears. */
export function onThisScene(record, scene = canvas?.scene) {
  if (!scene || !record?.sceneId) return true;
  return record.sceneId === scene.id || !game.scenes?.get?.(record.sceneId);
}

/** The open scene's grid is the live one; any other scene brings its own. */
export const gridOf = (scene) => (scene && scene === canvas?.scene ? canvas.grid : scene?.grid) ?? canvas?.grid;

export const hexKey = (o) => `${o.i},${o.j}`;
export const offsetOf = (key) => {
  const [i, j] = String(key).split(",").map(Number);
  return { i, j };
};
export const hexCentre = (offset, scene) => gridOf(scene).getCenterPoint(offset);
export const hexAt = (point, scene) => gridOf(scene).getOffset(point);
export const hexesRound = (key, scene) => gridOf(scene).getAdjacentOffsets(offsetOf(key)).map(hexKey);

/** columns is true for flat-topped hexes, false for pointy-topped ones. */
const pointy = (grid) => !grid.columns;

/** A hexagon's corners sit on one circle. Which of the grid's two sizes is
 *  that circle's width depends on which way up the hexes are. */
function radiusOf(grid) {
  if (typeof grid.sizeX === "number" && typeof grid.sizeY === "number") return (pointy(grid) ? grid.sizeY : grid.sizeX) / 2;
  return grid.size / Math.sqrt(3);
}
export function hexCorners(offset, scene) {
  const grid = gridOf(scene);
  const c = grid.getCenterPoint(offset);
  const r = radiusOf(grid);
  return Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 180) * (pointy(grid) ? 60 * i - 30 : 60 * i);
    return { x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) };
  });
}
/** Flat side to flat side, which every drawing on the map is measured in. */
export const hexWide = (scene) => radiusOf(gridOf(scene)) * Math.sqrt(3);

const n1 = (n) => n.toFixed(1);
export const hexPath = (key, scene) => `M${hexCorners(offsetOf(key), scene).map((c) => `${n1(c.x)} ${n1(c.y)}`).join("L")}Z`;

/** The sides of a hex that don't touch another one in the set. Sides are
 *  matched to neighbours by direction, not by list order. */
export function openSides(key, set, scene) {
  const offset = offsetOf(key);
  const c = hexCentre(offset, scene);
  const corners = hexCorners(offset, scene);
  let round = [];
  try {
    round = gridOf(scene).getAdjacentOffsets(offset).map((o) => ({ key: hexKey(o), p: hexCentre(o, scene) }));
  } catch (err) {
    console.warn("PF2e Revamped Kingdoms | Couldn't work out a hex's neighbours", err);
  }
  const out = [];
  for (let i = 0; i < 6; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % 6];
    const way = Math.atan2((a.y + b.y) / 2 - c.y, (a.x + b.x) / 2 - c.x);
    let match = null;
    let near = Infinity;
    for (const r of round) {
      let d = Math.abs(Math.atan2(r.p.y - c.y, r.p.x - c.x) - way);
      if (d > Math.PI) d = 2 * Math.PI - d;
      if (d < near) {
        near = d;
        match = r.key;
      }
    }
    if (match && near < Math.PI / 6 && set.has(match)) continue;
    out.push({ i, a, b });
  }
  return out;
}

/** The outline of a set of hexes, joined into as few strokes as possible.
 *  `only` draws just those hexes' share of it. */
export function outline(keys, scene, only = keys) {
  const set = new Set(keys);
  const id = (p) => `${Math.round(p.x)}_${Math.round(p.y)}`;
  const from = new Map();
  for (const k of only) for (const s of openSides(k, set, scene)) from.set(id(s.a), s);
  const ends = new Set([...from.values()].map((s) => id(s.b)));
  const starts = [...[...from.keys()].filter((k) => !ends.has(k)), ...from.keys()];
  let d = "";
  for (const first of starts) {
    let k = first;
    let s = from.get(k);
    if (!s) continue;
    d += `M${n1(s.a.x)} ${n1(s.a.y)}`;
    while (s) {
      from.delete(k);
      d += `L${n1(s.b.x)} ${n1(s.b.y)}`;
      k = id(s.b);
      s = from.get(k);
    }
    if (k === first) d += "Z";
  }
  return d;
}

/* ---- roads: one line through every hex it was laid on. Ends, bends and
   junctions all come from which hexes touch, so it redraws itself
   whenever one is added or taken up. ---- */

/** Where the road crosses a hex: a little off centre, so it wanders. */
function roadSpot(key, scene, u) {
  const o = offsetOf(key);
  const c = hexCentre(o, scene);
  const j = Math.abs(o.i * 53 + o.j * 37) % 17;
  return [c.x + (j - 8) * 1.5 * u, c.y + (1 + ((j * 7) % 13) - 6) * u];
}
function roadLinks(keys, scene) {
  const on = new Set(keys);
  const made = new Set();
  const has = (a, b) => made.has(`${a}|${b}`) || made.has(`${b}|${a}`);
  keys.forEach((a, i) => {
    const near = hexesRound(a, scene);
    for (const b of near) {
      if (!on.has(b) || keys.indexOf(b) > i || has(a, b)) continue;
      // three hexes in a clump need two links, not three
      if (near.some((c) => has(a, c) && has(b, c))) continue;
      made.add(`${a}|${b}`);
    }
  });
  return { has };
}
/** One hex's piece of road, as lists of points to draw through. */
function roadLines(key, links, scene, u) {
  const c = roadSpot(key, scene, u);
  const to = hexesRound(key, scene)
    .filter((n) => links.has(key, n))
    .map((n) => {
      const q = roadSpot(n, scene, u);
      return [(c[0] + q[0]) / 2, (c[1] + q[1]) / 2];
    });
  if (!to.length) return [[[c[0] - 34 * u, c[1] + 7 * u], [c[0] - 8 * u, c[1] - 12 * u], [c[0] + 34 * u, c[1] - 5 * u]]];
  if (to.length === 1) return [[to[0], c]];
  // the straightest pair runs through; anything else joins it
  let best = [0, 1];
  let far = -1;
  to.forEach((a, i) =>
    to.forEach((b, j) => {
      const d = j > i ? Math.hypot(a[0] - b[0], a[1] - b[1]) : -1;
      if (d > far) {
        far = d;
        best = [i, j];
      }
    })
  );
  const [a, b] = best.map((i) => to[i]);
  const mid = [(a[0] + 2 * c[0] + b[0]) / 4, (a[1] + 2 * c[1] + b[1]) / 4];
  return [[a, c, b], ...to.filter((_, i) => !best.includes(i)).map((p) => [p, mid])];
}
const lineD = (l) => (l.length > 2 ? `M${l[0].map(n1).join(" ")}Q${l[1].map(n1).join(" ")} ${l[2].map(n1).join(" ")}` : `M${l[0].map(n1).join(" ")}L${l[1].map(n1).join(" ")}`);

export function roadPath(keys, scene, only = keys) {
  const u = hexWide(scene) / 150;
  const links = roadLinks(keys, scene);
  return only.flatMap((k) => roadLines(k, links, scene, u)).map(lineD).join("") || "M0 0";
}
/** The same road as plain points, for Foundry's own drawings. */
export function roadPoints(keys, scene) {
  const u = hexWide(scene) / 150;
  const links = roadLinks(keys, scene);
  return keys.flatMap((k) =>
    roadLines(k, links, scene, u).map((l, i) => {
      const pts = l.length > 2 ? Array.from({ length: 9 }, (_, q) => q / 8).map((t) => [0, 1].map((x) => (1 - t) ** 2 * l[0][x] + 2 * t * (1 - t) * l[1][x] + t * t * l[2][x])) : l;
      return { key: `${k}:${i}`, pts };
    })
  );
}

/** Ground under a hex, if the Kingmaker module is there to ask. */
const GROUND = { plains: "P", forest: "F", hills: "H", hill: "H", mountains: "M", mountain: "M", swamp: "S", wetland: "S", lake: "W", water: "W" };
export const LAND = { P: "Plains", F: "Forest", H: "Hills", M: "Mountains", S: "Swamp", W: "Water", o: "Road", r: "River" };
export function groundOf(key) {
  try {
    const o = offsetOf(key);
    const hexes = globalThis.kingmaker?.region?.hexes;
    const hex = hexes?.get?.(o.i * 1000 + o.j) ?? hexes?.find?.((h) => h.offset?.i === o.i && h.offset?.j === o.j);
    const data = hex?.data ?? hex;
    const t = GROUND[String(data?.terrain?.id ?? data?.terrain ?? "").toLowerCase()];
    if (!t) return "";
    const kinds = [t];
    for (const f of data?.features ?? []) {
      const n = String(f?.type ?? f).toLowerCase();
      if (n === "road") kinds.push("o");
      if (n === "river") kinds.push("r");
    }
    return kinds.join("");
  } catch {
    return "";
  }
}
