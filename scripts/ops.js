/* ------------------------------------------------------------------ */
/* Everything a button on the Kingdom screens can change.               */
/*                                                                      */
/* Only a GM can save a world's settings, so a button never saves       */
/* anything itself: it asks for a named change, and the active GM's     */
/* computer checks who's asking, makes the change and tells everybody.  */
/* The GM's own clicks go through exactly the same code.                 */
/* ------------------------------------------------------------------ */
import { lesson, lessonOrder } from "./tutorial.js";
import {
  MODULE_ID,
  TAX_LEVELS,
  canWriteWorld,
  escapeHTML,
  getDomains,
  getUniversalActions,
  getFactions,
  setFactions,
  getKingdomState,
  setKingdomState,
  getResolveState,
  setResolveState,
  getFactionTaxes,
  setFactionTaxes,
  getAtWar,
  setAtWar,
  getFestivalCost,
  setFestivalCost,
  getReconnoiteredHexes,
  getResearchPoints,
  setResearchPoints,
  getResearchNodes,
  setResearchNodes,
  getResearchGoal,
  setResearchGoal,
  getBuildings,
  getTransformations,
  getEvents,
  getActiveEventId,
  setActiveEventId,
  getActiveEventPage,
  setActiveEventPage,
  getQuestlineProgress,
  setQuestlineProgress,
  getMemories,
  getPetitions,
  getQueuedEvents,
  setQueuedEvents,
  getActiveEventChoice,
  setActiveEventChoice
} from "./data.js";
import { applyEffects, acceptPetition, resolvePetition, clampHappiness, favourActions, eventConditionsMet, ladderRows } from "./factions.js";
import { noteKw, recordGmAdjustment } from "./turn-report.js";
import { knownKw } from "./decide.js";

const OPS = new Map();

/** @param who  "gm", "map", "entry" (the GM, or whoever the action belongs to) or "any" */
export function defineOp(name, who, run) {
  OPS.set(name, { who, run });
}

/** Thrown by a change that can't go ahead; the words are shown to whoever asked. */
export class Refused extends Error {}
const refuse = (words) => {
  throw new Refused(words);
};

let queue = Promise.resolve();
let refresh = () => {};
/** kingdom.js hands over how to redraw everything (avoids an import loop). */
export function onOpSaved(fn) {
  refresh = fn;
}

async function perform(op) {
  const def = OPS.get(op?.name);
  const user = game.users.get(op?.user);
  if (!def || !user) return { ok: false };
  const args = op.args ?? {};
  let entry = null;
  if (args.entryId) entry = getResolveState().entries.find((e) => e.id === args.entryId) ?? null;
  if (def.who === "gm" && !user.isGM) return { ok: false };
  // map changes: the GM, or whoever the action on the timeline belongs to
  if (def.who === "map" && !user.isGM && entry?.heldBy !== user.id) return { ok: false };
  if (def.who === "entry") {
    if (!entry) return { ok: false };
    if (!user.isGM && entry.heldBy !== user.id) return { ok: false };
  }
  try {
    const was = getKingdomState().kw;
    const title = entry?.action ?? getPetitions().find((p) => p.id === args.id)?.title ?? (op.name.startsWith("event.") ? activeEvent()?.title : null);
    const value = await def.run(args, { user, entry });
    if (title) await noteKw(title, getKingdomState().kw - was);
    refresh();
    return { ok: true, value };
  } catch (err) {
    if (err instanceof Refused) return { ok: false, why: err.message };
    console.error(`PF2e Revamped Kingdoms | ${op.name} failed`, err);
    return { ok: false };
  }
}

/** Changes are made one at a time, in the order they arrive. */
export function runOp(op) {
  const done = queue.then(() => perform(op));
  queue = done.catch(() => {});
  return done;
}

/** Asks for a change. Resolves to true once it's been made (or, for a
 *  player, sent to the GM). */
export async function request(name, args = {}) {
  const op = { name, args, user: game.user.id };
  if (canWriteWorld()) {
    const r = await runOp(op);
    if (!r.ok && r.why) ui.notifications.warn(r.why);
    return r.ok ? r.value ?? true : false;
  }
  if (!game.users?.activeGM) {
    ui.notifications.warn("The GM needs to be connected to record that.");
    return false;
  }
  game.socket.emit(`module.${MODULE_ID}`, { action: "op", op });
  return true;
}

/** Runs on the active GM's computer when a player asks for something. */
export async function receiveOp(op) {
  const r = await runOp(op);
  if (!r.ok && r.why) game.socket.emit(`module.${MODULE_ID}`, { action: "refused", user: op.user, why: r.why });
}

/* ------------------------------------------------------------------ */
/* Shared pieces                                                        */
/* ------------------------------------------------------------------ */

export async function say(message, extra = {}) {
  try {
    await ChatMessage.create({ speaker: { alias: "Kingdom" }, content: `<p>${message}</p>`, ...extra });
  } catch (err) {
    console.warn("PF2e Revamped Kingdoms | Couldn't post to chat", err);
  }
}

/** Ticks an action off. */
export async function markResolved(entryId) {
  if (!entryId) return;
  const state = getResolveState();
  const entry = state.entries.find((e) => e.id === entryId);
  if (!entry || entry.resolved) return;
  entry.resolved = true;
  await setResolveState(state);
}

const plus = (n) => `${n >= 0 ? "+" : "\u2212"}${Math.abs(n)}`;

async function addKw(by) {
  if (!by) return;
  const state = getKingdomState();
  state.kw += by;
  await setKingdomState(state);
}

const norm = (s) => String(s ?? "").trim().toLowerCase();

/** The GM's current definition of an action on the timeline, so a fix made
 *  in Kingdom Configuration reaches actions that were already picked. */
export function liveAbility(entry) {
  const same = (a) => norm(a.title) === norm(entry?.action);
  const domain = getDomains().find((d) => (entry?.seat ? d.id === entry.seat : norm(d.name) === norm(entry?.domain)));
  return domain?.abilities?.find(same) ?? getUniversalActions().find(same) ?? favourActions().find(same) ?? null;
}

/** What kind of button an action gets on the Resolve screen. */
export function kindOf(entry) {
  const a = liveAbility(entry) ?? entry;
  // the General looks for a fight on the map, and the bonus goes to chat
  if (norm(a.title ?? entry.action) === "advance" && (!a.interactionType || ["post-effect", "generic"].includes(a.interactionType))) return "advance";
  if (a.interactionType && a.interactionType !== "generic") return a.interactionType;
  return (
    {
      "claim a hex": "claim",
      "build a district": "build",
      "destroy a district": "destroy",
      "host a festival": "festival",
      tame: "tame",
      research: "research",
      salvage: "salvage",
      scout: "scout",
      challenge: "challenge"
    }[norm(entry.action)] ?? "generic"
  );
}

/** What an action on the timeline will cost, after any subsidy. */
export function costOf(entry, claimsBefore = 0) {
  const a = liveAbility(entry) ?? entry;
  return Math.max(0, -knownKw(a, claimsBefore) - (Number(entry.discount) || 0));
}

/* ------------------------------------------------------------------ */
/* Taxes                                                                */
/* ------------------------------------------------------------------ */

/** At -3 a faction is Hostile and refuses to pay taxes. */
export const HOSTILE = -3;

/** What levying a level of tax would do to a faction right now. Relief is
 *  money going the other way: it still works on a Hostile faction, and
 *  costs nothing when it can't raise their happiness any further. */
export function taxResult(faction, level) {
  const { kw, happiness, happinessLimit, label } = TAX_LEVELS[level];
  const before = faction.happiness ?? 0;
  const refused = kw > 0 && before <= HOSTILE;
  const limit = clampHappiness(faction, happinessLimit);
  const after = happiness > 0 ? Math.max(before, Math.min(limit, before + happiness)) : Math.min(before, Math.max(limit, before + happiness));
  const wasted = kw < 0 && after === before;
  return { kw: refused || wasted ? 0 : kw, by: after - before, after, label, refused };
}

defineOp("taxes.set", "entry", async ({ taxes = {}, entryId }) => {
  const now = getFactionTaxes();
  const lines = [];
  for (const f of getFactions()) {
    const level = taxes[f.id];
    if (!TAX_LEVELS[level] || now[f.id] === level) continue;
    now[f.id] = level;
    lines.push(`Taxes for ${escapeHTML(f.name)} set to <strong>${TAX_LEVELS[level].label}</strong>.`);
  }
  await setFactionTaxes(now);
  await markResolved(entryId);
  if (lines.length) await say(lines.join("<br>"));
});

defineOp("taxes.levy", "entry", async ({ factionId, entryId }, { entry }) => {
  const all = (Number(entry.cost) || 1) >= 3;
  const taxes = getFactionTaxes();
  const factions = getFactions();
  const targets = factions.filter((f) => f.present && taxes[f.id] && (all || f.id === factionId));
  if (!targets.length) refuse(all ? "No present faction has a tax level set yet \u2014 use Set Taxes first." : "Pick a faction to levy taxes from.");
  let total = 0;
  const lines = [];
  for (const f of targets) {
    const r = taxResult(f, taxes[f.id]);
    f.happiness = r.after;
    total += r.kw;
    lines.push(`${escapeHTML(f.name)}: <strong>${r.label}</strong>, ${plus(r.kw)} KW, ${plus(r.by)} happiness.${r.refused ? " A Hostile faction will refuse to pay taxes." : ""}`);
  }
  await setFactions(factions);
  await addKw(total);
  await markResolved(entryId);
  await say(`Levied taxes (${plus(total)} KW):<br>${lines.join("<br>")}`);
});

/* ------------------------------------------------------------------ */
/* The other actions                                                    */
/* ------------------------------------------------------------------ */

defineOp("subsidy", "entry", async ({ targetId, entryId }) => {
  const state = getResolveState();
  const target = state.entries.find((e) => e.id === targetId && !e.resolved);
  if (!target) refuse("Pick an action first.");
  target.discount = (Number(target.discount) || 0) + 2;
  const own = state.entries.find((e) => e.id === entryId);
  if (own) own.resolved = true;
  await setResolveState(state);
  await say(`Issue a Subsidy: <strong>${escapeHTML(target.action)}</strong> costs 2 KW less.`);
});

/** Salvage: the next Build a District this turn is 1 KW cheaper. */
defineOp("salvage", "entry", async ({ entryId }) => {
  const state = getResolveState();
  const at = state.entries.findIndex((e) => e.id === entryId);
  const next = state.entries.find((e, i) => i > at && !e.resolved && kindOf(e) === "build");
  if (next) next.discount = (Number(next.discount) || 0) + 1;
  state.entries[at].resolved = true;
  await setResolveState(state);
});

defineOp("gain", "entry", async ({ amount, entryId }, { entry }) => {
  const a = liveAbility(entry) ?? entry;
  if (a.needsRecon && !getReconnoiteredHexes().length) refuse("There are no Reconnoitered hexes.");
  const max = Number(a.gainKwMax) || 3;
  const by = Math.max(0, Math.min(max, Math.floor(Number(amount) || 0)));
  await addKw(by);
  await markResolved(entryId);
  await say(`${escapeHTML(entry.domain)} &mdash; ${escapeHTML(entry.action)}: +${by} KW.`);
});

defineOp("research.gain", "entry", async ({ entryId }, { entry }) => {
  const by = Math.max(1, Number(entry.cost) || 1);
  await setResearchPoints(getResearchPoints() + by);
  await markResolved(entryId);
  await say(`${escapeHTML(entry.domain)} &mdash; ${escapeHTML(entry.action)}: +${by} RP.`);
});

defineOp("tame", "entry", async ({ spend, won, entryId }) => {
  const kw = getKingdomState().kw;
  const by = Math.max(0, Math.min(14, Math.max(0, kw), Math.floor(Number(spend) || 0)));
  await addKw(-by);
  await markResolved(entryId);
  await say(`Tame, DC ${15 - by}${by ? ` (\u2212${by} KW)` : ""}: <strong>${won ? "Success" : "Failure"}</strong>`);
});

/** A bribe costs 3 KW, and 1 more for every bribe before it. */
export const bribeCost = () => 3 + (Number(getKingdomState().bribes) || 0);

defineOp("bribe", "entry", async ({ factionId, entryId }) => {
  const factions = getFactions();
  const f = factions.find((x) => x.id === factionId && x.present);
  if (!f) refuse("Pick a faction to bribe.");
  const state = getKingdomState();
  const cost = bribeCost();
  if (state.kw < cost) refuse(`Not enough KW \u2014 bribing costs ${cost} KW.`);
  state.kw -= cost;
  state.bribes = (Number(state.bribes) || 0) + 1;
  await setKingdomState(state);
  f.happiness = 0;
  await setFactions(factions);
  await markResolved(entryId);
  await say(`Bribed ${escapeHTML(f.name)} for ${cost} KW \u2014 their happiness resets to 0.`);
});

/** What a festival costs, less anything a happy faction takes off it. */
export function festivalPrice(entry = null) {
  let off = Number(entry?.discount) || 0;
  for (const f of getFactions()) {
    if (!f.present) continue;
    for (const r of ladderRows(f)) {
      const m = r.inEffect && r.step > 0 && String(r.text).match(/festival[^.]*?(\d+) less KW/i);
      if (m) off += Number(m[1]);
    }
  }
  return Math.max(0, getFestivalCost() - off);
}

defineOp("festival", "entry", async ({ factionIds = [], entryId }, { entry }) => {
  const factions = getFactions();
  const picked = factions.filter((f) => f.present && factionIds.includes(f.id)).slice(0, 2);
  if (!picked.length) refuse("Pick a faction first.");
  const cost = festivalPrice(entry);
  const state = getKingdomState();
  if (state.kw < cost) refuse("Not enough KW.");
  state.kw -= cost;
  await setKingdomState(state);
  for (const f of picked) f.happiness = clampHappiness(f, (f.happiness ?? 0) + 1);
  await setFactions(factions);
  await setFestivalCost(getFestivalCost() + 1);
  const event = getEvents().find((e) => /^(the )?festival$/i.test(String(e.title ?? "").trim()));
  const lined = getQueuedEvents();
  if (event && !lined.some((q) => q.eventId === event.id)) await setQueuedEvents([...lined, { eventId: event.id, reason: "Host a Festival" }]);
  await markResolved(entryId);
  await say(`Host a Festival: \u2212${cost} KW, ${picked.map((f) => `+1 happiness with ${escapeHTML(f.name)}`).join(", ")}.`);
});

/** Pays the full 2 KW even when the faction can only drop part of the way
 *  (-2 to -3 at peace). A faction already at the bottom pays nothing. */
export function wartimeResult(faction, atWar) {
  const before = faction.happiness ?? 0;
  const after = clampHappiness(faction, before + (atWar ? -1 : -2));
  return { kw: after === before ? 0 : 2, by: after - before, after };
}

defineOp("wartime", "entry", async ({ factionId, atWar, entryId }) => {
  const factions = getFactions();
  const f = factions.find((x) => x.id === factionId && x.present);
  if (!f) refuse("Pick a faction to spur into war efforts.");
  const war = typeof atWar === "boolean" ? atWar : getAtWar();
  if (war !== getAtWar()) await setAtWar(war);
  const r = wartimeResult(f, war);
  f.happiness = r.after;
  await setFactions(factions);
  await addKw(r.kw);
  await markResolved(entryId);
  await say(`Wartime Efforts against ${escapeHTML(f.name)}: ${plus(r.kw)} KW, ${r.by} happiness (kingdom is ${war ? "" : "not "}currently at war).`);
});

defineOp("done", "entry", async ({ entryId }) => markResolved(entryId));
defineOp("undone", "gm", async ({ entryId }) => {
  const state = getResolveState();
  const entry = state.entries.find((e) => e.id === entryId);
  if (!entry) return;
  entry.resolved = false;
  await setResolveState(state);
});

/* The plus and minus next to an action: KW or a faction's happiness. */
defineOp("adjust.kw", "entry", async ({ by }) => addKw(Math.sign(Number(by) || 0)));
defineOp("adjust.happiness", "entry", async ({ factionId, by }) => changeHappiness(factionId, Math.sign(Number(by) || 0)));

async function changeHappiness(factionId, by) {
  const factions = getFactions();
  const f = factions.find((x) => x.id === factionId);
  if (!f) return;
  f.happiness = clampHappiness(f, (f.happiness ?? 0) + by);
  await setFactions(factions);
}

/* ------------------------------------------------------------------ */
/* Effects sent to chat                                                 */
/* ------------------------------------------------------------------ */

/** Each named effect lives once, in a "Kingdom Effects" folder, and is
 *  refreshed and reused, so the Items sidebar doesn't fill with copies. */
async function effectItem(name, description, duration) {
  const system = {
    description: { value: description ?? "" },
    duration: duration ?? { value: 1, unit: "encounter" },
    tokenIcon: { show: true }
  };
  const existing = game.items.find((i) => i.getFlag?.(MODULE_ID, "kingdomEffect") && i.name === name);
  if (existing) {
    await existing.update({ system });
    return existing;
  }
  let folder = game.folders.find((f) => f.type === "Item" && f.getFlag?.(MODULE_ID, "effectsFolder"));
  if (!folder) folder = await Folder.create({ name: "Kingdom Effects", type: "Item", color: "#9c7c38", flags: { [MODULE_ID]: { effectsFolder: true } } });
  return Item.create({ name, type: "effect", img: "icons/svg/aura.svg", folder: folder?.id ?? null, system, flags: { [MODULE_ID]: { kingdomEffect: true } } });
}

async function sendEffect(name, description, duration) {
  const safe = escapeHTML(name);
  let item = null;
  try {
    item = await effectItem(name, description, duration);
  } catch (err) {
    console.error("PF2e Revamped Kingdoms | Couldn't create a draggable effect item \u2014 posting as plain text instead", err);
  }
  const foot = item ? `<em>Drag onto a token to apply:</em> @UUID[${item.uuid}]{${safe}}` : "<em>(Couldn't make a draggable effect this time \u2014 apply it by hand.)</em>";
  await ChatMessage.create({ speaker: { alias: "Kingdom" }, content: `<div class="pf2e-rk-effect-card"><h3>${safe}</h3>${description ?? ""}<p>${foot}</p></div>` });
}

/** The effect an action gives, as something to drag onto a token. */
export async function postEffect(entry) {
  const a = liveAbility(entry) ?? entry;
  const e = a.playerEffect;
  if (e?.name) await sendEffect(e.name, e.description, e.duration);
  else await ChatMessage.create({ speaker: { alias: "Kingdom" }, content: `<div class="pf2e-rk-effect-card"><h3>${escapeHTML(a.title ?? entry.action)}</h3>${a.description ?? entry.description ?? ""}</div>` });
}
defineOp("effect.send", "entry", async ({ entryId }, { entry }) => {
  await postEffect(entry);
  await markResolved(entryId);
});

defineOp("effect.custom", "entry", async ({ name, text }) => {
  const title = String(name ?? "").trim().slice(0, 120);
  if (!title) refuse("Give the effect a name first.");
  const words = String(text ?? "").trim().slice(0, 4000);
  await sendEffect(title, words ? `<p>${escapeHTML(words).replace(/\n/g, "<br>")}</p>` : "", { value: 1, unit: "encounter" });
});

/* ------------------------------------------------------------------ */
/* Moving through Resolve                                               */
/* ------------------------------------------------------------------ */

defineOp("resolve.order", "any", async ({ id, to }, { user }) => {
  const state = getResolveState();
  if (state.locked) return;
  const from = state.entries.findIndex((e) => e.id === id);
  if (from < 0 || (!user.isGM && state.entries[from].heldBy !== user.id)) return;
  const [moved] = state.entries.splice(from, 1);
  state.entries.splice(Math.max(0, Math.min(state.entries.length, Number(to) || 0)), 0, moved);
  await setResolveState(state);
});
defineOp("resolve.lock", "gm", async ({ locked }) => {
  const state = getResolveState();
  state.locked = !!locked;
  if (!state.locked) state.resolving = false;
  await setResolveState(state);
});
defineOp("resolve.start", "gm", async () => {
  const state = getResolveState();
  if (!state.entries.length) return;
  if (lesson()) state.entries = lessonOrder(state.entries, lesson());
  Object.assign(state, { locked: true, resolving: true, step: Math.min(state.step ?? 0, state.entries.length - 1) });
  await setResolveState(state);
});
defineOp("resolve.stop", "gm", async () => {
  const state = getResolveState();
  Object.assign(state, { resolving: false });
  await setResolveState(state);
});
defineOp("resolve.step", "gm", async ({ step }) => {
  const state = getResolveState();
  state.step = Math.max(0, Math.min(state.entries.length - 1, Number(step) || 0));
  await setResolveState(state);
});
defineOp("resolve.remove", "gm", async ({ id }) => {
  const state = getResolveState();
  state.entries = state.entries.filter((e) => e.id !== id);
  state.step = Math.max(0, Math.min(state.entries.length - 1, state.step ?? 0));
  await setResolveState(state);
});

/* ------------------------------------------------------------------ */
/* Factions, treasury, research                                         */
/* ------------------------------------------------------------------ */

defineOp("faction.happiness", "gm", async ({ id, by }) => changeHappiness(id, Number(by) || 0));
defineOp("faction.present", "gm", async ({ id, present }) => {
  const factions = getFactions();
  const f = factions.find((x) => x.id === id);
  if (!f) return;
  f.present = !!present;
  await setFactions(factions);
});
defineOp("kw.set", "gm", async ({ kw, delta }) => {
  const state = getKingdomState();
  const was = Number(state.kw) || 0;
  if (Number.isFinite(Number(kw)) && kw !== null && kw !== undefined) state.kw = Math.round(Number(kw));
  if (Number.isFinite(Number(delta)) && delta !== null && delta !== undefined) state.kwDelta = Math.round(Number(delta));
  await setKingdomState(state);
  await recordGmAdjustment(state.kw - was);
});
defineOp("rp.set", "gm", async ({ rp }) => setResearchPoints(Math.max(0, Math.round(Number(rp) || 0))));

/** Who may spend RP: the GM, and whoever holds a job with a Research action. */
export function mayResearch(user = game.user, seats = {}) {
  // the tutorial's last turn lets everyone have a go at it
  if (user.isGM || lesson() === 3) return true;
  return getDomains().some((d) => seats[d.id]?.user === user.id && (d.abilities ?? []).some((a) => norm(a.title) === "research"));
}

/** Some pages need everything before them, some just one of them. */
export function nodeReady(node, nodes) {
  if (node.unlocked) return false;
  const before = (node.prerequisites ?? []).map((id) => nodes.find((n) => n.id === id)).filter(Boolean);
  if (!before.length) return true;
  return node.prerequisiteMode === "any" ? before.some((n) => n.unlocked) : before.every((n) => n.unlocked);
}

defineOp("research.unlock", "any", async ({ id }, { user }) => {
  if (!mayResearch(user, seatsNow())) refuse("");
  const nodes = getResearchNodes();
  const node = nodes.find((n) => n.id === id);
  if (!node || node.unlocked) return;
  if (!nodeReady(node, nodes)) refuse("Prerequisites for this node aren't unlocked yet.");
  const cost = Number(node.cost) || 0;
  const points = getResearchPoints();
  if (points < cost) refuse(`Not enough research points \u2014 this costs ${cost}.`);
  node.unlocked = true;
  await setResearchPoints(points - cost);
  await setResearchNodes(nodes);
  if (getResearchGoal() === id) await setResearchGoal("");
  const building = getBuildings().find((b) => b.id === node.grantsBuildingId);
  const change = getTransformations().find((t) => t.id === node.grantsTransformationId);
  const job = getDomains().find((d) => d.id === node.grantsDomainId);
  const gives = building
    ? `<p><strong>Unlocked building:</strong> ${escapeHTML(building.name)} \u2014 it can now be built in Build a District.</p>`
    : change
      ? `<p><strong>Unlocked transformation:</strong> ${escapeHTML(change.name)} \u2014 it's now available via the Architect's Special Modifications.</p>`
      : job
        ? `<p><strong>Unlocked job domain:</strong> ${escapeHTML(job.name)} \u2014 it now appears in the Kingdom app as a leadership role.</p>`
        : "";
  await ChatMessage.create({ speaker: { alias: "Kingdom" }, content: `<div class="pf2e-rk-effect-card"><h3>Research Unlocked: ${escapeHTML(node.name)}</h3>${node.description ?? ""}${gives}</div>` });
});
/** Anyone can point at a page for everyone to save towards. */
defineOp("research.goal", "any", async ({ id }) => {
  const node = getResearchNodes().find((n) => n.id === id);
  await setResearchGoal(node && !node.unlocked && getResearchGoal() !== id ? id : "");
});
/** Every locked page on the way to one, itself included. Where any one
 *  page will do, it takes the cheapest way. */
export function wayTo(node, nodes) {
  const done = new Map();
  const price = (ids) => [...ids].reduce((t, id) => t + (Number(nodes.find((n) => n.id === id)?.cost) || 0), 0);
  const go = (n) => {
    if (n.unlocked) return new Set();
    if (done.has(n.id)) return done.get(n.id);
    done.set(n.id, new Set([n.id]));
    const before = (n.prerequisites ?? []).map((id) => nodes.find((x) => x.id === id)).filter(Boolean);
    const ways = before.map(go);
    const pick = n.prerequisiteMode === "any" && ways.length ? [ways.reduce((a, b) => (price(b) < price(a) ? b : a))] : ways;
    const all = new Set([n.id, ...pick.flatMap((w) => [...w])]);
    done.set(n.id, all);
    return all;
  };
  const ids = go(node);
  return { ids, cost: price(ids) };
}
defineOp("research.relock", "gm", async ({ id }) => {
  const nodes = getResearchNodes();
  const node = nodes.find((n) => n.id === id);
  if (!node?.unlocked) return;
  node.unlocked = false;
  await setResearchNodes(nodes);
  await setResearchPoints(getResearchPoints() + (Number(node.cost) || 0));
});

/* ------------------------------------------------------------------ */
/* Events                                                               */
/* ------------------------------------------------------------------ */

const activeEvent = () => getEvents().find((e) => e.id === getActiveEventId()) ?? null;

export function choiceKey(def) {
  // each step of a slideshow can have choices of its own
  if (def?.type === "multiscreen" && def.pages?.some((p) => p.choices?.length)) return `${def.id}|p${getActiveEventPage()}`;
  if (def?.type !== "questline") return `${def?.id}|`;
  const stages = def.stages ?? [];
  const at = getQuestlineProgress()?.[def.id] ?? 0;
  return `${def.id}|${stages.length ? Math.max(0, Math.min(at, stages.length - 1)) : 0}`;
}

function tagHolds(tag, { kw, factions, atWar }) {
  const here = factions.filter((f) => f.present);
  return !!{
    always: true,
    "kw-negative": kw < 0,
    "kw-low": kw < 5,
    "kw-high": kw >= 20,
    "happiness-negative": here.some((f) => f.happiness < 0),
    "happiness-very-negative": here.some((f) => f.happiness <= -2),
    "happiness-high": here.some((f) => f.happiness >= 2),
    "at-war": atWar
  }[tag];
}

/** Events that could come up by chance this turn. */
export function eligibleEvents() {
  const events = getEvents().filter((e) => !e.queueOnly);
  const factions = getFactions();
  const memories = getMemories();
  const pinned = new Set(getPetitions().map((p) => p.eventId));
  const state = { kw: getKingdomState().kw, factions, atWar: getAtWar() };
  const allowed = events.filter((e) => !pinned.has(e.id) && eventConditionsMet(e, { factions, memories }));
  const fitting = allowed.filter((e) => !(e.conditions ?? []).length || e.conditions.some((t) => tagHolds(t, state)));
  // Nothing fits the mood of the kingdom: anything whose requirements still
  // hold, then anything at all.
  return fitting.length ? fitting : allowed.length ? allowed : events;
}

/** People who could be the key person: everyone with a job, or failing
 *  that every player who's here. */
export function keyPeople(seats = {}) {
  const held = [...new Set(Object.values(seats).map((s) => s?.user).filter((id) => game.users.get(id)))];
  return held.length ? held : game.users.filter((u) => !u.isGM && u.active).map((u) => u.id);
}

export async function showEvent(id, keyUser) {
  await setActiveEventId(id);
  await setActiveEventPage(0);
  await setActiveEventChoice({});
  await game.settings.set(MODULE_ID, "eventKeyPerson", keyUser ?? "");
  const lined = getQueuedEvents();
  if (lined.some((q) => q.eventId === id)) await setQueuedEvents(lined.filter((q) => q.eventId !== id));
  await settleKeyPerson(getEvents().find((e) => e.id === id));
}

const anyOf = (list) => list[Math.floor(Math.random() * list.length)];
const seatsNow = () => game.settings.get(MODULE_ID, "decideState")?.seats ?? {};

defineOp("event.show", "gm", async ({ id }) => {
  if (getEvents().some((e) => e.id === id)) await showEvent(id, anyOf(keyPeople(seatsNow())));
});
defineOp("event.random", "gm", async () => {
  const list = eligibleEvents();
  if (!list.length) refuse("There are no events configured yet \u2014 add some in Kingdom Configuration.");
  await showEvent(anyOf(list).id, anyOf(keyPeople(seatsNow())));
});
defineOp("event.clear", "gm", async () => {
  await setActiveEventId("");
  await setActiveEventPage(0);
  await setActiveEventChoice({});
});
defineOp("event.key", "gm", async ({ user }) => {
  const now = game.settings.get(MODULE_ID, "eventKeyPerson");
  const others = keyPeople(seatsNow()).filter((id) => id !== now);
  await game.settings.set(MODULE_ID, "eventKeyPerson", user || anyOf(others) || now || "");
});
defineOp("event.page", "gm", async ({ by }) => {
  const def = activeEvent();
  const step = Math.sign(Number(by) || 0);
  if (def?.type === "questline") {
    const at = getQuestlineProgress();
    at[def.id] = Math.max(0, Math.min((def.stages?.length ?? 1) - 1, (at[def.id] ?? 0) + step));
    await setQuestlineProgress(at);
  } else if (def) await setActiveEventPage(Math.max(0, Math.min((def.pages?.length ?? 1) - 1, getActiveEventPage() + step)));
  await settleKeyPerson(def);
});
defineOp("event.dismiss", "gm", async ({ id }) => setQueuedEvents(getQueuedEvents().filter((q) => q.eventId !== id)));

/** The page of an event that's showing, if it's in several steps. */
export function stepOf(def) {
  const list = def?.type === "multiscreen" ? def.pages : def?.type === "questline" ? def.stages : null;
  if (!list?.length) return null;
  const at = def.type === "multiscreen" ? getActiveEventPage() : getQuestlineProgress()?.[def.id] ?? 0;
  return list[Math.max(0, Math.min(at, list.length - 1))];
}
/** What can be chosen right now: this step's own choices, or the event's,
 *  which wait for the last step. */
export function choicesNow(def) {
  const step = stepOf(def);
  if (step?.choices?.length) return step.choices;
  const list = def?.type === "multiscreen" ? def.pages : def?.type === "questline" ? def.stages : null;
  if (list?.length && step !== list[list.length - 1]) return [];
  return def?.choices ?? [];
}
/** Who a step is for, when the GM has picked a job for it. */
function askedFor(def) {
  const want = stepOf(def)?.keyDomain || def?.keyDomain;
  return (want && seatsNow()[want]?.user) || "";
}
async function settleKeyPerson(def) {
  const who = askedFor(def);
  if (who && who !== game.settings.get(MODULE_ID, "eventKeyPerson")) await game.settings.set(MODULE_ID, "eventKeyPerson", who);
}

/** The key person, or the GM, settles the event. */
function mayChoose(user) {
  if (!user.isGM && game.settings.get(MODULE_ID, "eventKeyPerson") !== user.id) refuse("");
}
defineOp("event.choose", "any", async ({ index, won = true }, { user }) => {
  mayChoose(user);
  const def = activeEvent();
  const choice = choicesNow(def)[index];
  if (!choice) return;
  const key = choiceKey(def);
  if (getActiveEventChoice()?.key === key) return;
  const rolled = choice.kind === "fight" || choice.kind === "check";
  await setActiveEventChoice({ key, index, ...(rolled ? { won: !!won } : {}) });
  const summary = await applyEffects((rolled && !won ? choice.failEffects : choice.effects) ?? []);
  const what = [choice.label || (choicesNow(def).length > 1 ? `Choice ${index + 1}` : ""), rolled ? (won ? "Success" : "Failure") : ""].filter(Boolean).join(": ");
  await say(`<strong>${escapeHTML(stepOf(def)?.title || def.title)}</strong>: ${what ? `${escapeHTML(what)}. ` : ""}${escapeHTML(summary)}`);
});
/** Results like "+1 Settler Happiness, -3 KW." read as the changes they
 *  describe. Anything else in the text is left for the table to handle. */
export function readOutcome(text, { everyone = false } = {}) {
  const words = String(text ?? "").replace(/\u2212/g, "-");
  const effects = [];
  for (const m of words.matchAll(/([+-]\d+)\s*KW\b/gi)) effects.push({ type: "kw", amount: Number(m[1]) });
  for (const m of words.matchAll(/([+-]\d+)\s*(?:RP|research points?)\b/gi)) effects.push({ type: "research", amount: Number(m[1]) });
  for (const m of words.matchAll(/([+-]\d+)\s+([A-Za-z' ]+?)\s+happiness/gi)) {
    const name = norm(m[2]).replace(/^the /, "").replace(/s$/, "");
    const f = getFactions().find((x) => norm(x.name).replace(/^the /, "").startsWith(name));
    if (f && (everyone || f.present)) effects.push({ type: "happiness", factionId: f.id, amount: Number(m[1]) });
  }
  return effects;
}

/** An event whose results are only written down: the key person or the GM
 *  says which one happened, and the KW, RP and happiness in the text are applied. */
defineOp("event.outcome", "any", async ({ index }, { user }) => {
  mayChoose(user);
  const def = activeEvent();
  const o = def?.outcomes?.[index];
  if (!o) return;
  const key = choiceKey(def);
  if (getActiveEventChoice()?.key === key) return;
  await setActiveEventChoice({ key, index: `outcome-${index}` });
  await applyEffects(readOutcome(o.text));
  await say(`<strong>${escapeHTML(def.title)}</strong>: ${escapeHTML(o.label)}. ${escapeHTML(o.text)}`);
});
defineOp("event.accept", "gm", async () => {
  const def = activeEvent();
  if (def?.type !== "petition") return;
  const p = await acceptPetition(def);
  if (p) await say(`<strong>${escapeHTML(def.title)}</strong> is pinned to the board. ${p.turnsLeft} kingdom turn${p.turnsLeft === 1 ? "" : "s"} to see it done.`);
});
defineOp("event.refuse", "gm", async () => {
  const def = activeEvent();
  const key = choiceKey(def);
  if (def?.type !== "petition" || getActiveEventChoice()?.key === key) return;
  await setActiveEventChoice({ key, index: "refused" });
  const summary = await applyEffects(def.petition?.failure ?? []);
  await say(`<strong>${escapeHTML(def.title)}</strong>: turned down. ${escapeHTML(summary)}`);
});
defineOp("petition.end", "gm", async ({ id, won }) => {
  const r = await resolvePetition(id, !!won);
  if (r) await say(`<strong>${escapeHTML(r.petition.title)}</strong>: ${won ? "done!" : "given up."} ${escapeHTML(r.summary)}`);
});
