/* ------------------------------------------------------------------ */
/* Health check                                                         */
/*                                                                      */
/* Two parts, run from GM Tools:                                        */
/*  - Content check: reads everything and lists broken links, things    */
/*    that can never happen, missing pictures and leftover test         */
/*    settings. Changes nothing.                                        */
/*  - System test: a short automatic playthrough. Takes a full backup,  */
/*    drives the real systems (windows, income, patches, text editor,   */
/*    End Turn), then puts everything back and deletes its test chat    */
/*    messages.                                                         */
/* ------------------------------------------------------------------ */

import {
  MODULE_ID,
  escapeHTML,
  getDomains,
  getEvents,
  getBuildings,
  getFactions,
  setFactions,
  getTransformations,
  getResearchNodes,
  getResearchPoints,
  getUniversalActions,
  getKingdomState,
  setKingdomState,
  getKingdomTurn,
  getMemories,
  getIgnoreGmKwCosts,
  getTurnBaseline,
  setTurnBaseline,
  getLastTurnReport,
  setLastTurnReport,
  getActiveEventChoice,
  setActiveEventChoice,
  getLastPatchBackup,
  setLastPatchBackup,
  getPatchLog,
  setPatchLog,
  getQuestlineProgress
} from "./data.js";
import { tierOf, leaderOf } from "./factions.js";
import { computeDistrictIncome } from "./income.js";
import { planPatch, savePlan } from "./patches.js";
import { cleanHTML } from "./rich-text.js";
import { getSeenReportId, setSeenReportId } from "./turn-report.js";
import { applyCreditAtEndTurn, halfPrice, halfPriceEligible, CREDIT_LIMIT, LOAN_CALL } from "./merchant-credit.js";

const KNOWN_INTERACTIONS = new Set([
  "generic", "set-taxes", "levy-taxes", "issue-subsidy", "wartime-efforts", "address-populace", "expedite-labour",
  "mark-reconnoitered", "upgrade-building", "move-district", "apply-transformation", "level-up-store", "post-effect", "gain-kw"
]);
const EFFECT_FACTION = new Set(["happiness", "join", "leave", "tradeOn", "tradeOff"]);
const EFFECT_EVENT = new Set(["petition", "queue"]);
const norm = (v) => String(v ?? "").trim().toLowerCase();

/* ------------------------------------------------------------------ */
/* Content check                                                        */
/* ------------------------------------------------------------------ */

/** Returns [{ level: "error"|"warn"|"ok", area, text }]. */
export async function contentCheck({ checkImages = true } = {}) {
  const out = [];
  const add = (level, area, text) => out.push({ level, area, text });

  const domains = getDomains();
  const events = getEvents();
  const buildings = getBuildings();
  const factions = getFactions();
  const transformations = getTransformations();
  const nodes = getResearchNodes();

  const buildingIds = new Set(buildings.map((b) => b.id));
  const factionIds = new Set(factions.map((f) => f.id));
  const eventIds = new Set(events.map((e) => e.id));
  const transformationIds = new Set(transformations.map((t) => t.id));
  const domainIds = new Set(domains.map((d) => d.id));
  const nodeIds = new Set(nodes.map((n) => n.id));
  const fName = (id) => factions.find((f) => f.id === id)?.name ?? id;

  // ---- Buildings
  const seenNames = new Map();
  for (const b of buildings) {
    const key = norm(b.name);
    if (seenNames.has(key)) add("warn", "Buildings", `Two buildings are called "${b.name}". Rename one so players can tell them apart.`);
    seenNames.set(key, b.id);
    if (b.requiresFactionId && !factionIds.has(b.requiresFactionId)) add("error", "Buildings", `${b.name} needs a faction that no longer exists.`);
    if (b.invitesFactionId && !factionIds.has(b.invitesFactionId)) add("error", "Buildings", `${b.name} invites a faction that no longer exists.`);
    const isTransformTarget = transformations.some((t) => t.toBuildingId === b.id);
    if (b.researchLocked && !isTransformTarget && !nodes.some((n) => n.grantsBuildingId === b.id)) {
      add("warn", "Buildings", `${b.name} is locked behind research, but no research node unlocks it, so it can never be built.`);
    }
    if (!(Number(b.cost) >= 0)) add("error", "Buildings", `${b.name} has no valid cost.`);
  }
  const guild = buildings.find((b) => b.charterRule === "civic-variety");
  if (guild) {
    const civic = buildings.filter((b) => (b.traits ?? []).some((t) => /^\[?civi[cl]\]?$/i.test(String(t).trim())) && !(Number(b.kwPerTurn) > 0));
    if (civic.length < 3) add("warn", "Buildings", `${guild.name} pays for [Civic] neighbours, but only ${civic.length} building${civic.length === 1 ? " has" : "s have"} that trait.`);
    else add("ok", "Buildings", `${guild.name}: ${civic.length} [Civic] buildings to choose from.`);
  }
  const housing = buildings.find((b) => b.id === "housing-district");
  const mills = buildings.find((b) => b.id === "wood-mills");
  if (housing && !(Number(housing.escalationPerCopy) > 0)) add("warn", "Balance", "Housing District has no price rise per copy, so late-game income runs away.");
  if (mills && !(Number(mills.escalationPerCopy) > 0)) add("warn", "Balance", "The Wood Mills have no price rise per copy, so late-game income runs away.");

  // ---- Transformations
  for (const t of transformations) {
    if (!buildingIds.has(t.fromBuildingId)) add("error", "Transformations", `${t.name} starts from a building that doesn't exist.`);
    if (!buildingIds.has(t.toBuildingId)) add("error", "Transformations", `${t.name} turns into a building that doesn't exist.`);
    if (t.researchLocked && !nodes.some((n) => n.grantsTransformationId === t.id)) {
      add("warn", "Transformations", `${t.name} is locked behind research, but no node unlocks it.`);
    }
  }
  const architect = domains.find((d) => d.id === "architect");
  if (transformations.length && architect && !(architect.abilities ?? []).some((a) => a.interactionType === "apply-transformation")) {
    add("warn", "Domains", "None of the Architect's actions opens the transformation picker. Run the balance update's Architect option to reconnect it.");
  }

  // ---- Research
  for (const n of nodes) {
    if (n.grantsBuildingId && !buildingIds.has(n.grantsBuildingId)) add("error", "Research", `${n.name} unlocks a building that doesn't exist.`);
    if (n.grantsTransformationId && !transformationIds.has(n.grantsTransformationId)) add("error", "Research", `${n.name} unlocks a transformation that doesn't exist.`);
    if (n.grantsDomainId && !domainIds.has(n.grantsDomainId)) add("error", "Research", `${n.name} unlocks a domain that doesn't exist.`);
    for (const p of n.prerequisites ?? []) if (!nodeIds.has(p)) add("error", "Research", `${n.name} needs a node that no longer exists.`);
  }
  if (nodes.length) {
    // Can every node be reached from what's already unlocked?
    const reachable = new Set(nodes.filter((n) => n.unlocked).map((n) => n.id));
    let grew = true;
    while (grew) {
      grew = false;
      for (const n of nodes) {
        if (reachable.has(n.id)) continue;
        const pre = n.prerequisites ?? [];
        const ok = !pre.length || (n.prerequisiteMode === "any" ? pre.some((p) => reachable.has(p)) : pre.every((p) => reachable.has(p)));
        if (ok) {
          reachable.add(n.id);
          grew = true;
        }
      }
    }
    for (const n of nodes) if (!reachable.has(n.id)) add("error", "Research", `${n.name} can never be reached: its prerequisites form a loop or a dead end.`);
    const total = nodes.filter((n) => !n.unlocked).reduce((s, n) => s + (Number(n.cost) || 0), 0);
    add(total < 40 ? "warn" : "ok", "Research", `The tree costs ${total} RP in total, about ${Math.ceil(total / 3)} turns of one Magister researching.`);
  }

  // ---- Domains
  for (const d of domains) {
    const titles = new Set();
    for (const a of d.abilities ?? []) {
      if (titles.has(norm(a.title))) add("warn", "Domains", `${d.name} has two actions called "${a.title}".`);
      titles.add(norm(a.title));
      if (!a.costs?.length) add("warn", "Domains", `${d.name}: ${a.title} has no action cost.`);
      if (a.interactionType && !KNOWN_INTERACTIONS.has(a.interactionType)) add("error", "Domains", `${d.name}: ${a.title} uses an unknown resolve type "${a.interactionType}".`);
      if (a.happinessFactionId && !factionIds.has(a.happinessFactionId)) add("error", "Domains", `${d.name}: ${a.title} changes the happiness of a faction that no longer exists.`);
    }
    if (d.researchLocked && !nodes.some((n) => n.grantsDomainId === d.id)) add("warn", "Domains", `${d.name} is locked behind research, but no node unlocks it.`);
  }
  for (const a of getUniversalActions()) if (!a.costs?.length) add("warn", "Universal actions", `${a.title} has no action cost.`);

  // ---- Events
  const producedMemories = new Set(getMemories().map((m) => norm(m.label)));
  const allEffects = [];
  for (const e of events) {
    for (const c of e.choices ?? []) for (const ef of c.effects ?? []) allEffects.push({ e, ef });
    for (const ef of e.petition?.success ?? []) allEffects.push({ e, ef });
    for (const ef of e.petition?.failure ?? []) allEffects.push({ e, ef });
  }
  for (const { ef } of allEffects) if (ef.type === "remember" && ef.text) producedMemories.add(norm(ef.text));
  const queuedTargets = new Set();
  for (const { e, ef } of allEffects) {
    if (EFFECT_FACTION.has(ef.type) && ef.factionId && !factionIds.has(ef.factionId)) add("error", "Events", `${e.title}: a choice affects a faction that no longer exists.`);
    if (EFFECT_EVENT.has(ef.type)) {
      if (!ef.eventId || !eventIds.has(ef.eventId)) add("error", "Events", `${e.title}: a choice points at an event that doesn't exist.`);
      else queuedTargets.add(ef.eventId);
    }
  }
  for (const f of factions) {
    if (f.storyHighEventId) queuedTargets.add(f.storyHighEventId);
    if (f.storyLowEventId) queuedTargets.add(f.storyLowEventId);
  }
  let randomPool = 0;
  for (const e of events) {
    const type = e.type ?? "single";
    if (!e.title) add("warn", "Events", "An event has no title.");
    if (type === "multiscreen" && !(e.pages ?? []).length) add("error", "Events", `${e.title} is a slideshow with no pages.`);
    if (type === "questline" && !(e.stages ?? []).length) add("error", "Events", `${e.title} is a quest line with no stages.`);
    if (type === "petition" && !factionIds.has(e.petition?.factionId)) add("error", "Events", `${e.title} is a petition with no faction asking.`);
    for (const id of e.featuredFactionIds ?? []) if (!factionIds.has(id)) add("warn", "Events", `${e.title} features a faction that no longer exists.`);
    for (const c of e.factionConditions ?? []) if (c.factionId && !factionIds.has(c.factionId)) add("error", "Events", `${e.title} checks a faction that no longer exists, so it can never come up at random.`);
    for (const text of e.requiresMemories ?? []) {
      if (!producedMemories.has(norm(text))) add("warn", "Events", `${e.title} needs the Kingdom History Choice "${text}", but nothing ever adds it.`);
    }
    if (e.queueOnly && !queuedTargets.has(e.id)) add("warn", "Events", `${e.title} never comes up at random, and nothing lines it up, so it will only appear if you pick it by hand.`);
    if (!e.queueOnly) randomPool += 1;
    if (/you die/i.test(JSON.stringify(e.outcomes ?? []))) add("warn", "Events", `${e.title} still has placeholder outcome text.`);
  }
  add(randomPool < 8 ? "warn" : "ok", "Events", `${randomPool} event${randomPool === 1 ? "" : "s"} can come up at random${randomPool < 8 ? ". Aim for 10–12 so players don't see repeats early." : "."}`);

  // ---- Factions
  for (const f of factions) {
    const tier = tierOf(f);
    if (f.rivalId && !factionIds.has(f.rivalId)) add("warn", "Factions", `${f.name}'s rival no longer exists.`);
    const ladder = f.ladder ?? {};
    const steps = Object.keys(ladder).filter((k) => ladder[k]);
    for (const s of steps) if (Number(s) < tier.min || Number(s) > tier.max) add("warn", "Factions", `${f.name} has a ${s} step, outside its ${tier.min} to +${tier.max} range. It will never apply.`);
    if (tier.id === "main" && !steps.length) {
      if (f.effectHigh || f.effectLow) add("warn", "Factions", `${f.name} only has effects at +3 and -3. Give it a ladder so its happiness matters sooner.`);
      else add("warn", "Factions", `${f.name} has no happiness ladder, so its happiness changes nothing.`);
    }
    if (f.storyHighEventId && !eventIds.has(f.storyHighEventId)) add("error", "Factions", `${f.name}'s top-of-track story event doesn't exist.`);
    if (f.storyLowEventId && !eventIds.has(f.storyLowEventId)) add("error", "Factions", `${f.name}'s bottom-of-track story event doesn't exist.`);
  }
  const names = new Set(factions.map((f) => norm(f.name).replace(/^the\s+/, "")));
  if (names.has("settlers") && events.some((e) => /\bthe citizens\b/i.test(`${e.body ?? ""} ${JSON.stringify(e.choices ?? [])}`))) {
    add("warn", "Factions", 'Some events say "the Citizens", but the faction is called the Settlers.');
  }

  // ---- Leftover test settings
  if (getIgnoreGmKwCosts()) add("warn", "Before you play", '"Costs no KW" is on in GM Tools.');
  if (Number(getResearchPoints()) > 100) add("warn", "Before you play", `There are ${getResearchPoints()} research points banked. That looks like test data.`);
  if (getKingdomTurn() > 1) add("warn", "Before you play", `The kingdom is on turn ${getKingdomTurn()}. If this is a fresh campaign, reset it.`);
  if (Object.values(getQuestlineProgress() ?? {}).some((v) => v > 0)) add("warn", "Before you play", "A quest line has already been advanced.");

  // ---- Pictures
  if (checkImages) {
    const pics = new Map();
    const addPic = (src, where) => {
      const s = String(src ?? "").trim();
      if (!s || s.startsWith("data:")) return;
      if (!pics.has(s)) pics.set(s, where);
    };
    for (const b of buildings) addPic(b.tileImage, `Building ${b.name}`);
    for (const d of domains) addPic(d.portrait, `Domain ${d.name}`);
    for (const f of factions) {
      addPic(f.portrait, `Faction ${f.name}`);
      addPic(leaderOf(f).portrait, `Leader of ${f.name}`);
    }
    for (const e of events) {
      addPic(e.art, `Event ${e.title}`);
      for (const p of e.pages ?? []) addPic(p.art, `Event ${e.title} (a page)`);
      for (const s of e.stages ?? []) addPic(s.art, `Event ${e.title} (a stage)`);
    }
    for (const n of nodes) addPic(n.icon, `Research node ${n.name}`);
    const broken = await findBrokenImages([...pics.keys()]);
    for (const src of broken) add("warn", "Pictures", `${pics.get(src)}: the picture doesn't load (${src}).`);
    if (!broken.length) add("ok", "Pictures", `All ${pics.size} pictures load.`);
  }

  if (!out.some((r) => r.level !== "ok")) add("ok", "Content", "No problems found.");
  return out;
}

function findBrokenImages(srcs) {
  const check = (src) =>
    new Promise((resolve) => {
      const img = new Image();
      const timer = setTimeout(() => resolve(null), 8000);
      img.onload = () => {
        clearTimeout(timer);
        resolve(null);
      };
      img.onerror = () => {
        clearTimeout(timer);
        resolve(src);
      };
      img.src = src;
    });
  // A few at a time, so a big kingdom doesn't fire hundreds at once.
  const queue = [...srcs];
  const broken = [];
  const worker = async () => {
    while (queue.length) {
      const r = await check(queue.shift());
      if (r) broken.push(r);
    }
  };
  return Promise.all(Array.from({ length: 6 }, worker)).then(() => broken);
}

/* ------------------------------------------------------------------ */
/* System test                                                          */
/* ------------------------------------------------------------------ */

/** Returns [{ level, area, text }]. Always puts the world back. */
export async function systemTest() {
  const out = [];
  const pass = (area, text) => out.push({ level: "ok", area, text });
  const fail = (area, text) => out.push({ level: "error", area, text });
  const step = async (area, fn) => {
    try {
      await fn();
    } catch (err) {
      console.error(`PF2e Revamped Kingdoms | Health check: ${area} failed`, err);
      fail(area, err?.message ?? String(err));
    }
  };

  const api = game.modules.get(MODULE_ID)?.api;
  const snapshot = api?.getSnapshot?.();
  if (!snapshot) return [{ level: "error", area: "System test", text: "Couldn't take a backup, so the test didn't run." }];
  const seenBefore = getSeenReportId();
  const extras = {
    turnBaseline: getTurnBaseline(),
    lastTurnReport: getLastTurnReport(),
    activeEventChoice: getActiveEventChoice(),
    lastPatchBackup: getLastPatchBackup(),
    patchLog: getPatchLog()
  };

  // Every chat message the test makes is deleted afterwards.
  const createdMessages = [];
  const hookId = Hooks.on("createChatMessage", (msg) => createdMessages.push(msg.id));
  const openedApps = [];

  try {
    // 1. Every window opens and draws.
    await step("Windows", async () => {
      for (const key of ["open", "openConfig", "openFullConfig", "openFullResearchTree"]) {
        const before = new Set(foundry.applications.instances?.values?.() ?? []);
        await api[key]?.();
        await new Promise((r) => setTimeout(r, 400));
        for (const app of foundry.applications.instances?.values?.() ?? []) if (!before.has(app)) openedApps.push(app);
      }
      const ids = ["revamped-kingdom-app", "rk-configuration", "revamped-kingdom-config", "revamped-research-tree"];
      const missing = ids.filter((id) => !document.getElementById(id));
      if (missing.length) throw new Error(`These windows didn't open: ${missing.join(", ")}`);
      pass("Windows", "Kingdom, Configuration and Research Tree windows all open and draw.");
    });

    // 2. Income, including the Merchants Guild rule.
    await step("Income", async () => {
      const defs = getBuildings();
      const plain = computeDistrictIncome({ placed: [], defs });
      if (plain.total !== 0) throw new Error("An empty map earned KW.");
      const guild = defs.find((b) => b.charterRule === "civic-variety");
      const house = defs.find((b) => Number(b.kwPerTurn) > 0);
      const civic = defs.filter((b) => (b.traits ?? []).some((t) => /^\[?civi[cl]\]?$/i.test(String(t).trim())) && !(Number(b.kwPerTurn) > 0));
      const sceneId = canvas?.scene?.id ?? game.scenes?.contents?.[0]?.id;
      const grid = game.scenes?.get(sceneId)?.grid;
      if (!guild || !house || civic.length < 2 || !grid) {
        pass("Income", "Basic income works. (The Merchants Guild test was skipped: it needs the Guild, an earning building, two [Civic] buildings and a scene.)");
        return;
      }
      const centre = { i: 50, j: 50 };
      const around = grid.getAdjacentOffsets(centre);
      const rec = (def, o) => ({ key: `${o.i},${o.j}`, i: o.i, j: o.j, buildingId: def.id, sceneId, turnsRemaining: 0 });
      const placed = [rec(house, centre), rec(guild, around[0]), rec(civic[0], around[1]), rec(civic[1], around[2]), rec(civic[0], around[3])];
      const result = computeDistrictIncome({ placed, defs });
      const row = result.rows.find((r) => r.detail);
      if (!row || row.total !== 2) throw new Error(`The Guild district should earn 2 KW (two different Civic neighbours, one repeated) but earned ${row?.total ?? "nothing"}.`);
      pass("Income", `The Merchants Guild counts neighbours correctly (${house.name} next to ${civic[0].name}, ${civic[1].name} and a second ${civic[0].name}: +2 KW).`);
    });

    // 3. Patches apply and the backup is taken.
    await step("Patches", async () => {
      const plan = planPatch({ patch: "rk-patch", label: "Health check", changes: [{ op: "set", in: "kingdom", field: "kwDelta", value: 7 }, { op: "set", in: "buildings", id: "__missing__", field: "cost", value: 1 }] });
      if (plan.lines.length !== 1 || plan.problems.length !== 1) throw new Error("The patch preview didn't sort good and bad changes correctly.");
      await savePlan({ label: "Health check" }, plan);
      if (getKingdomState().kwDelta !== 7) throw new Error("The patch didn't save.");
      if (!getLastPatchBackup()?.snapshot) throw new Error("No backup was taken before the patch.");
      pass("Patches", "A patch previews, applies, and takes a backup first.");
    });

    // 4. The text editor keeps formatting and strips anything unsafe.
    await step("Text editor", async () => {
      const cleaned = cleanHTML('<p>Hi <b>there</b> <span class="rk-fx-wave">wave</span><script>alert(1)</script><img src=x onerror=alert(1)><span style="color:red">x</span></p>');
      if (/script|onerror|<img|style=/i.test(cleaned)) throw new Error("Unsafe content got through the cleaner.");
      if (!/<b>there<\/b>/.test(cleaned) || !/rk-fx-wave/.test(cleaned)) throw new Error("The cleaner removed formatting it should keep.");
      pass("Text editor", "Formatting and effects are kept, unsafe content is removed.");
    });

    // 5. A full End Turn, ending in debt with a faction present.
    await step("End Turn", async () => {
      const factions = getFactions();
      const f = factions[0];
      if (!f) throw new Error("There are no factions to test with.");
      f.present = true;
      f.happiness = 0;
      await setFactions(factions);
      await setKingdomState({ ...getKingdomState(), kw: -20, kwDelta: 0 });
      const turnBefore = getKingdomTurn();
      await api.endTurnForTest();
      if (getKingdomTurn() !== turnBefore + 1) throw new Error("The turn counter didn't move on.");
      const report = getLastTurnReport();
      if (!report?.id || report.turn !== turnBefore) throw new Error("No turn report was made.");
      const after = getFactions().find((x) => x.id === f.id);
      if (after.happiness !== -1) throw new Error(`Ending in debt should drop ${f.name} to -1, but it's at ${after.happiness}.`);
      if (!report.sections?.some((s) => s.rows?.some((r) => /debt/i.test(r.label)))) throw new Error("The report doesn't mention the debt.");
      if (getTurnBaseline()?.turn !== turnBefore + 1) throw new Error("The next turn's starting snapshot wasn't taken.");
      pass("End Turn", "End Turn moves the turn on, applies the debt penalty, writes the report and starts the next turn's snapshot.");
    });

    // 6. The Merchants' credit ladder: the rules on their own, then a real
    //    End Turn with the Merchants unhappy and the treasury in debt.
    await step("Merchants' credit", async () => {
      const m = (happiness) => [{ id: "t", name: "Test Merchants", present: true, tier: "main", happiness, ladderRule: "merchant-credit" }];
      const run = (kw, h) => {
        const st = { kw };
        return { st, r: applyCreditAtEndTurn(st, m(h), -999) };
      };
      let t = run(-3, 2);
      if (t.st.kw !== -2 || !t.r.waivePenalty) throw new Error(`At +2 and 3 KW in debt, expected +1 KW and no penalty; got ${t.st.kw} KW, penalty ${t.r.waivePenalty ? "waived" : "applied"}.`);
      t = run(-(CREDIT_LIMIT + 3), 3);
      if (t.r.waivePenalty) throw new Error("Debt past the credit limit should still cost mood.");
      t = run(-1, -2);
      if (t.st.kw !== -1 - 1 - LOAN_CALL) throw new Error(`At -2 in debt, expected -1 and -${LOAN_CALL} KW; ended at ${t.st.kw}.`);
      t = run(4, -2);
      if (t.st.kw !== 3) throw new Error("At -2 but not in debt, only the -1 KW should apply.");
      t = run(0, 0);
      if (t.st.kw !== 0 || t.r.rows.length) throw new Error("At 0 mood nothing should happen.");
      if (halfPrice(7) !== 4 || halfPrice(10) !== 5) throw new Error("Half price should round up (7 → 4, 10 → 5).");
      if (halfPriceEligible({ name: "Milestone Obelisk", grantsBonusActionSlot: true })) throw new Error("Milestone Obelisks shouldn't get the half-price deal.");

      const factions = getFactions();
      const f = factions[0];
      for (const x of factions) x.ladderRule = "";
      f.present = true;
      f.happiness = -2;
      f.ladderRule = "merchant-credit";
      await setFactions(factions);
      await setKingdomState({ ...getKingdomState(), kw: -20, kwDelta: 0 });
      await api.endTurnForTest();
      const report = getLastTurnReport();
      if (!report.sections?.some((s) => s.rows?.some((r) => /called in a loan/i.test(r.label)))) throw new Error("End Turn didn't call in the Merchants' loan.");
      pass("Merchants' credit", "±1 KW, the line of credit, its limit, loans called in, half price rounding and the Obelisk exclusion all work, and End Turn uses them.");
    });
  } finally {
    Hooks.off("createChatMessage", hookId);
    // Put everything back.
    try {
      await api.restoreBackup(snapshot);
      await setTurnBaseline(extras.turnBaseline);
      await setLastTurnReport(extras.lastTurnReport);
      await setActiveEventChoice(extras.activeEventChoice);
      await setLastPatchBackup(extras.lastPatchBackup);
      await setPatchLog(extras.patchLog);
      out.push({ level: "ok", area: "Clean-up", text: "Your world was put back exactly as it was." });
    } catch (err) {
      console.error("PF2e Revamped Kingdoms | Health check couldn't restore the world", err);
      out.push({ level: "error", area: "Clean-up", text: `Couldn't put everything back (${err.message}). Restore your latest backup from GM Tools.` });
    }
    // The test turn's report popup goes away, and the "seen" marker goes
    // back to what it was, so your real last report behaves as before.
    for (const el of document.querySelectorAll(".rk-report")) el.remove();
    setSeenReportId(seenBefore);
    const ids = createdMessages.filter((id) => game.messages.get(id));
    if (ids.length) await ChatMessage.deleteDocuments(ids).catch(() => {});
    for (const app of openedApps) if (app.id !== "rk-configuration") app.close?.();
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* The dialog                                                           */
/* ------------------------------------------------------------------ */

export async function runHealthCheck() {
  if (!game.user.isGM) return;
  const others = game.users.filter((u) => u.active && !u.isGM).length;
  const choice = await foundry.applications.api.DialogV2.wait({
    window: { title: "Health check", icon: "fa-solid fa-stethoscope" },
    classes: ["pf2e-rk-dialog", "rk-health-dialog"],
    position: { width: 560 },
    content: `<p><strong>Content check</strong> reads your whole kingdom and lists anything broken or unreachable. It changes nothing.</p>
      <p><strong>Full test</strong> also plays a short automatic turn: windows, income, patches, the text editor, End Turn and the Merchants' credit ladder. It takes a backup first and puts everything back afterwards.</p>
      ${others ? `<p class="rk-health-warn"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> ${others} player${others === 1 ? " is" : "s are"} logged in. They'd see the test turn for a few seconds. Run the full test when they're offline.</p>` : ""}`,
    buttons: [
      { action: "content", label: "Content check", icon: "fa-solid fa-list-check", default: true },
      { action: "full", label: "Full test", icon: "fa-solid fa-flask-vial" }
    ],
    rejectClose: false
  }).catch(() => null);
  if (!choice) return;

  ui.notifications.info("Running the health check…");
  const results = await contentCheck();
  if (choice === "full") results.push(...(await systemTest()));
  await showResults(results, choice === "full");
}

async function showResults(results, full) {
  const order = { error: 0, warn: 1, ok: 2 };
  const sorted = [...results].sort((a, b) => order[a.level] - order[b.level]);
  const errors = results.filter((r) => r.level === "error").length;
  const warns = results.filter((r) => r.level === "warn").length;
  const icon = { error: "fa-circle-xmark", warn: "fa-triangle-exclamation", ok: "fa-circle-check" };
  const summary = errors ? `${errors} problem${errors === 1 ? "" : "s"} to fix` : warns ? "No errors" : "All clear";
  const plain = sorted.map((r) => `[${r.level.toUpperCase()}] ${r.area}: ${r.text}`).join("\n");

  await foundry.applications.api.DialogV2.wait({
    window: { title: `Health check: ${summary}`, icon: "fa-solid fa-stethoscope" },
    classes: ["pf2e-rk-dialog", "rk-health-dialog"],
    position: { width: 680 },
    content: `<p class="rk-health-summary"><span class="rk-health-pill rk-health-pill--error">${errors} error${errors === 1 ? "" : "s"}</span><span class="rk-health-pill rk-health-pill--warn">${warns} warning${warns === 1 ? "" : "s"}</span><span class="rk-health-pill rk-health-pill--ok">${results.length - errors - warns} fine</span>${full ? "" : " <small>(content only)</small>"}</p>
      <ul class="rk-health-list">${sorted
        .map((r) => `<li class="rk-health-item rk-health-item--${r.level}"><i class="fa-solid ${icon[r.level]}" aria-hidden="true"></i><span><b>${escapeHTML(r.area)}</b> ${escapeHTML(r.text)}</span></li>`)
        .join("")}</ul>`,
    buttons: [
      {
        action: "copy",
        label: "Copy results",
        icon: "fa-solid fa-copy",
        callback: async () => {
          try {
            await navigator.clipboard.writeText(plain);
            ui.notifications.info("Results copied. Paste them to Claude if anything needs fixing.");
          } catch {
            ui.notifications.warn("Couldn't copy automatically. The results are also in the browser console (F12).");
          }
          return "copy";
        }
      },
      { action: "close", label: "Close", icon: "fa-solid fa-check", default: true }
    ],
    rejectClose: false
  }).catch(() => null);
  console.info(`PF2e Revamped Kingdoms | Health check results\n${plain}`);
}
