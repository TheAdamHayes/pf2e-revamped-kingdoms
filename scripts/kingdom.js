/* ------------------------------------------------------------------ */
/* The Kingdom window, and who tells whom when something changes.       */
/* ------------------------------------------------------------------ */
import {
  MODULE_ID,
  canWriteWorld,
  getDomains,
  getUniversalActions,
  getResolveState,
  setResolveState,
  getDecideState,
  setDecideState,
  isDomainResearchUnlocked
} from "./data.js";
import { reduceDecide, liveRules } from "./decide.js";
import { favourActions } from "./factions.js";
import { onOpSaved } from "./ops.js";
import { finishTurn, onTurnSaved, turnDialog } from "./turn.js";
import { KingdomConfigApp } from "./kingdom-config.js";
import { StageApp } from "./ui/stage-app.js";
import { ConfigApp, openConfig } from "./ui/config-view.js";
import { KingdomView } from "./ui/kingdom-view.js";
import { refreshMap } from "./ui/map-view.js";

const { ApplicationV2 } = foundry.applications.api;

/* Tracks every currently-open window from this module — both the main
   Kingdom app and the GM Config app — so minimize/restore (used while a
   Claim Hex / Build District picker is up) can affect all of them, and
   so a GM's saved edits can push a live refresh to Kingdom windows
   without anyone needing to reload the page. */
const openWindows = new Set();

export function registerModuleWindow(app) {
  openWindows.add(app);
}

export function unregisterModuleWindow(app) {
  openWindows.delete(app);
}

/* Many actions change two or three settings in a row and each one asks
   for a refresh; on remote clients several socket "refresh" messages can
   land together too. Re-rendering the whole window for every one of
   those was most of the "it stutters after I click" feel. Requests made
   in the same moment now collapse into a single render on the next
   frame. */
let kingdomRefreshQueued = false;

export function refreshAllKingdomApps() {
  if (kingdomRefreshQueued) return;
  kingdomRefreshQueued = true;
  const run = () => {
    kingdomRefreshQueued = false;
    renderKingdomWindowsNow();
  };
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(run);
  else setTimeout(run, 0);
}

/** Opens a module window, or brings the existing one forward if it's
 *  already open. These windows use fixed ids, so a second copy would
 *  fight the first for the same id. */
export function focusOrOpen(AppClass, options = {}) {
  const id = AppClass.DEFAULT_OPTIONS?.id;
  const existing = id ? foundry.applications.instances?.get(id) : null;
  if (existing?.rendered) {
    existing.maximize?.();
    if (typeof existing.bringToFront === "function") existing.bringToFront();
    else existing.bringToTop?.();
    return existing;
  }
  const app = new AppClass(options);
  app.render(true);
  return app;
}

function renderKingdomWindowsNow() {
  refreshMap();
  for (const app of openWindows) {
    if (app instanceof RevampedKingdomApp) app.view?.redraw();
    else if (app instanceof ConfigApp) app.view.redraw();
    else if (app instanceof KingdomConfigApp) app.render();
  }
}

export function broadcastRefresh() {
  game.socket.emit(`module.${MODULE_ID}`, { action: "refresh" });
}
/** Something was saved: redraw here and everywhere else. */
export function everythingChanged() {
  refreshAllKingdomApps();
  broadcastRefresh();
}
onOpSaved(everythingChanged);
onTurnSaved(everythingChanged);

/** The Kingdom window currently being opened or shown, so a quick double
 *  click on the launcher can't open two of them before the first has
 *  finished drawing. Cleared when the window closes. */
let kingdomAppInstance = null;

export const kingdomWindow = () => [...openWindows].find((w) => w instanceof RevampedKingdomApp) ?? kingdomAppInstance;

/** Opens this person's Kingdom window, or brings it back to the front,
 *  and optionally turns it to one of the three stages. */
export function openOrFocusKingdomApp(tab) {
  let app = kingdomWindow();
  if (!app) {
    app = new RevampedKingdomApp();
    kingdomAppInstance = app;
    if (tab) app.switchToTab(tab);
    app.render(true);
    return app;
  }
  app.maximize?.();
  if (typeof app.bringToFront === "function") app.bringToFront();
  else app.bringToTop?.();
  if (tab) app.switchToTab(tab);
  app.view.redraw();
  return app;
}

export function minimizeAllModuleWindows() {
  for (const app of openWindows) app.minimize?.();
}

export function restoreAllModuleWindows() {
  for (const app of openWindows) app.maximize?.();
}

/* ------------------------------------------------------------------ */
/* Decide: picks, seals and who holds which role                        */
/* ------------------------------------------------------------------ */

/** Builds a timeline entry from the live domain/ability data, so the
 *  description and buttons always come from the GM's own definitions —
 *  never from whatever a client happened to send. Same shape entries
 *  have always had. */
export function buildResolveEntry(domainId, title, cost) {
  const domain = getDomains().find((d) => d.id === domainId);
  if (!domain) return null;
  if (domain.researchLocked && !isDomainResearchUnlocked(domain.id)) return null;
  const ability =
    (domain.abilities ?? []).find((a) => a.title === title) ??
    getUniversalActions().find((a) => a.title === title) ??
    favourActions().find((a) => a.title === title);
  if (!ability) return null;
  const costs = ability.costs?.length ? ability.costs : [1];
  const chosenCost = costs.includes(cost) ? cost : costs[0];
  return {
    id: foundry.utils.randomID(),
    domain: domain.name,
    art: domain.portrait,
    action: ability.title,
    description: ability.description ?? "",
    cost: chosenCost,
    kwEffect: ability.kwEffect ?? 0,
    happinessFactionId: ability.happinessFactionId ?? null,
    happinessEffect: ability.happinessEffect ?? 0,
    interactionType: ability.interactionType ?? "generic",
    playerEffect: ability.playerEffect ?? null,
    reminderMessage: ability.reminderMessage ?? null,
    resolved: false
  };
}

/* Changes are saved one at a time, in the order they arrive. Without the
   queue, two quick clicks could both read the old state and the second
   would wipe out the first. */
let decideQueue = Promise.resolve();

export function applyDecideOp(op) {
  const run = decideQueue.then(() => saveDecideOp(op));
  decideQueue = run.catch(() => {});
  return run;
}

/** Returns false if the change isn't allowed, "picks" if only the banners
 *  changed, or "timeline" if the Resolve timeline changed as well. */
async function saveDecideOp(op) {
  const resolve = getResolveState();
  if (op?.type === "unseal" && resolve.resolving) return false;
  const next = reduceDecide(getDecideState(), op, liveRules());
  if (!next) return false;

  if (op.type === "seal") {
    const entries = next.seats[op.domainId].picks.map((p) => buildResolveEntry(op.domainId, p.title, p.cost)).filter(Boolean);
    if (!entries.length) return false;
    resolve.entries.push(...entries.map((e) => ({ ...e, seat: op.domainId, heldBy: next.seats[op.domainId].user ?? null })));
    await setResolveState(resolve);
  } else if (op.type === "unseal") {
    resolve.entries = resolve.entries.filter((e) => e.seat !== op.domainId || e.resolved);
    await setResolveState(resolve);
  }
  await setDecideState(next);
  return op.type === "seal" || op.type === "unseal" ? "timeline" : "picks";
}

/** A pick that wasn't allowed after all: put the screen back. */
export function rejectDecideOp(id) {
  for (const app of openWindows) if (app instanceof RevampedKingdomApp) app.view.rejected(id);
}

/** Saves a change and tells everyone. Runs on the GM's computer. */
export async function commitDecideOp(op) {
  const changed = await applyDecideOp(op);
  const message = changed === "timeline" ? { action: "refresh" } : { action: "decide", rejected: changed ? null : op.id };
  game.socket.emit(`module.${MODULE_ID}`, message);
  refreshAllKingdomApps();
  if (message.rejected) rejectDecideOp(message.rejected);
  return !!changed;
}

export async function requestDecideOp(op) {
  if (canWriteWorld()) return commitDecideOp(op);
  if (!game.users?.activeGM) {
    ui.notifications.warn("The GM needs to be connected to record that.");
    return false;
  }
  game.socket.emit(`module.${MODULE_ID}`, { action: "decideOp", op });
  return true;
}

/* ------------------------------------------------------------------ */
/* The window                                                           */
/* ------------------------------------------------------------------ */
export class RevampedKingdomApp extends StageApp {
  static DEFAULT_OPTIONS = {
    id: "revamped-kingdom-app",
    window: { title: "Kingdom Management" }
  };

  constructor(options = {}) {
    super(options);
    this.view = new KingdomView({
      decide: requestDecideOp,
      toMap: (job, entry) => game.modules.get(MODULE_ID)?.api?.startMapJob?.(job, entry),
      config: (section) => openConfig(section),
      endTurn: async () => {
        if (await finishTurn()) this.switchToTab("decide");
      },
      turnClick: () => turnDialog(() => this.view.setState({ pane: "t", written: true })),
      pull: (tab) => game.user.isGM && game.socket.emit(`module.${MODULE_ID}`, { action: "pullToScreen", tab })
    });
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    registerModuleWindow(this);
  }
  _onClose(options) {
    super._onClose?.(options);
    unregisterModuleWindow(this);
    if (kingdomAppInstance === this) kingdomAppInstance = null;
  }

  switchToTab(tab) {
    if (["decide", "resolve", "event"].includes(tab)) this.view.goTab(tab);
  }

  /** Runs End Turn exactly as the button does, minus the question.
   *  Only for the Health check's system test. */
  static async endTurnForTest() {
    await finishTurn({ ask: false });
  }
}
