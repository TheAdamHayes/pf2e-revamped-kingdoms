/* ------------------------------------------------------------------ */
/* End-of-turn report                                                   */
/*                                                                      */
/* When a kingdom turn starts we keep a small snapshot of the kingdom   */
/* (KW, research, faction moods, hexes, districts, history). When the   */
/* GM ends the turn, the difference between that snapshot and now, plus */
/* the end-of-turn income, becomes a report that every client shows     */
/* once, ledger-style, before everyone moves on to the next Decide.     */
/* ------------------------------------------------------------------ */

import {
  MODULE_ID,
  escapeHTML,
  getKingdomTurn,
  getKingdomState,
  getResearchPoints,
  getFactions,
  getMemories,
  getClaimedHexes,
  getPlacedBuildings,
  getBuildings,
  getTurnBaseline,
  setTurnBaseline,
  getLastTurnReport
} from "./data.js";

const SEEN_KEY = `${MODULE_ID}.seenTurnReport`;

/** What the kingdom looks like right now, in the shape the report compares. */
export function snapshotKingdom() {
  return {
    turn: getKingdomTurn(),
    takenAt: Date.now(),
    kw: Number(getKingdomState()?.kw) || 0,
    research: Number(getResearchPoints()) || 0,
    factions: getFactions().map((f) => ({
      id: f.id,
      name: f.name,
      happiness: Number(f.happiness) || 0,
      present: !!f.present
    })),
    memories: getMemories().filter((m) => !m.hidden).map((m) => m.label),
    claimedHexes: getClaimedHexes().length,
    districts: getPlacedBuildings().map((p) => p.buildingId)
  };
}

/** Makes sure there's a snapshot for the turn we're on. Called by the
 *  active GM when the world loads, so the very first report after an
 *  update still has something to compare against. */
export async function ensureTurnBaseline() {
  if (!game.user?.isGM) return;
  const baseline = getTurnBaseline();
  if (baseline?.turn === getKingdomTurn()) return;
  await setTurnBaseline(snapshotKingdom());
}

export async function startNewBaseline() {
  await setTurnBaseline(snapshotKingdom());
}

/** KW the GM changes by hand (the KW editor, the balance update) is kept
 *  apart from KW spent or earned in play, so the report can say which. */
export async function recordGmAdjustment(delta) {
  const amount = Number(delta) || 0;
  if (!amount || !game.user?.isGM) return;
  const baseline = getTurnBaseline();
  if (baseline?.turn !== getKingdomTurn()) return;
  baseline.gmAdjust = (Number(baseline.gmAdjust) || 0) + amount;
  await setTurnBaseline(baseline);
}

/** Notes what a KW change was for, so the report can list it by name. */
export async function noteKw(label, kw) {
  if (!kw || !game.user?.isGM) return;
  const baseline = getTurnBaseline();
  if (baseline?.turn !== getKingdomTurn()) return;
  (baseline.ledger ??= []).push({ label, kw });
  await setTurnBaseline(baseline);
}

const signed = (n) => (n > 0 ? `+${n}` : `${n}`);
const toneOf = (n) => (n > 0 ? "good" : n < 0 ? "bad" : "neutral");

/** Rows for everything that changed during the turn, before end-of-turn
 *  income. `before` is the turn's baseline, `now` a fresh snapshot. */
export function duringTurnRows(before, now) {
  const rows = [];
  if (!before || before.turn !== now.turn) return rows;

  const gmAdjust = Number(before.gmAdjust) || 0;
  if (gmAdjust) {
    rows.push({ icon: "fa-pen-to-square", label: "GM adjustments", value: gmAdjust, unit: "KW", tone: "neutral" });
  }
  const named = new Map();
  for (const { label, kw } of before.ledger ?? []) {
    const r = named.get(label) ?? { kw: 0, times: 0 };
    r.kw += Number(kw) || 0;
    r.times += 1;
    named.set(label, r);
  }
  let rest = now.kw - (before.kw ?? now.kw) - gmAdjust;
  for (const [label, r] of named) {
    rest -= r.kw;
    if (r.kw) rows.push({ icon: "fa-coins", label, detail: r.times > 1 ? `\u00d7${r.times}` : undefined, value: r.kw, unit: "KW", tone: toneOf(r.kw) });
  }
  if (rest) {
    rows.push({ icon: "fa-coins", label: rest > 0 ? "KW earned from actions and events" : "KW spent on actions and events", value: rest, unit: "KW", tone: toneOf(rest) });
  }

  const rpChange = now.research - (before.research ?? now.research);
  if (rpChange) {
    rows.push({
      icon: "fa-flask",
      label: rpChange > 0 ? "Research points gained" : "Research points spent",
      value: rpChange,
      unit: "RP",
      tone: rpChange > 0 ? "good" : "neutral"
    });
  }

  const beforeFactions = new Map((before.factions ?? []).map((f) => [f.id, f]));
  for (const f of now.factions) {
    const was = beforeFactions.get(f.id);
    if (!was) continue;
    if (!was.present && f.present) rows.push({ icon: "fa-door-open", label: `${f.name} joined the kingdom`, tone: "good" });
    if (was.present && !f.present) rows.push({ icon: "fa-person-walking-arrow-right", label: `${f.name} left the kingdom`, tone: "bad" });
    const moodChange = f.happiness - was.happiness;
    if (moodChange) {
      rows.push({
        icon: moodChange > 0 ? "fa-face-smile" : "fa-face-frown",
        label: `${f.name}`,
        detail: `mood now ${signed(f.happiness)}`,
        value: moodChange,
        unit: "mood",
        tone: toneOf(moodChange)
      });
    }
  }

  const hexChange = now.claimedHexes - (before.claimedHexes ?? now.claimedHexes);
  if (hexChange > 0) rows.push({ icon: "fa-flag-checkered", label: hexChange === 1 ? "Hex claimed" : "Hexes claimed", value: hexChange, unit: "", tone: "good" });
  if (hexChange < 0) rows.push({ icon: "fa-flag", label: hexChange === -1 ? "Hex lost" : "Hexes lost", value: hexChange, unit: "", tone: "bad" });

  // Districts placed this turn, by building
  const names = new Map(getBuildings().map((b) => [b.id, b.name]));
  const count = (list) => list.reduce((m, id) => m.set(id, (m.get(id) ?? 0) + 1), new Map());
  const was = count(before.districts ?? []);
  for (const [id, n] of count(now.districts)) {
    const added = n - (was.get(id) ?? 0);
    if (added > 0) rows.push({ icon: "fa-trowel-bricks", label: `${names.get(id) ?? "District"} started`, count: added, tone: "good" });
  }

  const knew = new Set(before.memories ?? []);
  for (const label of now.memories) {
    if (!knew.has(label)) rows.push({ icon: "fa-book-bookmark", label: "Kingdom History Choice", detail: label, tone: "neutral" });
  }
  return rows;
}

/* ------------------------------------------------------------------ */
/* Showing it                                                           */
/* ------------------------------------------------------------------ */

/** For the Health check, which must leave "which report you've seen" as it found it. */
export function getSeenReportId() {
  return seenReportId();
}
export function setSeenReportId(id) {
  try {
    if (id) localStorage.setItem(SEEN_KEY, id);
    else localStorage.removeItem(SEEN_KEY);
  } catch {
    // nothing to put back
  }
}

function seenReportId() {
  try {
    return localStorage.getItem(SEEN_KEY);
  } catch {
    return null;
  }
}
function markSeen(id) {
  try {
    localStorage.setItem(SEEN_KEY, id);
  } catch {
    // private mode or blocked storage — it'll just show again next time
  }
}

/** Whether this person still has the newest report to read. */
export function reportWaiting(report = getLastTurnReport()) {
  return !!report?.id && seenReportId() !== report.id;
}
/** "Begin Turn": they've read it. */
export function beginTurn(report) {
  markSeen(report.id);
}

/** A short version for the chat log, so there's a record of every turn. */
export function reportChatHTML(report) {
  const lines = [];
  for (const s of report.sections ?? []) {
    for (const r of s.rows ?? []) {
      const v = typeof r.value === "number" ? ` <b>${signed(r.value)}${r.unit ? ` ${escapeHTML(r.unit)}` : ""}</b>` : r.count ? ` <b>&times;${r.count}</b>` : "";
      lines.push(`<li>${escapeHTML(r.label)}${r.detail ? ` <em>(${escapeHTML(r.detail)})</em>` : ""}${v}</li>`);
    }
  }
  const treasury =
    typeof report.kwStart === "number"
      ? `${report.kwStart} &rarr; <b>${report.kwEnd} KW</b>`
      : `<b>${report.kwEnd} KW</b>`;
  return `<div class="rk-report-chat">
    <h3>End of turn ${report.turn}</h3>
    ${lines.length ? `<ul>${lines.join("")}</ul>` : "<p>A quiet turn.</p>"}
    <p class="rk-report-chat__total">Treasury: ${treasury}</p>
  </div>`;
}
