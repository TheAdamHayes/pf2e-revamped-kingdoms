/* Starting and finishing the tutorial. Runs on the GM's computer only. */
import * as D from "./data.js";
import { lesson, setTutorial, tutorialState } from "./tutorial.js";
import { request, defineOp } from "./ops.js";
import { announce } from "./map-ops.js";
import { startNewBaseline } from "./turn-report.js";
import { kingdomScene, hexesRound, offsetOf, onThisScene } from "./land.js";
import { isHexMostlyWater, refreshOverlays, refreshReconMarkers, removeTiles } from "./hexes.js";

const api = () => game.modules.get(D.MODULE_ID)?.api;
const tilesOf = (placed) => placed.flatMap((p) => p.tileIds ?? []);

/** Hides or shows the pictures of districts that were here before. */
async function showTiles(ids, hidden) {
  for (const scene of game.scenes ?? []) {
    const mine = ids.filter((id) => scene.tiles?.has?.(id));
    if (mine.length) await scene.updateEmbeddedDocuments("Tile", mine.map((_id) => ({ _id, hidden })));
  }
}

/** A few hexes round the first one, so there's room to build. */
export async function settle(key, scene = kingdomScene()) {
  const claimed = D.getClaimedHexes();
  const have = new Set(claimed.filter((h) => onThisScene(h, scene)).map((h) => h.key));
  for (const k of [key, ...hexesRound(key, scene)]) {
    if (have.size >= 4) break;
    if (have.has(k) || (await isHexMostlyWater(offsetOf(k), scene))) continue;
    have.add(k);
    claimed.push({ key: k, ...offsetOf(k), sceneId: scene.id ?? null });
  }
  await D.setClaimedHexes(claimed);
}

/** Shows everyone the name they chose. It's saved when turn 1 begins, so
 *  stopping here leaves the kingdom as it was. */
defineOp("tutorial.name", "gm", async ({ name }) => announce({ type: "named", name }));

/** Puts the kingdom back to its first day, and remembers how it was. */
defineOp("tutorial.begin", "gm", async ({ jobs, name }) => {
  const scene = kingdomScene();
  const placed = D.getPlacedBuildings();
  const prior = D.getKingdomTurn() > 1 || placed.length > 0;
  const back = tutorialState().on ? tutorialState().back : api().getSnapshot();
  if (tutorialState().on) await clearDistricts();
  else await showTiles(tilesOf(placed), true);

  if (name) await D.setKingdomName(name);
  await D.setKingdomState({ kw: 10, kwDelta: 1 });
  await D.setKingdomTurn(1);
  await D.setPlacedBuildings([]);
  await D.setRoads([]);
  await D.setReconnoiteredHexes([]);
  await D.setHiddenHexes(D.getHiddenHexes().map((h) => ({ ...h, known: false, paid: false, fight: null })));
  await D.setFactions(D.getFactions().map((f) => ({ ...f, present: false, happiness: 0, tradeActive: false })));
  await D.setFactionTaxes({});
  await D.setAtWar(false);
  await D.setBonusActionSlots(0);
  await D.setResearchPoints(0);
  await D.setResearchGoal("");
  await D.setResearchNodes(D.getResearchNodes().map((n) => ({ ...n, unlocked: !n.prerequisites?.length && !Number(n.cost) })));
  await D.setMemories([]);
  await D.setPetitions([]);
  await D.setQueuedEvents([]);
  await D.setQuestlineProgress({});
  await D.setActiveEventId("");
  await D.setActiveEventPage(0);
  await D.setActiveEventChoice({});
  await D.setLastTurnReport({});
  await D.setResolveState({ entries: [], locked: false, resolving: false, step: 0 });
  await D.setDecideState({ seats: Object.fromEntries(Object.entries(jobs).map(([id, user]) => [id, { user, picks: [], sealed: false }])), ops: [] });
  await setTutorial({ on: true, jobs, back, prior: tutorialState().on ? tutorialState().prior : prior });
  await startNewBaseline();
  await refreshOverlays(scene);
  await refreshReconMarkers(scene);
});

async function clearDistricts() {
  const ids = tilesOf(D.getPlacedBuildings());
  for (const scene of game.scenes ?? []) {
    const mine = ids.filter((id) => scene.tiles?.has?.(id));
    if (mine.length) await removeTiles(mine, scene);
  }
}

/** Keep what was built, or go back to how things were before. Anything the
 *  GM wrote in Kingdom Configuration meanwhile is kept either way. */
defineOp("tutorial.end", "gm", async ({ keep }) => {
  const t = tutorialState();
  if (!t.on) return;
  if (keep && !t.prior) return void (await setTutorial({}));
  await clearDistricts();
  const back = t.back;
  const was = new Map((back?.factions?.list ?? []).map((f) => [f.id, f]));
  const known = new Map((back?.research?.nodes ?? []).map((n) => [n.id, n.unlocked]));
  await setTutorial({});
  await api().restoreBackup({
    ...back,
    leadership: null,
    universalActions: null,
    buildings: null,
    transformations: null,
    events: { ...back.events, definitions: null },
    factions: { ...back.factions, list: D.getFactions().map((f) => (was.has(f.id) ? { ...f, present: was.get(f.id).present, happiness: was.get(f.id).happiness, tradeActive: was.get(f.id).tradeActive } : f)) },
    map: { ...back.map, hiddenKinds: null },
    research: { ...back.research, regions: null, nodes: D.getResearchNodes().map((n) => ({ ...n, unlocked: known.get(n.id) ?? n.unlocked })) }
  });
  await D.setLastTurnReport({});
  await D.setDecideState({ ...back.kingdom.decide });
  await startNewBaseline();
  await showTiles(tilesOf(back.map?.placedBuildings ?? []), false);
  await refreshOverlays();
  await refreshReconMarkers();
});

export const beginTutorial = (jobs, name) => request("tutorial.begin", { jobs, name });
export const showName = (name) => request("tutorial.name", { name });
export const endTutorial = (keep) => request("tutorial.end", { keep });
export { lesson };
