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
  const kwChange = now.kw - (before.kw ?? now.kw) - gmAdjust;
  if (kwChange) {
    rows.push({
      icon: "fa-coins",
      label: kwChange > 0 ? "KW earned from actions and events" : "KW spent on actions and events",
      value: kwChange,
      unit: "KW",
      tone: toneOf(kwChange)
    });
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

function rowHTML(row, i) {
  const value =
    typeof row.value === "number"
      ? `<span class="rk-report__value rk-report__value--${row.tone}">${signed(row.value)}${row.unit ? ` <small>${escapeHTML(row.unit)}</small>` : ""}</span>`
      : row.count
        ? `<span class="rk-report__value rk-report__value--${row.tone}">&times;${row.count}</span>`
        : `<span class="rk-report__value rk-report__value--${row.tone}"><i class="fa-solid ${row.tone === "bad" ? "fa-xmark" : "fa-check"}" aria-hidden="true"></i></span>`;
  return `<li class="rk-report__row rk-report__row--${row.tone}" style="--i:${i}">
    <span class="rk-report__icon" aria-hidden="true"><i class="fa-solid ${escapeHTML(row.icon ?? "fa-circle")}"></i></span>
    <span class="rk-report__label">${escapeHTML(row.label)}${row.detail ? `<small>${escapeHTML(row.detail)}</small>` : ""}</span>
    ${value}
  </li>`;
}

/** Shows the latest report over the Kingdom window if this client hasn't
 *  seen it yet. `onDone` runs when the player moves on. */
export function maybeShowTurnReport(rootEl, onDone) {
  const report = getLastTurnReport();
  if (!report?.id || !rootEl) return;
  if (seenReportId() === report.id) return;
  if (rootEl.querySelector(".rk-report")) return;
  showTurnReport(rootEl, report, onDone);
}

export function showTurnReport(rootEl, report, onDone) {
  let i = 0;
  const sections = (report.sections ?? [])
    .filter((s) => s.rows?.length)
    .map(
      (s) => `<section class="rk-report__section">
        <h3>${escapeHTML(s.title)}</h3>
        <ul>${s.rows.map((r) => rowHTML(r, i++)).join("")}</ul>
      </section>`
    )
    .join("");
  const kwStart = report.kwStart;
  const kwEnd = report.kwEnd ?? 0;
  const net = typeof kwStart === "number" ? kwEnd - kwStart : null;

  const overlay = document.createElement("div");
  overlay.className = "rk-report";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-labelledby", "rk-report-title");
  overlay.style.setProperty("--rows", String(i));
  overlay.innerHTML = `
    <div class="rk-report__panel">
      <header class="rk-report__head">
        <span class="rk-report__kicker">${escapeHTML(report.kingdomName ?? "The kingdom")} &middot; Turn ${report.turn}</span>
        <h2 id="rk-report-title">End of turn ${report.turn}</h2>
      </header>
      <div class="rk-report__ledger">
        ${sections || `<p class="rk-report__quiet">A quiet turn. Nothing much changed.</p>`}
      </div>
      <div class="rk-report__total">
        <span class="rk-report__total-label"><i class="fa-solid fa-sack-dollar" aria-hidden="true"></i> Treasury</span>
        <span class="rk-report__total-value">
          ${typeof kwStart === "number" ? `<span class="rk-report__from">${kwStart}</span><i class="fa-solid fa-arrow-right" aria-hidden="true"></i>` : ""}
          <b class="rk-report__count" data-to="${kwEnd}">${typeof kwStart === "number" ? kwStart : kwEnd}</b> KW
          ${net !== null ? `<span class="rk-report__net rk-report__net--${toneOf(net)}">${signed(net)}</span>` : ""}
        </span>
      </div>
      <button type="button" class="rk-report__go">Begin turn ${report.nextTurn ?? report.turn + 1} <i class="fa-solid fa-arrow-right" aria-hidden="true"></i></button>
    </div>`;

  const host = rootEl.querySelector(".window-content") ?? rootEl;
  host.appendChild(overlay);

  const counter = overlay.querySelector(".rk-report__count");
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  let raf = null;
  const finishCount = () => {
    if (raf) cancelAnimationFrame(raf);
    raf = null;
    counter.textContent = String(kwEnd);
    overlay.classList.add("is-done");
  };
  const startCount = () => {
    const from = Number(counter.textContent) || 0;
    if (reduced || from === kwEnd) return finishCount();
    const t0 = performance.now();
    const dur = Math.min(1600, 300 + Math.abs(kwEnd - from) * 60);
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur);
      const eased = 1 - Math.pow(1 - k, 3);
      counter.textContent = String(Math.round(from + (kwEnd - from) * eased));
      if (k < 1) raf = requestAnimationFrame(step);
      else finishCount();
    };
    raf = requestAnimationFrame(step);
  };
  // Rows tick in one after another; the treasury counts up after them.
  const countDelay = reduced ? 0 : 350 + i * 140;
  const countTimer = setTimeout(startCount, countDelay);

  const close = () => {
    clearTimeout(countTimer);
    if (raf) cancelAnimationFrame(raf);
    markSeen(report.id);
    overlay.classList.add("is-closing");
    setTimeout(() => overlay.remove(), reduced ? 0 : 220);
    document.removeEventListener("keydown", onKey, true);
    onDone?.();
  };
  const onKey = (ev) => {
    if (!overlay.isConnected) return document.removeEventListener("keydown", onKey, true);
    if (ev.key === "Escape" || ev.key === "Enter") {
      ev.preventDefault();
      ev.stopPropagation();
      if (!overlay.classList.contains("is-done")) {
        overlay.classList.add("is-skipped");
        clearTimeout(countTimer);
        finishCount();
      } else close();
    }
  };
  document.addEventListener("keydown", onKey, true);

  // Clicking the panel while it's still animating skips to the end.
  overlay.querySelector(".rk-report__panel").addEventListener("click", (ev) => {
    if (ev.target.closest(".rk-report__go")) return;
    if (!overlay.classList.contains("is-done")) {
      overlay.classList.add("is-skipped");
      clearTimeout(countTimer);
      finishCount();
    }
  });
  overlay.querySelector(".rk-report__go").addEventListener("click", close);
  overlay.querySelector(".rk-report__go").focus({ preventScroll: true });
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
