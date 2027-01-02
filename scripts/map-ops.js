/* ------------------------------------------------------------------ */
/* What can be done on the map: whether a hex can be picked, what it     */
/* costs, and the change itself. The same checks run on the screen of    */
/* whoever is choosing and again on the GM's computer before saving.     */
/* ------------------------------------------------------------------ */
import { jobKey, lesson } from "./tutorial.js";
import {
  MODULE_ID,
  escapeHTML,
  getBuildings,
  getClaimedHexes,
  setClaimedHexes,
  getPlacedBuildings,
  setPlacedBuildings,
  getFactions,
  setFactions,
  getKingdomState,
  setKingdomState,
  getReconnoiteredHexes,
  setReconnoiteredHexes,
  getResearchPoints,
  setResearchPoints,
  getResolveState,
  setResolveState,
  getBonusActionSlots,
  setBonusActionSlots,
  getRoads,
  setRoads,
  getHiddenHexes,
  setHiddenHexes,
  getHiddenKinds,
  isBuildingResearchUnlocked
} from "./data.js";
import { clampHappiness } from "./factions.js";
import { halfPrice, halfPriceEligible, halfPriceOffer, markDealUsed } from "./merchant-credit.js";
import { defineOp, kindOf, markResolved, postEffect, Refused, say } from "./ops.js";
import { meetsFaction, ownerOf } from "./ui/panes-part.js";
import { availableTransformationsFor, completeDueTransformations, isHexMostlyWater, placeTiles, refreshOverlays, refreshReconMarkers, removeTiles } from "./hexes.js";
import { hexesRound, kingdomScene, offsetOf, onThisScene } from "./land.js";

export const MAX_SCOUTED = 3;
const STORE = "build-a-store";

/** Everything the map needs to know, read once. */
export function readMap(scene = kingdomScene()) {
  const here = (r) => onThisScene(r, scene);
  const claimed = getClaimedHexes().filter(here);
  const defs = new Map(getBuildings().map((b) => [b.id, b]));
  const placed = getPlacedBuildings().filter((p) => here(p) && p.buildingId !== "road");
  const kinds = new Map(getHiddenKinds().map((k) => [k.id, k]));
  return {
    scene,
    own: new Set(claimed.map((h) => h.key)),
    claims: getClaimedHexes().length,
    at: new Map(placed.map((p) => [p.key, p])),
    defs,
    roads: getRoads().filter(here).map((r) => r.key),
    scouted: new Set(getReconnoiteredHexes()),
    hidden: new Map(getHiddenHexes().filter((h) => here(h) && kinds.has(h.kind)).map((h) => [h.key, { ...h, thing: kinds.get(h.kind) }])),
    factions: getFactions(),
    kw: getKingdomState().kw
  };
}

const copies = (M, id) => [...M.at.values()].filter((p) => p.buildingId === id).length;
export const buildCost = (M, b) => (b.cost ?? 0) + copies(M, b.id) * (b.escalationPerCopy ?? 0);
/** Districts that could go up right now, wherever there's room. */
export const buildable = (M) => [...M.defs.values()].filter((b) => b.id !== "road" && (!b.requiresFactionId || M.factions.some((f) => f.id === b.requiresFactionId && f.present)) && (!b.researchLocked || isBuildingResearchUnlocked(b.id)));

/** Why this hex can't be picked, or "" when it can. */
export function whyNot(job, key, M, o = {}) {
  const b = M.at.get(key);
  if (job === "claim" || job === "explore") {
    if (M.own.has(key)) return "This hex is already yours";
    if (M.own.size && !hexesRound(key, M.scene).some((n) => M.own.has(n))) return "Not next to your land";
    if (job === "explore" && (M.scouted.has(key) || M.hidden.get(key)?.known)) return "You already know this hex";
    return "";
  }
  if (job === "unclaim") return !M.own.has(key) ? "This hex is not claimed!" : b ? "There's already a district here" : "";
  if (job === "road") return !M.own.has(key) ? "Claim this hex first" : M.roads.includes(key) && !(o.laid ?? []).includes(key) ? "There's already a road here!" : "";
  if (job === "build") return !M.own.has(key) ? "Claim this hex first" : b ? "There's already a district here" : "";
  if (!b) return "There's no district here";
  const def = M.defs.get(b.buildingId);
  if (job === "bank") return def?.storageCapacity ? "" : "There's no district here";
  if (job === "destroy") return "";
  if (job === "expedite") return (b.turnsRemaining ?? 0) > 0 ? "" : "This is already finished";
  if ((b.turnsRemaining ?? 0) > 0 || b.pendingTransformationId) return "Still being built";
  if (job === "transform") return availableTransformationsFor(b.buildingId).length ? "" : "Nothing to turn this into yet";
  if (job === "store") return b.buildingId !== STORE ? "There's no district here" : (b.unavailableTurns ?? 0) > 0 ? "Closed this turn and next." : "";
  if (job === "move") return o.first === key ? "Pick a different district" : "";
  return "";
}

/** What picking this hex would cost, or null when it's free to look. */
export function priceOf(job, key, M, o = {}) {
  const b = M.at.get(key);
  const def = b && M.defs.get(b.buildingId);
  const raw = {
    claim: () => (M.scouted.has(key) ? 0 : 1 + Math.floor(M.claims / 3)),
    road: () => ((o.laid ?? []).includes(key) ? null : 1),
    build: () => (o.building ? buildCost(M, o.building) : null),
    expedite: () => 2,
    store: () => 3,
    upgrade: () => def?.cost ?? 0,
    transform: () => (availableTransformationsFor(b.buildingId).find((t) => t.id === o.into) ?? availableTransformationsFor(b.buildingId)[0])?.kwCost ?? 0,
    move: () => (o.first ? Math.min(def?.cost ?? 0, M.defs.get(M.at.get(o.first)?.buildingId)?.cost ?? 0) : null)
  }[job]?.();
  if (raw === null || raw === undefined) return null;
  if (o.free) return 0;
  return Math.max(0, raw - (Number(o.discount) || 0));
}

/** Whether a job on the map has anywhere to be done right now: "" when it
 *  has, "kw" when it's only the price, "none" when there's nowhere. */
export function mapTrouble(job, entry = null) {
  const M = readMap();
  if (!M.scene) return "";
  if (job === "explore" && M.scouted.size >= MAX_SCOUTED) return "none";
  const places = ["claim", "explore"].includes(job) ? [...new Set([...M.own].flatMap((k) => hexesRound(k, M.scene)))] : job === "build" ? [...M.own] : [...M.at.keys()];
  const fits = places.filter((k) => !whyNot(job, k, M));
  const lots = job === "build" ? buildable(M).filter((b) => meetsFaction(b, M.factions)) : [null];
  if (!fits.length || !lots.length || (job === "move" && fits.length < 2)) return "none";
  const o = { discount: entry?.discount };
  return lots.some((building) => fits.some((k) => (priceOf(job, k, M, { ...o, building }) ?? 0) <= M.kw)) ? "" : "kw";
}

/* ------------------------------------------------------------------ */
/* Making the change                                                    */
/* ------------------------------------------------------------------ */

const refuse = (words) => {
  throw new Refused(words);
};

/** Tells every screen that something happened worth showing. */
export function announce(news) {
  const full = { id: foundry.utils.randomID(), ...news };
  game.socket.emit(`module.${MODULE_ID}`, { action: "news", news: full });
  Hooks.callAll("rkNews", full);
}

async function pay(cost) {
  if (!cost) return;
  const state = getKingdomState();
  if (state.kw < cost) refuse("Not enough KW");
  state.kw -= cost;
  await setKingdomState(state);
}

/** Every map change shares this start: check the hex, then pay. A GM
 *  using GM Tools has no action behind it, and can skip the cost. */
function begin(job, { key, free }, { entry, user }, o = {}) {
  if (!entry && !user.isGM) refuse("");
  if (entry?.resolved && job !== "road") refuse("");
  const scene = kingdomScene();
  if (!scene) refuse("Open a scene with a grid first.");
  const M = readMap(scene);
  const why = whyNot(job, key, M, o);
  if (why) refuse(why);
  const cost = priceOf(job, key, M, { ...o, free: !!free && user.isGM && !entry, discount: entry?.discount });
  if ((cost ?? 0) > M.kw) refuse("Not enough KW");
  return { M, scene, cost: cost ?? 0, offset: offsetOf(key) };
}

const mapOp = (name, run) => defineOp(`map.${name}`, "map", run);

/** Gives out what was found. Anything that pays every turn is counted at
 *  the end of the turn instead. */
async function reward(thing) {
  if (!thing || thing.does === "fight" || thing.eachTurn) return;
  const by = Number(thing.amount) || 0;
  if (thing.does === "kw") {
    const s = getKingdomState();
    s.kw += by;
    await setKingdomState(s);
  } else if (thing.does === "rp") await setResearchPoints(Math.max(0, getResearchPoints() + by));
  else if (thing.does?.startsWith("faction:")) {
    const all = getFactions();
    const f = all.find((x) => x.id === thing.does.slice(8));
    if (f?.present) {
      f.happiness = clampHappiness(f, (f.happiness ?? 0) + by);
      await setFactions(all);
    }
  }
}

async function take(key, scene) {
  const claimed = getClaimedHexes();
  claimed.push({ key, ...offsetOf(key), sceneId: scene.id ?? null });
  await setClaimedHexes(claimed);
  const scouted = getReconnoiteredHexes();
  if (scouted.includes(key)) {
    await setReconnoiteredHexes(scouted.filter((k) => k !== key));
    await refreshReconMarkers(scene);
  }
  await refreshOverlays(scene);
}

mapOp("claim", async (args, ctx) => {
  const { key } = args;
  const { M, scene, cost } = begin("claim", args, ctx);
  await pay(cost);
  const found = M.hidden.get(key);
  const thing = found?.thing;
  // a fight has to be won before the hex is yours
  if (thing?.does === "fight") {
    const all = getHiddenHexes();
    const h = all.find((x) => x.key === key && onThisScene(x, scene));
    Object.assign(h, { known: true, fight: ctx.entry?.id ?? "gm" });
    await setHiddenHexes(all);
    announce({ type: "claim", key, kind: thing.id, fight: true, by: ctx.user.id });
    return;
  }
  await take(key, scene);
  if (thing) {
    if (!found.known) await reward(thing);
    else if (!found.paid) await reward(thing);
    const all = getHiddenHexes();
    const h = all.find((x) => x.key === key && onThisScene(x, scene));
    Object.assign(h, { known: true, paid: true });
    await setHiddenHexes(all);
  }
  await markResolved(ctx.entry?.id);
  announce({ type: "claim", key, kind: thing?.id ?? null, by: ctx.user.id });
});

mapOp("fight", async ({ key, won }, { entry, user }) => {
  const scene = kingdomScene();
  const all = getHiddenHexes();
  const h = all.find((x) => x.key === key && x.fight && onThisScene(x, scene));
  if (!h || (!user.isGM && h.fight !== entry?.id)) return;
  const id = h.fight;
  if (won) {
    await setHiddenHexes(all.filter((x) => x !== h));
    await take(key, scene);
  } else {
    h.fight = null;
    await setHiddenHexes(all);
  }
  await markResolved(id);
  announce({ type: won ? "won" : "lost", key, by: user.id });
});

mapOp("explore", async (args, ctx) => {
  const { key } = args;
  const scouted = getReconnoiteredHexes();
  const { M, scene } = begin("explore", args, ctx);
  // the General only goes looking for a fight; the Warden marks the hex too
  const advance = !!ctx.entry && kindOf(ctx.entry) === "advance";
  if (!advance && scouted.length >= MAX_SCOUTED) refuse(`Already have ${MAX_SCOUTED} hexes marked Reconnoitered \u2014 claim one of them before marking another.`);
  if (!advance) await setReconnoiteredHexes([...scouted, key]);
  // the tutorial makes sure the first trip finds something to come back for
  const want = lesson() === 1 && ctx.entry ? { general: "ambush", warden: "mine" }[jobKey({ id: ctx.entry.seat, name: ctx.entry.domain })] : "";
  const kind = want && getHiddenKinds().find((k) => k.id === want);
  if (kind) {
    const rest = getHiddenHexes().filter((h) => h.key !== key || !onThisScene(h, scene));
    await setHiddenHexes([...rest, { key, kind: kind.id, byHand: true, known: false, sceneId: scene.id ?? null }]);
    M.hidden.set(key, { key, kind: kind.id, thing: kind });
  }
  const found = M.hidden.get(key);
  if (found) {
    const all = getHiddenHexes();
    const h = all.find((x) => x.key === key && onThisScene(x, scene));
    h.known = true;
    await setHiddenHexes(all);
  }
  await refreshReconMarkers(scene);
  if (advance) await postEffect(ctx.entry);
  await markResolved(ctx.entry?.id);
  announce({ type: "explore", key, kind: found?.thing.id ?? null, by: ctx.user.id });
});

mapOp("build", async (args, ctx) => {
  const { key, buildingId, deal } = args;
  const b = getBuildings().find((x) => x.id === buildingId);
  if (!b || b.id === "road") return;
  const full = begin("build", args, ctx, { building: b });
  const { M, scene, offset } = full;
  const gm = ctx.user.isGM && !ctx.entry;
  if (!gm) {
    if (!buildable(M).some((x) => x.id === b.id)) refuse(`${b.name} can't be built yet.`);
    if (!meetsFaction(b, M.factions)) refuse(b.prerequisitesText || `${b.name} can't be built yet.`);
  }
  if (b.tileImage && (await isHexMostlyWater(offset, scene))) refuse("You can't build on water");
  let cost = full.cost;
  const offer = halfPriceOffer();
  const half = deal && offer && halfPriceEligible(b) && halfPrice(cost) < cost;
  if (half) {
    const saved = cost - halfPrice(cost);
    cost = halfPrice(cost);
    const s = getKingdomState();
    markDealUsed(s, { name: b.name, saved });
    await setKingdomState(s);
  }
  await pay(cost);
  const tileIds = await placeTiles(b, offset, scene);
  const placed = getPlacedBuildings();
  placed.push({ key, ...offset, buildingId: b.id, sceneId: scene.id ?? null, tileIds, turnsRemaining: b.buildTime ?? 0, storedKw: 0 });
  await setPlacedBuildings(placed);
  if (b.grantsBonusActionSlot && (b.buildTime ?? 0) <= 0) await setBonusActionSlots(getBonusActionSlots() + 1);
  await markResolved(ctx.entry?.id);
  await say(`<strong>${escapeHTML(b.name)}</strong> built${cost ? ` for ${cost} KW` : ""}.${b.buildTime > 0 ? ` Ready in ${b.buildTime} kingdom turn${b.buildTime === 1 ? "" : "s"}.` : ""}`);
  announce({ type: "build", key, by: ctx.user.id });
  if (b.invitesFactionId) {
    const all = getFactions();
    const f = all.find((x) => x.id === b.invitesFactionId);
    if (f && !f.present) {
      f.present = true;
      await setFactions(all);
      announce({ type: "join", faction: f.id });
    }
  }
});

mapOp("road", async (args, ctx) => {
  const { key } = args;
  const laid = ctx.entry?.laid ?? [];
  const lift = laid.includes(key) || (args.lift && ctx.user.isGM && !ctx.entry);
  if (lift) {
    await setRoads(getRoads().filter((r) => r.key !== key));
    const s = getKingdomState();
    if (ctx.entry) {
      s.kw += 1;
      await setKingdomState(s);
      await keepLaid(ctx.entry.id, laid.filter((k) => k !== key));
    }
  } else {
    const { scene, cost } = begin("road", args, ctx, { laid });
    await pay(cost);
    await setRoads([...getRoads(), { key, ...offsetOf(key), sceneId: scene.id ?? null }]);
    if (ctx.entry) await keepLaid(ctx.entry.id, [...laid, key]);
  }
  await refreshOverlays();
  announce({ type: lift ? "lift" : "road", key, by: ctx.user.id });
});
/** Which hexes of road belong to this action, so they can be taken back.
 *  It's only finished once the builder goes back to Resolve. */
async function keepLaid(entryId, laid) {
  const state = getResolveState();
  const e = state.entries.find((x) => x.id === entryId);
  if (!e) return;
  e.laid = laid;
  await setResolveState(state);
}

mapOp("destroy", async (args, ctx) => {
  const { key } = args;
  const { M, scene } = begin("destroy", args, ctx);
  const all = getPlacedBuildings();
  const at = all.findIndex((p) => p.key === key && p.buildingId !== "road" && onThisScene(p, scene));
  const [gone] = all.splice(at, 1);
  await removeTiles(gone.tileIds, scene);
  await setPlacedBuildings(all);
  const def = M.defs.get(gone.buildingId);
  const back = Math.ceil((def?.cost ?? 0) / 2);
  if (!args.free) {
    const s = getKingdomState();
    s.kw += back + (Number(gone.storedKw) || 0);
    await setKingdomState(s);
    const owner = def && ownerOf(def, M.factions);
    const factions = getFactions();
    const f = factions.find((x) => x.id === owner);
    if (f?.present && (f.happiness ?? 0) > 0) {
      f.happiness -= 1;
      await setFactions(factions);
    }
  }
  await markResolved(ctx.entry?.id);
  await say(`<strong>${escapeHTML(def?.name ?? "District")}</strong> destroyed.`);
  announce({ type: "destroy", key, by: ctx.user.id });
});

/** Changes one district's record and ticks the action off. */
function districtOp(name, change) {
  mapOp(name, async (args, ctx) => {
    const { M, scene, cost } = begin(name, args, ctx, { first: args.first, into: args.into });
    await pay(cost);
    const all = getPlacedBuildings();
    const rec = all.find((p) => p.key === args.key && p.buildingId !== "road" && onThisScene(p, scene));
    await change({ rec, all, args, M, scene });
    await setPlacedBuildings(all);
    if (name === "transform") await finishInstant(rec);
    if (name !== "bank") await markResolved(ctx.entry?.id);
    announce({ type: name, key: args.key, first: args.first ?? null, by: ctx.user.id });
  });
}
districtOp("expedite", ({ rec, M }) => {
  rec.turnsRemaining = Math.max(0, rec.turnsRemaining - 1);
  const def = M.defs.get(rec.buildingId);
  if (!rec.turnsRemaining && def?.grantsBonusActionSlot) return setBonusActionSlots(getBonusActionSlots() + 1);
});
districtOp("upgrade", ({ rec }) => void (rec.level = (rec.level ?? 1) + 1));
districtOp("store", ({ rec }) => void Object.assign(rec, { level: (rec.level ?? 1) + 1, unavailableTurns: 2 }));
districtOp("transform", ({ rec, args }) => {
  const list = availableTransformationsFor(rec.buildingId);
  const t = list.find((x) => x.id === args.into) ?? list[0];
  rec.pendingTransformationId = t.id;
  rec.transformTurnsRemaining = t.turnTimeout ?? 0;
});
async function finishInstant(rec) {
  if ((rec.transformTurnsRemaining ?? 0) <= 0) await completeDueTransformations({ onlyReady: true });
}
/** The two districts swap places, pictures and all. */
districtOp("move", async ({ rec, all, args, M, scene }) => {
  const other = all.find((p) => p.key === args.first && p.buildingId !== "road" && onThisScene(p, scene));
  if (!other || other === rec) refuse("Pick a different district");
  await removeTiles([...(rec.tileIds ?? []), ...(other.tileIds ?? [])], scene);
  const where = (p) => ({ key: p.key, i: p.i, j: p.j });
  const a = where(rec);
  const b = where(other);
  Object.assign(rec, b);
  Object.assign(other, a);
  rec.tileIds = await placeTiles(M.defs.get(rec.buildingId), rec, scene);
  other.tileIds = await placeTiles(M.defs.get(other.buildingId), other, scene);
});
/** KW kept in a Bank. Free, and any time. */
districtOp("bank", async ({ rec, args, M }) => {
  const cap = M.defs.get(rec.buildingId)?.storageCapacity ?? 0;
  const by = Math.sign(Number(args.by) || 0);
  const held = rec.storedKw ?? 0;
  if (by > 0 && held >= cap) refuse("");
  if (by < 0 && held <= 0) refuse("");
  const s = getKingdomState();
  if (by > 0 && s.kw < 1) refuse("Not enough KW");
  s.kw -= by;
  rec.storedKw = held + by;
  await setKingdomState(s);
});

mapOp("unclaim", async (args, ctx) => {
  if (!ctx.user.isGM) return;
  const { scene } = begin("unclaim", args, ctx);
  await setClaimedHexes(getClaimedHexes().filter((h) => !(h.key === args.key && onThisScene(h, scene))));
  await setRoads(getRoads().filter((r) => r.key !== args.key));
  await refreshOverlays(scene);
  announce({ type: "unclaim", key: args.key, by: ctx.user.id });
});

/* ------------------------------------------------------------------ */
/* What the land pays every turn                                        */
/* ------------------------------------------------------------------ */
export function landIncome(does = "kw") {
  const M = readMap();
  const rows = new Map();
  for (const [key, h] of M.hidden) {
    const t = h.thing;
    if (!M.own.has(key) || !t.eachTurn || t.does !== does || !Number(t.amount)) continue;
    const r = rows.get(t.id) ?? { name: t.name, count: 0, total: 0 };
    r.count += 1;
    r.total += Number(t.amount);
    rows.set(t.id, r);
  }
  return [...rows.values()];
}
