/* ------------------------------------------------------------------ */
/* The kingdom on the actual map: border, roads and district pictures,   */
/* the tooltip over a hex, and the castle in Foundry's controls.         */
/* What may be claimed or built, and what it costs, is in map-ops.js.    */
/* ------------------------------------------------------------------ */
import {
  MODULE_ID,
  escapeHTML,
  getBuildings,
  getClaimedHexes,
  getPlacedBuildings,
  setPlacedBuildings,
  getReconnoiteredHexes,
  getRoads,
  getScatterSettings,
  getDefaultSingleBuildingScale,
  getTransformations,
  isTransformationResearchUnlocked
} from "./data.js";
import { openOrFocusKingdomApp } from "./kingdom.js";
import { KINGDOM_SCENE_NAME, gridOf, hexCentre, hexCorners, hexKey, kingdomScene, offsetOf, onThisScene, openSides, roadPoints } from "./land.js";

function requireGM(what) {
  if (game.user.isGM) return true;
  ui.notifications.warn(`Only the GM can ${what} \u2014 ask them to do this one.`);
  return false;
}

/* ------------------------------------------------------------------ */
/* Pictures keep their own shape                                        */
/* ------------------------------------------------------------------ */

const imageDimensionCache = new Map();

function getImageDimensions(src) {
  if (!src) return Promise.resolve({ width: 1, height: 1 });
  if (imageDimensionCache.has(src)) return imageDimensionCache.get(src);
  const promise = new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth || 1, height: img.naturalHeight || 1 });
    img.onerror = () => resolve({ width: 1, height: 1 });
    img.src = src;
  });
  imageDimensionCache.set(src, promise);
  return promise;
}

async function fitToBox(tileImage, maxBoxSize) {
  const { width, height } = await getImageDimensions(tileImage);
  const aspect = width / height || 1;
  return aspect >= 1 ? { w: maxBoxSize, h: maxBoxSize / aspect } : { w: maxBoxSize * aspect, h: maxBoxSize };
}

/* ------------------------------------------------------------------ */
/* Water / pixel detection (experimental — see file header)            */
/* ------------------------------------------------------------------ */

/** Cache of the scene background decoded onto an offscreen canvas, so we
 *  only load/decode it once per scene rather than per sample point. */
let bgImageCache = null;
let waterDetectionWarned = false;

function warnWaterDetectionOnce(reason, err) {
  if (waterDetectionWarned) return;
  waterDetectionWarned = true;
  console.warn(
    `PF2e Revamped Kingdoms | Water detection isn't working (${reason}). This most likely means the scene image ` +
      "is served without CORS headers that allow pixel-level reading (common on some hosts/CDNs, Forge included in " +
      "some configurations) — that's a hosting/browser security restriction, not something this module can bypass " +
      "client-side. Placement will proceed without the water check.",
    err
  );
}

async function getBackgroundImageData() {
  const src = canvas?.scene?.background?.src;
  if (!src) return null;
  if (bgImageCache?.src === src) return bgImageCache;

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const off = document.createElement("canvas");
        off.width = img.naturalWidth;
        off.height = img.naturalHeight;
        // willReadFrequently keeps the image in ordinary memory, which
        // makes the many one-pixel reads below far cheaper.
        const ctx = off.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(img, 0, 0);
        // Touch getImageData once here so a CORS taint throws now, during
        // setup, rather than repeatedly during per-point sampling.
        ctx.getImageData(0, 0, 1, 1);
        bgImageCache = { src, ctx, width: img.naturalWidth, height: img.naturalHeight };
        resolve(bgImageCache);
      } catch (err) {
        warnWaterDetectionOnce("canvas read blocked (likely CORS)", err);
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function looksLikeWater(r, g, b) {
  return b > r + 20 && b > g + 10 && b > 70;
}

/** Reads the scene's own background image first. Once it's decoded that's
 *  a cheap one-pixel lookup — the old order rendered the entire canvas for
 *  every sample point (up to ~40 per build), and also "saw" tokens,
 *  drawings and this module's own gold overlays rather than the map.
 *  The background sits inside the scene's padding, so canvas coordinates
 *  are mapped through the scene rectangle; without that, sampling landed
 *  well away from the hex being checked on any padded scene. Fails open
 *  (never blocks placement) if the image can't be read. */
async function isWaterAt(x, y, scene = canvas?.scene) {
  if (!scene || scene !== canvas?.scene) return false;
  try {
    const bg = await getBackgroundImageData();
    if (bg) {
      const rect = canvas.dimensions?.sceneRect ?? { x: 0, y: 0, width: canvas.scene.width ?? bg.width, height: canvas.scene.height ?? bg.height };
      const px = Math.floor(((x - rect.x) / rect.width) * bg.width);
      const py = Math.floor(((y - rect.y) / rect.height) * bg.height);
      if (px < 0 || py < 0 || px >= bg.width || py >= bg.height) return false;
      const [r, g, b, a] = bg.ctx.getImageData(px, py, 1, 1).data;
      if (a < 10) return false;
      return looksLikeWater(r, g, b);
    }
  } catch (err) {
    warnWaterDetectionOnce("background image sampling threw", err);
  }

  try {
    const pixels = canvas.app.renderer.extract.pixels(canvas.stage, new PIXI.Rectangle(x, y, 1, 1));
    const [r, g, b, a] = pixels;
    if (a >= 10) return looksLikeWater(r, g, b);
  } catch (err) {
    warnWaterDetectionOnce("renderer.extract.pixels threw", err);
  }
  return false;
}

export async function isHexMostlyWater(offset, scene = kingdomScene()) {
  // Only the map that's on screen can be looked at.
  if (!scene || scene !== canvas?.scene) return false;
  try {
    const center = hexCentre(offset, scene);
    const corners = hexCorners(offset, scene);
    const points = [...corners, center];
    const results = await Promise.all(points.map((p) => isWaterAt(p.x, p.y)));
    return results.filter(Boolean).length / results.length >= 0.85;
  } catch (err) {
    console.warn("PF2e Revamped Kingdoms | Couldn't evaluate water coverage for hex — allowing placement", err);
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Border and roads, drawn on the scene so everybody sees them          */
/* ------------------------------------------------------------------ */

const OVERLAY_FLAG = "hexOverlay";
const RECON_FLAG = "reconnoiteredMarker";

/* Only what changed is redrawn. Every piece carries a key ("fill:i,j",
   "edge:i,j:n", "road:i,j:n") and a small signature of its shape, so
   claiming one hex adds that hex and the few sides it swallows instead of
   sending hundreds of drawings to every player. A new version number here
   replaces everything once. */
const OVERLAY_VERSION = 3;

function piece(key, points, style) {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  const width = Math.max(1, Math.max(...xs) - x);
  const height = Math.max(1, Math.max(...ys) - y);
  return {
    shape: { type: "p", points: points.flatMap(([a, b]) => [a - x, b - y]), width, height },
    x,
    y,
    strokeWidth: 0,
    strokeAlpha: 0,
    fillAlpha: 0,
    fillType: CONST.DRAWING_FILL_TYPES?.NONE ?? 0,
    locked: false,
    ...style,
    flags: { [MODULE_ID]: { [OVERLAY_FLAG]: true, overlayKey: key, overlaySig: [OVERLAY_VERSION, x, y, width, height].map(Math.round).join(",") } }
  };
}

/** Pure comparison, kept separate so it can be tested outside Foundry.
 *  existing: [{ id, key, sig }]; desired: Map(key -> drawing data). */
export function diffOverlayDocs(existing, desired) {
  const keep = new Set();
  const toDelete = [];
  for (const doc of existing) {
    const want = doc.key ? desired.get(doc.key) : null;
    const wantSig = want?.flags?.[MODULE_ID]?.overlaySig;
    if (!want || keep.has(doc.key) || wantSig !== doc.sig) toDelete.push(doc.id);
    else keep.add(doc.key);
  }
  const toCreate = [...desired].filter(([key]) => !keep.has(key)).map(([, data]) => data);
  return { toDelete, toCreate };
}

function desiredOverlays(scene) {
  const out = new Map();
  const u = Math.max(0.35, Math.min(...[gridOf(scene).sizeX, gridOf(scene).sizeY, gridOf(scene).size].filter(Number)) / 150);
  const keys = getClaimedHexes().filter((h) => onThisScene(h, scene)).map((h) => h.key);
  const set = new Set(keys);
  for (const k of keys) {
    const c = hexCorners(offsetOf(k), scene);
    out.set(`fill:${k}`, piece(`fill:${k}`, [...c, c[0]].map((p) => [p.x, p.y]), { fillColor: "#F4EAC9", fillAlpha: 0.1, fillType: CONST.DRAWING_FILL_TYPES?.SOLID ?? 1 }));
    for (const s of openSides(k, set, scene)) {
      const key = `edge:${k}:${s.i}`;
      out.set(key, piece(key, [[s.a.x, s.a.y], [s.b.x, s.b.y]], { strokeColor: "#8A1C1C", strokeWidth: Math.max(3, Math.round(6 * u)), strokeAlpha: 0.95 }));
    }
  }
  const roads = getRoads().filter((h) => onThisScene(h, scene)).map((h) => h.key);
  for (const { key, pts } of roadPoints(roads, scene)) {
    out.set(`road:${key}`, piece(`road:${key}`, pts, { strokeColor: "#2a1c0e", strokeWidth: Math.max(4, Math.round(17 * u)), strokeAlpha: 0.9 }));
    out.set(`roadtop:${key}`, piece(`roadtop:${key}`, pts, { strokeColor: "#c9a971", strokeWidth: Math.max(2, Math.round(11 * u)), strokeAlpha: 1 }));
  }
  return out;
}

export async function refreshOverlays(scene = kingdomScene()) {
  if (!scene || !game.user.isGM) return;
  let desired;
  try {
    desired = desiredOverlays(scene);
  } catch (err) {
    console.error("PF2e Revamped Kingdoms | Couldn't work out the kingdom's border", err);
    return;
  }
  const existing = scene.drawings
    .filter((d) => d.getFlag(MODULE_ID, OVERLAY_FLAG))
    .map((d) => ({ id: d.id, key: d.getFlag(MODULE_ID, "overlayKey") ?? null, sig: d.getFlag(MODULE_ID, "overlaySig") ?? null }));
  const { toDelete, toCreate } = diffOverlayDocs(existing, desired);
  try {
    if (toDelete.length) await scene.deleteEmbeddedDocuments("Drawing", toDelete);
    if (toCreate.length) await scene.createEmbeddedDocuments("Drawing", toCreate);
  } catch (err) {
    console.error("PF2e Revamped Kingdoms | Couldn't redraw the kingdom's border", err);
  }
  updateTooltipScene();
}

/** A dashed-looking ring on every hex the Warden has scouted. */
export async function refreshReconMarkers(scene = kingdomScene()) {
  if (!scene || !game.user.isGM) return;
  const old = scene.drawings.filter((d) => d.getFlag(MODULE_ID, RECON_FLAG));
  const want = new Set(getReconnoiteredHexes());
  const have = new Set(old.map((d) => d.getFlag(MODULE_ID, "reconKey")));
  try {
    const gone = old.filter((d) => !want.has(d.getFlag(MODULE_ID, "reconKey"))).map((d) => d.id);
    if (gone.length) await scene.deleteEmbeddedDocuments("Drawing", gone);
    const size = Math.min(gridOf(scene).size * 0.3, 40);
    const fresh = [...want].filter((k) => !have.has(k)).map((key) => {
      const c = hexCentre(offsetOf(key), scene);
      return { shape: { type: "e", width: size, height: size }, x: c.x - size / 2, y: c.y - size / 2, strokeColor: "#F4EAC9", strokeWidth: 3, strokeAlpha: 0.9, fillAlpha: 0, fillType: CONST.DRAWING_FILL_TYPES?.NONE ?? 0, locked: false, flags: { [MODULE_ID]: { [RECON_FLAG]: true, reconKey: key } } };
    });
    if (fresh.length) await scene.createEmbeddedDocuments("Drawing", fresh);
  } catch (err) {
    console.error("PF2e Revamped Kingdoms | Failed to draw reconnoitered markers", err);
  }
}

async function wipe(flag) {
  const scene = canvas?.scene;
  const ids = scene?.drawings.filter((d) => d.getFlag(MODULE_ID, flag)).map((d) => d.id) ?? [];
  if (ids.length) await scene.deleteEmbeddedDocuments("Drawing", ids);
}
/** GM safety nets: wipe the drawings without touching what's claimed. */
export async function clearHexOverlays() {
  if (!requireGM("clear hex overlays")) return;
  await wipe(OVERLAY_FLAG);
  ui.notifications.info("Cleared all hex overlay drawings from this scene.");
}
export async function clearReconMarkers() {
  if (!requireGM("clear reconnoitered markers")) return;
  await wipe(RECON_FLAG);
  ui.notifications.info("Cleared all Reconnoitered markers from this scene.");
}

/* ------------------------------------------------------------------ */
/* District pictures                                                      */
/* ------------------------------------------------------------------ */

function randomPointInHex(center, radius) {
  const angle = Math.random() * Math.PI * 2;
  const dist = Math.random() * radius * 0.55;
  return { x: center.x + Math.cos(angle) * dist, y: center.y + Math.sin(angle) * dist };
}

/** The hex's own "fit box" reference size — the smaller of its two axis
 *  dimensions, so a building tile fits within the hex's tighter footprint
 *  rather than assuming a uniform square derived from just one axis
 *  (hexes aren't square, so using only `size` could overflow the hex on
 *  one axis depending on orientation). */
function getHexBoxSize(scene) {
  const grid = gridOf(scene);
  if (typeof grid.sizeX === "number" && typeof grid.sizeY === "number") {
    return Math.min(grid.sizeX, grid.sizeY);
  }
  return grid.size;
}

/** Where a single-placement building's tile goes and how big it is.
 *  Shared by placing and by "Recenter District Tiles", which used to do
 *  its own sum with the raw grid size — so recentering quietly resized
 *  any building with its own scale (or a non-default scale setting). */
async function singleTileRect(building, offset, scene) {
  const center = hexCentre(offset, scene);
  const scale = building.scale ?? getDefaultSingleBuildingScale() ?? 1;
  const boxSize = getHexBoxSize(scene) * scale;
  const { w, h } = await fitToBox(building.tileImage, boxSize);
  // Centred on the hex; the offsets just nudge it if an asset needs it.
  return {
    x: center.x - w / 2 + (building.offsetX ?? 0) * boxSize,
    y: center.y - h / 2 + (building.offsetY ?? 0) * boxSize,
    width: w,
    height: h
  };
}

async function placeSingleBuilding(building, offset, scene) {
  const rect = await singleTileRect(building, offset, scene);
  const [tile] = await scene.createEmbeddedDocuments("Tile", [
    { texture: { src: building.tileImage }, ...rect, locked: false }
  ]);
  return tile ? [tile.id] : [];
}

/** Scatters several small copies of an "individual building" sprite
 *  across the hex at random positions (no rotation — kept upright per
 *  feedback), sized off the image's own aspect ratio and skipping any
 *  roll that lands on water. Count and scale are GM-configurable under
 *  Configure Settings. */
async function placeScatterBuilding(building, offset, scene) {
  const center = hexCentre(offset, scene);
  const hexBox = getHexBoxSize(scene);
  const hexRadius = hexBox / 2;
  const { min, max, scale: scatterScale } = getScatterSettings();
  const boxSize = hexBox * scatterScale;
  const { w, h } = await fitToBox(building.tileImage, boxSize);
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  const count = lo + Math.floor(Math.random() * (hi - lo + 1));
  const tileIds = [];

  for (let i = 0; i < count; i++) {
    let placed = false;
    for (let attempt = 0; attempt < 8 && !placed; attempt++) {
      const point = randomPointInHex(center, hexRadius);
      if (await isWaterAt(point.x, point.y, scene)) continue;

      try {
        const [tile] = await scene.createEmbeddedDocuments("Tile", [
          {
            texture: { src: building.tileImage },
            x: point.x - w / 2 + (building.offsetX ?? 0) * boxSize,
            y: point.y - h / 2 + (building.offsetY ?? 0) * boxSize,
            width: w,
            height: h,
            rotation: 0,
            locked: false
          }
        ]);
        if (tile) tileIds.push(tile.id);
        placed = true;
      } catch (err) {
        console.error("PF2e Revamped Kingdoms | Scatter tile placement failed", err);
        placed = true;
      }
    }
  }
  return tileIds;
}

/** Puts a district's picture on the map. Returns the new tiles' ids. */
export async function placeTiles(building, offset, scene = kingdomScene()) {
  if (!building?.tileImage || !scene) return [];
  try {
    return building.placementMode === "scatter" ? await placeScatterBuilding(building, offset, scene) : await placeSingleBuilding(building, offset, scene);
  } catch (err) {
    console.error("PF2e Revamped Kingdoms | Failed to place building tile(s)", err);
    return [];
  }
}

export async function removeTiles(ids, scene = kingdomScene()) {
  const there = (ids ?? []).filter((id) => scene?.tiles?.has?.(id) ?? true);
  if (!there.length || !scene) return;
  try {
    await scene.deleteEmbeddedDocuments("Tile", there);
  } catch (err) {
    console.warn("PF2e Revamped Kingdoms | Couldn't delete tile(s) \u2014 they may already be gone", err);
  }
}

/* ------------------------------------------------------------------ */
/* Transformations: turning a finished district into another one         */
/* ------------------------------------------------------------------ */

/** Returns every transformation whose fromBuildingId matches the given
 *  building AND that isn't locked behind an as-yet-unlocked research
 *  node (transformations with no researchLocked flag are always
 *  available, same "no lock = on" default buildings already use). */
export function availableTransformationsFor(buildingId) {
  return getTransformations().filter(
    (t) => t.fromBuildingId === buildingId && (!t.researchLocked || isTransformationResearchUnlocked(t.id))
  );
}

/** Called from Finish Turn (via the module API, same reason every other
 *  cross-file hex action already goes through it — see main.js/kingdom.js
 *  for why a direct import would cycle). Ticks down every placed
 *  building's transformTurnsRemaining and, for any that just hit 0,
 *  actually performs the swap: delete the old tile(s), place the TO
 *  building's tile(s) via the same placement logic Build a District and
 *  Move a District already use, and update the record's buildingId.
 *  Kept as its own exported function (rather than folded into the
 *  turnsRemaining loop in kingdom.js) so the tile-placement logic that
 *  only exists in this file doesn't need to move or be duplicated. */
export async function completeDueTransformations({ onlyReady = false } = {}) {
  const placed = getPlacedBuildings();
  const pending = placed.filter((p) => p.pendingTransformationId);
  if (!pending.length) return [];

  const transformations = getTransformations();
  const buildings = getBuildings();
  const completed = [];

  for (const record of pending) {
    if (!onlyReady && (record.transformTurnsRemaining ?? 0) > 0) {
      record.transformTurnsRemaining -= 1;
    }
    if ((record.transformTurnsRemaining ?? 0) > 0) continue;

    const transformation = transformations.find((t) => t.id === record.pendingTransformationId);
    const toBuilding = buildings.find((b) => b.id === transformation?.toBuildingId);
    if (!transformation || !toBuilding) {
      // The transformation or its target building was deleted out from
      // under an in-progress one — clear the pending state rather than
      // leaving it stuck forever with nothing to complete into.
      console.warn("PF2e Revamped Kingdoms | A pending transformation's definition or target building no longer exists — clearing it", record);
      delete record.pendingTransformationId;
      delete record.transformTurnsRemaining;
      continue;
    }

    const scene = kingdomScene();
    await removeTiles(record.tileIds, scene);
    const newTileIds = await placeTiles(toBuilding, { i: record.i, j: record.j }, scene);

    record.buildingId = toBuilding.id;
    record.tileIds = newTileIds;
    delete record.pendingTransformationId;
    delete record.transformTurnsRemaining;
    completed.push({ name: transformation.name, key: record.key });
  }

  await setPlacedBuildings(placed);
  return completed;
}

/* ------------------------------------------------------------------ */
/* GM tidying                                                             */
/* ------------------------------------------------------------------ */

/** GM cleanup utility: sets locked:false on every tile in the current
 *  scene, in case anything got left locked (from a manual edit, an
 *  older version of this module, or otherwise) and can't be selected
 *  to delete normally. Non-destructive — just unlocks. */
export async function unlockAllTiles() {
  if (!requireGM("unlock tiles")) return;
  if (!canvas?.scene) {
    ui.notifications.warn("No active scene.");
    return;
  }
  const updates = canvas.scene.tiles.map((t) => ({ _id: t.id, locked: false }));
  if (!updates.length) {
    ui.notifications.info("No tiles on this scene.");
    return;
  }
  await canvas.scene.updateEmbeddedDocuments("Tile", updates);
  ui.notifications.info(`Unlocked ${updates.length} tile(s) — you can now select and delete any of them normally.`);
}

/** Re-runs the current (correct) sizing/centering math against every
 *  already-placed single-mode district tile on this scene. Useful after
 *  a sizing fix like this one, since fixing the code doesn't retroactively
 *  fix tiles that were placed by an earlier, buggier version. Leaves
 *  scatter-mode tiles alone since those are meant to be scattered, not
 *  centered on the hex. */
export async function recenterAllDistrictTiles() {
  if (!requireGM("recenter district tiles")) return;
  if (!canvas?.scene) {
    ui.notifications.warn("No active scene.");
    return;
  }

  const placed = getPlacedBuildings();
  const buildings = getBuildings();
  const updates = [];

  const tilesHere = canvas.scene.tiles;
  for (const record of placed) {
    if (!onThisScene(record)) continue;
    const building = buildings.find((b) => b.id === record.buildingId);
    if (!building?.tileImage || building.placementMode === "scatter") continue;
    if (!record.tileIds?.length) continue;

    let rect;
    try {
      rect = await singleTileRect(building, { i: record.i, j: record.j }, canvas.scene);
    } catch {
      continue;
    }

    for (const tileId of record.tileIds) {
      if (!tilesHere.has(tileId)) continue; // removed by hand on the canvas
      // "texture.src" included so this also picks up an image change made
      // in Kingdom Configuration — a building's own definition changing
      // doesn't retroactively touch tiles already placed on the canvas,
      // since each Tile document is its own independent snapshot from
      // whenever it was placed. This utility is the fix for that: run it
      // after editing a building's art to push the update to everything
      // already built.
      updates.push({ _id: tileId, ...rect, "texture.src": building.tileImage });
    }
  }

  if (!updates.length) {
    ui.notifications.info("No single-mode district tiles found to recenter.");
    return;
  }

  try {
    await canvas.scene.updateEmbeddedDocuments("Tile", updates);
    ui.notifications.info(`Recentered ${updates.length} tile(s).`);
  } catch (err) {
    console.error("PF2e Revamped Kingdoms | Failed to recenter tiles", err);
    ui.notifications.error("Couldn't recenter tiles — see the console for details.");
  }
}

/* ------------------------------------------------------------------ */
/* Hover tooltips on the map                                              */
/* ------------------------------------------------------------------ */



/* Tooltips used to work only on a scene named exactly "The Stolen Lands".
   They now also switch on for any scene the kingdom has claimed hexes or
   districts on, so renaming or copying the map doesn't silently turn them
   off. Worked out once per scene change (and after claims change) rather
   than on every mouse movement. */
let tooltipSceneActive = false;

function updateTooltipScene() {
  const scene = canvas?.scene;
  if (!scene) {
    tooltipSceneActive = false;
    return;
  }
  const mine = (rec) => rec.sceneId === scene.id;
  tooltipSceneActive =
    scene.name === KINGDOM_SCENE_NAME || getClaimedHexes().some(mine) || getPlacedBuildings().some(mine);
}

function isTooltipScene() {
  return tooltipSceneActive;
}

function setTooltipsEnabled(value) {
  tooltipsEnabled = !!value;
  try {
    game.settings.set(MODULE_ID, "tooltipsEnabled", tooltipsEnabled);
  } catch {
    // remembering the choice is a nicety; the toggle still works without it
  }
  if (!tooltipsEnabled) {
    currentHoverKey = null;
    hideTooltip();
    hideHexOutline();
  }
}

let mapBusy = false;
/** Out of the way while someone is choosing a hex. */
export function pauseTooltips(on) {
  mapBusy = !!on;
  if (!on) return;
  currentHoverKey = null;
  hideTooltip();
  hideHexOutline();
}

let tooltipEl = null;
let tooltipMoveHandler = null;
let currentHoverKey = null;
let currentHexOutlineKey = null;
let canvasPointerMoveHandler = null;
let wiredView = null;
let tooltipsEnabled = true;
let hexOutlineGraphics = null;

function ensureTooltipEl() {
  if (tooltipEl) return tooltipEl;
  tooltipEl = document.createElement("div");
  tooltipEl.className = "pf2e-rk-tile-tooltip";
  tooltipEl.style.display = "none";
  document.body.appendChild(tooltipEl);
  return tooltipEl;
}

const HOURGLASS = "M8.69 1.8v3.89h31.1v-3.89H8.69zM11.2 7.44V40.64h2.09V7.44H11.2zm4.37 0c.3 4.06 1.25 7.69 2.6 10.4 1.66 3.31 3.83 5.13 6.01 5.13 2.18 0 4.34 -1.82 6 -5.13 1.36 -2.71 2.3 -6.34 2.6 -10.4H15.57zm19.61 0V40.64h2.09V7.44h-2.09zm-11 17.36c-2.18 0 -4.35 1.82 -6.01 5.13 -1.39 2.78 -2.35 6.52 -2.63 10.71H32.81c-.27 -4.19 -1.24 -7.93 -2.63 -10.71 -1.66 -3.31 -3.83 -5.13 -6 -5.13zM8.69 42.4v3.89h31.1V42.4H8.69z";
const LENS = "M31.29 1.89c-3.75 0 -7.5 1.43 -10.35 4.28 -5.5 5.5 -5.7 14.32 -.6 20.06l-1.48 1.48 1.24 1.24 1.48 -1.48c5.74 5.1 14.56 4.9 20.06 -.6 5.71 -5.71 5.71 -14.99 0 -20.7C38.79 3.32 35.04 1.89 31.29 1.89zm0 1.74c3.3 0 6.59 1.26 9.11 3.78 5.04 5.04 5.04 13.18 0 18.22 -4.83 4.83 -12.51 5.03 -17.58 .6l.02 -.02c-.22 -.19 -.44 -.39 -.65 -.6 -.21 -.21 -.4 -.42 -.59 -.64l-.02 .02c-4.43 -5.07 -4.23 -12.75 .6 -17.58C24.7 4.89 28 3.63 31.29 3.63zm0 1.76c-2.84 0 -5.68 1.09 -7.86 3.26 -4.35 4.35 -4.35 11.37 0 15.71 .95 .95 2.03 1.69 3.18 2.23 -2.34 -1.79 -3.84 -4.61 -3.84 -7.78 0 -1.44 .31 -2.8 .86 -4.03 -.39 1.92 .04 3.83 1.36 5.15 2.3 2.3 6.44 1.9 9.25 -.9 2.8 -2.8 3.2 -6.94 .9 -9.25 -.22 -.22 -.46 -.42 -.72 -.59 4.23 .81 7.5 4.34 7.9 8.71 .42 -3.29 -.64 -6.72 -3.17 -9.25 -2.17 -2.17 -5.01 -3.26 -7.85 -3.26zM16.59 27.91L3.95 40.55l3.24 3.24L19.83 31.15l-3.24 -3.24zM3.75 42.83L2.25 44.32 3.49 45.56l1.5 -1.5L3.75 42.83z";
const mark = (d) => `<svg aria-hidden="true" viewBox="0 0 48 48"><path fill="currentColor" d="${d}"/></svg>`;

function showTooltipContent(html) {
  const el = ensureTooltipEl();
  // the outside carries the shadow, the inside is the cloth
  el.innerHTML = `<div class="pf2e-rk-tile-tooltip__cloth">${html}</div>`;
  el.style.display = "block";

  if (tooltipMoveHandler) document.removeEventListener("pointermove", tooltipMoveHandler);
  tooltipMoveHandler = (event) => {
    // beside the mouse, on whichever side there's room for it
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const x = event.clientX + 18 + w > window.innerWidth - 8 ? event.clientX - 18 - w : event.clientX + 18;
    el.style.left = `${Math.max(8, x)}px`;
    el.style.top = `${Math.max(8, Math.min(event.clientY + 18, window.innerHeight - 8 - h))}px`;
  };
  document.addEventListener("pointermove", tooltipMoveHandler);
}

function showBuildingTooltip(building, record) {
  const level = record?.level ?? 1;
  const isStore = building.id === "build-a-store";
  const unavailableTurns = record?.unavailableTurns ?? 0;
  const turnsRemaining = record?.turnsRemaining ?? 0;
  const capacity = building.storageCapacity ?? 0;
  const stored = record?.storedKw ?? 0;
  showTooltipContent(`
    ${building.tileImage ? `<div class="pf2e-rk-tile-tooltip__img"><img src="${escapeHTML(building.tileImage)}" alt=""></div>` : ""}
    <div class="pf2e-rk-tile-tooltip__body">
      <h4>${escapeHTML(building.name)}${level > 1 ? ` <span class="pf2e-rk-tile-tooltip__level">Level ${level}</span>` : ""}</h4>
      ${building.traits?.length ? `<p class="pf2e-rk-tile-tooltip__traits">${escapeHTML(building.traits.join(", "))}</p>` : ""}
      ${isStore ? `<p class="pf2e-rk-tile-tooltip__traits">Trades items up to party level + ${level}</p>` : ""}
      ${capacity > 0 ? `<p class="pf2e-rk-tile-tooltip__traits">Storage: ${stored}/${capacity} KW${stored >= capacity ? " (full — earning its bonus)" : ""}</p>` : ""}
      ${turnsRemaining > 0 ? `<p class="pf2e-rk-tile-tooltip__unavailable">${mark(HOURGLASS)}Under construction — ${turnsRemaining} more kingdom turn(s)</p>` : ""}
      ${unavailableTurns > 0 ? `<p class="pf2e-rk-tile-tooltip__unavailable">${mark(HOURGLASS)}Unavailable for ${unavailableTurns} more kingdom turn(s)</p>` : ""}
      <div class="pf2e-rk-tile-tooltip__effect">${building.effect ?? ""}</div>
    </div>`);
  // a very small picture is never blown up past twice its size
  const img = tooltipEl.querySelector("img");
  const fit = () => (img.style.maxHeight = `${Math.min(118, img.naturalHeight * 2 || 118)}px`);
  if (img?.complete) fit();
  else img?.addEventListener("load", fit);
}

function showReconTooltip() {
  showTooltipContent(`
    <div class="pf2e-rk-tile-tooltip__body">
      <div class="pf2e-rk-tile-tooltip__mark">${mark(LENS)}</div>
      <h4>Reconnoitered</h4>
      <div class="pf2e-rk-tile-tooltip__effect"><p>Claiming this hex will be free, once.</p></div>
    </div>`);
}

function hideTooltip() {
  if (!tooltipEl) return;
  tooltipEl.style.display = "none";
  if (tooltipMoveHandler) {
    document.removeEventListener("pointermove", tooltipMoveHandler);
    tooltipMoveHandler = null;
  }
}

/** Whole-hex hit test: is there a placed building tracked on this exact
 *  hex? Uses the SAME hex key format (`i,j`) every other part of this
 *  module already stores placements/claims under, so this is a direct
 *  lookup, not bounding-box math. */
function findBuildingAtHexKey(key) {
  const record = getPlacedBuildings().find((p) => p.key === key && onThisScene(p));
  if (!record) return null;
  const building = getBuildings().find((b) => b.id === record.buildingId);
  return building ? { building, record } : null;
}

function isHexReconnoitered(key) {
  return getReconnoiteredHexes().includes(key);
}

/** Converts a browser client-space point (event.clientX/Y) to world/
 *  canvas coordinates by inverting canvas.stage's own transform matrix
 *  directly — plain PIXI math, no Foundry API involved. Confirmed
 *  working against a live canvas (see session notes). */
function clientPointToWorld(clientX, clientY) {
  const view = canvas.app?.view;
  const stage = canvas.stage;
  if (!view || !stage) return null;
  const rect = view.getBoundingClientRect();
  const t = stage.worldTransform;
  if (!t || !t.a || !t.d) return null;
  return {
    x: (clientX - rect.left - t.tx) / t.a,
    y: (clientY - rect.top - t.ty) / t.d
  };
}

/** The faint "what hex am I looking at" outline. Same PIXI.Graphics
 *  technique as pickHex()'s own hover preview below, just non-
 *  interactive and left up continuously instead of during a click-to-
 *  pick flow. */
function ensureHexOutlineGraphics() {
  if (hexOutlineGraphics && !hexOutlineGraphics.destroyed) return hexOutlineGraphics;
  hexOutlineGraphics = new PIXI.Graphics();
  hexOutlineGraphics.eventMode = "none";
  (canvas.interface ?? canvas.stage).addChild(hexOutlineGraphics);
  return hexOutlineGraphics;
}

function drawHexOutline(offset) {
  const g = ensureHexOutlineGraphics();
  g.clear();
  if (!offset) return;
  try {
    const corners = hexCorners(offset, canvas.scene);
    g.lineStyle(1.5, 0xe8b651, 0.45);
    g.moveTo(corners[0].x, corners[0].y);
    for (const c of corners.slice(1)) g.lineTo(c.x, c.y);
    g.closePath();
  } catch {
    // grid math failed for some reason — just skip drawing this frame
  }
}

function hideHexOutline() {
  if (hexOutlineGraphics && !hexOutlineGraphics.destroyed) hexOutlineGraphics.clear();
  currentHexOutlineKey = null;
}

function handleCanvasPointerMove(event) {
  if (!tooltipsEnabled || mapBusy || !isTooltipScene()) return;

  const point = clientPointToWorld(event.clientX, event.clientY);
  if (!point) return;

  let offset = null;
  try {
    offset = canvas.grid.getOffset(point);
  } catch {
    offset = null;
  }
  const key = offset ? hexKey(offset) : null;

  // Real performance fix, not a style tweak: this handler runs on every
  // single pointermove over the canvas — dozens to hundreds of times a
  // second while the mouse is simply moving, completely unthrottled.
  // findBuildingAtHexKey() below calls getPlacedBuildings() AND
  // getBuildings(), and both of those deep-clone a full settings array
  // on every call (see data.js) — that was happening on every one of
  // those pointermove events regardless of whether the cursor had even
  // left the hex it was already over, which is exactly the kind of
  // repeated main-thread work that shows up as sporadic lag while
  // moving the mouse around the map, worse on slower CPUs. Bailing out
  // here the instant the hovered hex key hasn't changed means the
  // expensive lookups below only ever run once per hex the cursor
  // actually enters, not once per pixel it crosses.
  if (key === currentHexOutlineKey) return;
  currentHexOutlineKey = key;
  drawHexOutline(offset);

  if (!key) {
    if (currentHoverKey !== null) {
      currentHoverKey = null;
      hideTooltip();
    }
    return;
  }

  const buildingHit = findBuildingAtHexKey(key);
  if (buildingHit) {
    const hoverKey = `building:${key}`;
    if (currentHoverKey !== hoverKey) {
      currentHoverKey = hoverKey;
      showBuildingTooltip(buildingHit.building, buildingHit.record);
    }
    return;
  }

  if (isHexReconnoitered(key)) {
    const hoverKey = `recon:${key}`;
    if (currentHoverKey !== hoverKey) {
      currentHoverKey = hoverKey;
      showReconTooltip();
    }
    return;
  }

  if (currentHoverKey !== null) {
    currentHoverKey = null;
    hideTooltip();
  }
}

function wireCanvasHover() {
  const view = canvas?.app?.view;
  if (!view) {
    console.warn("PF2e Revamped Kingdoms | Tooltip setup: canvas.app.view isn't available yet — hover tooltips can't attach.");
    return;
  }
  if (wiredView === view) return; // already wired for this scene's canvas element

  if (wiredView && canvasPointerMoveHandler) {
    wiredView.removeEventListener("pointermove", canvasPointerMoveHandler);
  }

  currentHoverKey = null;
  hideTooltip();
  hideHexOutline();

  canvasPointerMoveHandler = handleCanvasPointerMove;
  view.addEventListener("pointermove", canvasPointerMoveHandler);
  view.addEventListener("pointerleave", () => {
    currentHoverKey = null;
    hideTooltip();
    hideHexOutline();
  });
  wiredView = view;

  console.log(
    `PF2e Revamped Kingdoms | Tooltip hover listener attached. Scene: "${canvas.scene?.name}" (active: ${isTooltipScene()}). Tracked tiles: ${canvas.scene?.tiles?.size ?? 0}.`
  );
}

/* ------------------------------------------------------------------ */
/* The Kingdom menu in Foundry's left-hand controls                     */
/* A gold castle at the top of the column. Clicking it opens its own    */
/* small menu, the same way Tokens or Tiles do, with two bronze buttons: */
/* open the Kingdom window, and switch the map tooltips on or off.       */
/* ------------------------------------------------------------------ */

export const KINGDOM_CONTROL = "pf2e-rk-kingdom";
const OPEN_TOOL = "pf2e-rk-open";
const TOOLTIP_TOOL = "pf2e-rk-tooltips";

function readTooltipSetting() {
  try {
    return game.settings.get(MODULE_ID, "tooltipsEnabled") ?? true;
  } catch {
    return tooltipsEnabled;
  }
}

/** The castle (and its tools) only show on the kingdom map itself. */
function onKingdomMap() {
  return canvas?.scene?.name === KINGDOM_SCENE_NAME;
}

function addKingdomControls(controls) {
  tooltipsEnabled = readTooltipSetting();
  try {
    if (Array.isArray(controls)) {
      if (!onKingdomMap()) return;
      // Foundry 12 only: a new group there needs a canvas layer of its
      // own, so the two buttons sit in the token tools instead.
      const tokens = controls.find((c) => c.name === "token");
      tokens?.tools?.push(
        { name: OPEN_TOOL, title: "Open Kingdom Management", icon: "fas fa-book-open", button: true, onClick: () => openOrFocusKingdomApp() },
        { name: TOOLTIP_TOOL, title: "Kingdom building tooltips on the map", icon: "fas fa-info-circle", toggle: true, active: tooltipsEnabled, onClick: (active) => setTooltipsEnabled(active) }
      );
      return;
    }
    controls[KINGDOM_CONTROL] = {
      name: KINGDOM_CONTROL,
      title: "Kingdom",
      icon: "fa-solid fa-chess-rook",
      order: -1, // above Tokens, at the very top of the column
      visible: onKingdomMap(),
      tools: {
        [OPEN_TOOL]: {
          name: OPEN_TOOL,
          title: "Open Kingdom Management",
          icon: "fa-solid fa-book-open",
          order: 0,
          button: true,
          onChange: () => openOrFocusKingdomApp()
        },
        [TOOLTIP_TOOL]: {
          name: TOOLTIP_TOOL,
          title: "Kingdom building tooltips on the map",
          icon: "fa-solid fa-circle-info",
          order: 1,
          toggle: true,
          active: tooltipsEnabled,
          onChange: (_event, active) => setTooltipsEnabled(active)
        }
      }
    };
  } catch (err) {
    console.warn("PF2e Revamped Kingdoms | Couldn't add the Kingdom controls", err);
  }
}

/** Called from main.js during init, so the castle is there from the very
 *  first time Foundry builds its controls. */
export function registerKingdomControls() {
  Hooks.on("getSceneControlButtons", addKingdomControls);

  // Rebuild the controls when the scene changes (or is renamed), so the
  // castle appears on The Stolen Lands and disappears everywhere else.
  const refresh = () => refreshKingdomControls();
  Hooks.on("canvasReady", refresh);
  Hooks.on("updateScene", (scene, changes) => {
    if ("name" in (changes ?? {}) && scene.id === canvas?.scene?.id) refresh();
  });

  // Sitting at the top shouldn't make the castle the menu people land in
  // when the world loads; if Foundry picks it on its own, step back to
  // Tokens once. Clicking the castle yourself works as normal afterwards.
  let firstRender = true;
  Hooks.on("renderSceneControls", (app) => {
    if (!firstRender) return;
    firstRender = false;
    const current = app?.control?.name ?? app?.activeControl;
    if (current === KINGDOM_CONTROL) app.activate?.({ control: "tokens" });
  });
}

function refreshKingdomControls() {
  const controls = ui?.controls;
  if (!controls) return;
  try {
    const current = controls.control?.name ?? controls.activeControl;
    if (!onKingdomMap() && current === KINGDOM_CONTROL) controls.activate?.({ control: "tokens" });
    if ((game.release?.generation ?? 12) >= 13) controls.render({ reset: true });
    else controls.initialize?.();
  } catch (err) {
    console.warn("PF2e Revamped Kingdoms | Couldn't refresh the scene controls", err);
  }
}

/** Called once from main.js when the game is ready. */
export function initHoverTooltips() {
  tooltipsEnabled = readTooltipSetting();

  const onCanvasReady = () => {
    updateTooltipScene();
    wireCanvasHover();
  };

  Hooks.on("canvasReady", onCanvasReady);
  if (canvas?.ready) onCanvasReady();
}
