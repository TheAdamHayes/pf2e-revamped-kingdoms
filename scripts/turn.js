/* ------------------------------------------------------------------ */
/* Ending a kingdom turn: everything that ticks over, in order.          */
/* ------------------------------------------------------------------ */
import { lesson } from "./tutorial.js";
import { MODULE_ID, escapeHTML, getBonusActionSlots, getBuildings, getDecideState, getFactions, getKingdomName, getKingdomState, getKingdomTurn, getLastTurnReport, getPetitions, getPlacedBuildings, getResearchNodes, getResearchPoints, getResolveState, getTurnBaseline, setActiveEventChoice, setActiveEventId, setActiveEventPage, setBonusActionSlots, setDecideState, setFactions, setKingdomState, setKingdomTurn, setLastTurnReport, setPlacedBuildings, setResearchPoints, setResolveState } from "./data.js";
import { checkStoryArcs, clampHappiness, ladderRows, lostActions, tickPetitions, tierOf, tradeIncome, tradeIncomeRows, whisperGM } from "./factions.js";
import { computeDistrictIncome } from "./income.js";
import { applyCreditAtEndTurn } from "./merchant-credit.js";
import { duringTurnRows, reportChatHTML, snapshotKingdom, startNewBaseline } from "./turn-report.js";
import { clearPicks, holderOf, shortRole } from "./decide.js";
import { nodeReady, say } from "./ops.js";
import { landIncome } from "./map-ops.js";

let saved = () => {};
/** kingdom.js hands over how to redraw everything (avoids an import loop). */
export function onTurnSaved(fn) {
  saved = fn;
}

function stripTags(html) {
  const d = document.createElement("div");
  d.innerHTML = html ?? "";
  return d.textContent.trim();
}


export async function finishTurn({ ask = true } = {}) {
  if (!game.user.isGM) return false;
  if (ask && !(await confirmFinishTurn())) return false;
  const endingTurn = getKingdomTurn();
  const baseline = getTurnBaseline();
  const before = snapshotKingdom();
  const duringRows = duringTurnRows(baseline, before);
  const kwStart = baseline?.turn === endingTurn ? Number(baseline.kw) || 0 : null;

  const kingdomState = getKingdomState();
  const buildingDefs = getBuildings();
  const defsById = new Map(buildingDefs.map((b) => [b.id, b]));
  const placed = getPlacedBuildings();
  const incomeRows = [];
  const newsRows = [];

  // Income from finished buildings, grouped by building for the report
  // (charter districts listed one by one with their neighbour count).
  const districtIncome = computeDistrictIncome({ placed, defs: buildingDefs });
  const land = landIncome();
  const buildingIncome = districtIncome.total + land.reduce((n, r) => n + r.total, 0);

  // Storage buildings (Bank, or anything else given storageCapacity)
  // pay their bonus each turn they're kept completely full — actually
  // enforced now rather than being manual/GM-tracked flavor text.
  const storageIncome = placed.reduce((sum, p) => {
    const def = defsById.get(p.buildingId);
    const capacity = def?.storageCapacity ?? 0;
    if (capacity > 0 && (p.storedKw ?? 0) >= capacity) return sum + (def.storageBonusKw ?? 0);
    return sum;
  }, 0);

  const study = landIncome("rp");
  if (study.length) {
    const gained = study.reduce((n, r) => n + r.total, 0);
    await setResearchPoints(Math.max(0, getResearchPoints() + gained));
    for (const r of study) newsRows.push({ icon: "fa-flask", label: r.name, detail: r.count > 1 ? `\u00d7${r.count}` : undefined, value: r.total, unit: "RP", tone: "good" });
  }

  const trade = tradeIncomeRows();
  const tradeTotal = trade.reduce((sum, r) => sum + r.total, 0);

  if (kingdomState.kwDelta) {
    incomeRows.push({ icon: "fa-scale-balanced", label: "Regular income and upkeep", value: kingdomState.kwDelta, unit: "KW", tone: kingdomState.kwDelta > 0 ? "good" : "bad" });
  }
  for (const r of [...districtIncome.rows, ...land]) {
    incomeRows.push({
      icon: r.detail ? "fa-scale-unbalanced-flip" : "fa-landmark",
      label: r.name,
      detail: r.detail ?? (r.count > 1 ? `\u00d7${r.count}` : undefined),
      value: r.total,
      unit: "KW",
      tone: r.total > 0 ? "good" : "neutral"
    });
  }
  for (const c of districtIncome.checks) newsRows.push({ icon: "fa-clipboard-check", label: "Check", detail: c, tone: "neutral" });
  if (storageIncome) incomeRows.push({ icon: "fa-vault", label: "Full storage bonus", value: storageIncome, unit: "KW", tone: "good" });
  for (const r of trade) incomeRows.push({ icon: "fa-ship", label: `Trade with ${r.name}`, value: r.total, unit: "KW", tone: "good" });

  kingdomState.kw += kingdomState.kwDelta + buildingIncome + storageIncome + tradeTotal;

  // Automated ladders (Merchants' credit): ±1 KW, loans called in when
  // in debt, and a line of credit that can waive the debt penalty.
  const credit = applyCreditAtEndTurn(kingdomState, getFactions(), endingTurn);
  for (const { section, ...row } of credit.rows) (section === "income" ? incomeRows : newsRows).push(row);
  delete kingdomState.merchantDeal;
  await setKingdomState(kingdomState);

  // Ending a turn in debt upsets everyone: every faction in the kingdom
  // drops one mood step (unless the Merchants' line of credit covers it).
  if (kingdomState.kw < 0 && !credit.waivePenalty) {
    const all = getFactions();
    let hit = 0;
    for (const f of all) {
      if (!f.present) continue;
      const next = clampHappiness(f, (f.happiness ?? 0) - 1);
      if (next !== f.happiness) hit += 1;
      f.happiness = next;
    }
    await setFactions(all);
    newsRows.push({ icon: "fa-sack-xmark", label: "The treasury is in debt", detail: `Every faction loses 1 mood${hit ? "" : " (all were already at the bottom)"}`, tone: "bad" });
  }

  let bonusSlotsGranted = 0;
  for (const p of placed) {
    const wasUnderConstruction = (p.turnsRemaining ?? 0) > 0;
    if ((p.turnsRemaining ?? 0) > 0) p.turnsRemaining -= 1;
    if ((p.unavailableTurns ?? 0) > 0) p.unavailableTurns -= 1;

    if (wasUnderConstruction && (p.turnsRemaining ?? 0) <= 0) {
      const def = defsById.get(p.buildingId);
      newsRows.push({ icon: "fa-house-circle-check", label: `${def?.name ?? "A district"} finished building`, tone: "good" });
      // Milestone Obelisk (or anything else tagged this way): the
      // permanent +1 action slot is granted the moment construction
      // actually finishes, not just when it's placed under construction.
      if (def?.grantsBonusActionSlot) bonusSlotsGranted += 1;
    }
  }
  await setPlacedBuildings(placed);

  if (bonusSlotsGranted > 0) {
    await setBonusActionSlots(getBonusActionSlots() + bonusSlotsGranted);
    newsRows.push({ icon: "fa-bolt", label: "Extra kingdom action every turn", value: bonusSlotsGranted, unit: "", tone: "good" });
  }

  // Transformations (the Architect's) tick down and complete too.
  const completedTransformations = (await game.modules.get(MODULE_ID)?.api?.completeDueTransformations?.()) ?? [];
  for (const c of completedTransformations) {
    newsRows.push({ icon: "fa-arrows-rotate", label: `${c.name} transformation finished`, tone: "good" });
  }

  // Petitions run down a turn (any that run out fail), then any faction
  // that's just hit the top or bottom of its track lines up its story.
  const expired = await tickPetitions();
  for (const { petition, summary } of expired) {
    newsRows.push({ icon: "fa-hourglass-end", label: `${petition.title} ran out of time`, detail: summary || undefined, tone: "bad" });
    await say(`<strong>${escapeHTML(petition.title)}</strong> ran out of time. ${escapeHTML(summary)}`);
  }
  const arcs = await checkStoryArcs();
  for (const a of arcs) newsRows.push({ icon: "fa-book-open", label: `${a.faction}: "${a.title}" is ready to run`, tone: "neutral" });
  if (arcs.length) {
    await whisperGM(
      `<p>${arcs.map((a) => `<strong>${escapeHTML(a.faction)}</strong>: "${escapeHTML(a.title)}" is lined up in the event picker.`).join("<br>")}</p>`
    );
  }
  // An unhappy faction can cost everyone an action in the turn that's starting.
  await setKingdomState({ ...getKingdomState(), fewerActions: lostActions().reduce((n, l) => n + l.amount, 0) });
  await setKingdomTurn(endingTurn + 1);

  // Who did what, by job.
  const jobs = new Map();
  for (const e of getResolveState().entries) {
    const role = shortRole(e.domain);
    const name = e.heldBy ? holderOf({ user: e.heldBy })?.name ?? "" : "";
    const p = jobs.get(role) ?? { role, name, acts: [] };
    const a = p.acts.find((x) => x.t === e.action);
    if (a) a.n += 1;
    else p.acts.push({ t: e.action, n: 1 });
    jobs.set(role, p);
  }
  const people = [...jobs.values()];

  await setResolveState({ entries: [], locked: false, resolving: false, step: 0 });
  // the tutorial hands out the jobs, until its last turn, when everyone
  // also needs enough RP to unlock something
  if (lesson() === 3) {
    const nodes = getResearchNodes();
    const cheap = Math.min(...nodes.filter((n) => nodeReady(n, nodes)).map((n) => Number(n.cost) || 0));
    if (Number.isFinite(cheap) && getResearchPoints() < cheap) await setResearchPoints(cheap);
  }
  await setDecideState(lesson() === 3 ? { seats: {}, ops: [] } : clearPicks(getDecideState()));
  await setActiveEventId("");
  await setActiveEventPage(0);
  await setActiveEventChoice({});
  await game.settings.set(MODULE_ID, "eventKeyPerson", "");

  // Mood effects in play going into the new turn, so nobody has to read
  // every ladder at the table.
  const moodRows = [];
  for (const f of getFactions()) {
    if (!f.present) continue;
    for (const r of ladderRows(f)) {
      if (!r.inEffect) continue;
      moodRows.push({ icon: r.step > 0 ? "fa-face-smile" : "fa-face-frown", label: `${f.name} at ${r.label}`, detail: stripTags(r.text), tone: r.step > 0 ? "good" : "bad" });
    }
  }

  // How everyone's feelings moved over the turn, for the report's tracks.
  const then = new Map((baseline?.turn === endingTurn ? baseline.factions ?? [] : before.factions).map((f) => [f.id, f.happiness]));
  const moods = getFactions()
    .filter((f) => f.present)
    .map((f) => ({
      id: f.id,
      name: f.name,
      from: then.get(f.id) ?? f.happiness ?? 0,
      to: f.happiness ?? 0,
      max: tierOf(f).max,
      steps: ladderRows(f).filter((r) => r.inEffect).map((r) => ({ step: r.step, text: r.text }))
    }));

  const report = {
    id: foundry.utils.randomID(),
    turn: endingTurn,
    nextTurn: endingTurn + 1,
    kingdomName: getKingdomName(),
    createdAt: Date.now(),
    kwStart,
    kwEnd: getKingdomState().kw,
    moods,
    people,
    sections: [
      { title: "During the turn", rows: duringRows },
      { title: "Income", rows: incomeRows },
      { title: "News", rows: newsRows },
      { title: "Mood effects in play", rows: moodRows }
    ]
  };
  await setLastTurnReport(report);
  await startNewBaseline();
  try {
    await ChatMessage.create({ speaker: { alias: "Kingdom" }, content: reportChatHTML(report) });
  } catch (err) {
    console.warn("PF2e Revamped Kingdoms | Couldn't post the turn report to chat", err);
  }

  saved();
  return true;
}


/** One look at what Finish Turn is about to do before it does it — it
 *  clears the timeline and the event and moves every timer on, so a
 *  stray click used to cost a whole turn's bookkeeping. */
async function confirmFinishTurn() {
  const kingdomState = getKingdomState();
  const defsById = new Map(getBuildings().map((b) => [b.id, b]));
  const placed = getPlacedBuildings();
  let income = (kingdomState.kwDelta ?? 0) + computeDistrictIncome({ placed }).total + landIncome().reduce((n, r) => n + r.total, 0);
  const finishing = [];
  for (const p of placed) {
    const def = defsById.get(p.buildingId);
    const capacity = def?.storageCapacity ?? 0;
    if (capacity > 0 && (p.storedKw ?? 0) >= capacity) income += def.storageBonusKw ?? 0;
    if ((p.turnsRemaining ?? 0) === 1) finishing.push(def?.name ?? "A district");
  }
  income += tradeIncome();
  const unresolved = getResolveState().entries.filter((e) => !e.resolved).length;
  const sign = income >= 0 ? "+" : "";
  const due = getPetitions().filter((p) => (p.turnsLeft ?? 1) <= 1);

  const lines = [
    `<p>The kingdom gains <strong>${sign}${income} KW</strong> (${kingdomState.kw} &rarr; ${kingdomState.kw + income}).</p>`
  ];
  if (finishing.length) lines.push(`<p>Finishing this turn: ${finishing.map(escapeHTML).join(", ")}.</p>`);
  if (unresolved) {
    lines.push(
      `<p><em>${unresolved} action${unresolved === 1 ? " is" : "s are"} still unticked on the timeline.</em></p>`
    );
  }
  if (due.length) {
    lines.push(`<p>Running out of time, and will fail: ${due.map((p) => escapeHTML(p.title)).join(", ")}.</p>`);
  }
  lines.push("<p>The timeline and this turn's event will be cleared, and everyone gets the turn report.</p>");

  return foundry.applications.api.DialogV2.confirm({
    window: { title: "Finish the kingdom turn?" },
    classes: ["pf2e-rk-dialog"],
    content: lines.join("")
  }).catch(() => false);
}


/** The turn badge: players see the last report; the GM can also change
 *  the turn number (e.g. back to 1 after testing). */
export async function turnDialog(openReport) {
  if (game.user.isGM) {
    const current = getKingdomTurn();
    const hasReport = !!getLastTurnReport()?.id;
    const choice = await foundry.applications.api.DialogV2.wait({
      window: { title: "Kingdom turn" },
      classes: ["pf2e-rk-dialog"],
      position: { width: 380 },
      content: `<p>It's turn <strong>${current}</strong>. Set a different turn number, or look at the last turn's report.</p>
        <label style="display:flex;align-items:center;gap:8px">Turn
          <input type="number" name="turn" min="1" step="1" value="${current}" style="width:6em" autofocus>
        </label>
        <p class="hint" style="font-size:0.85em;opacity:0.8">Changing the number doesn't undo or replay anything. It just relabels the current turn and starts its report fresh from what the kingdom has now.</p>`,
      buttons: [
        {
          action: "set",
          label: "Set turn",
          icon: "fa-solid fa-hourglass-half",
          default: true,
          callback: (event, button) => ({ action: "set", turn: parseInt(button.form.elements.turn.value, 10) })
        },
        ...(hasReport ? [{ action: "report", label: "Last turn's report", icon: "fa-solid fa-scroll", callback: () => ({ action: "report" }) }] : [])
      ],
      rejectClose: false
    }).catch(() => null);
    if (!choice) return;
    if (choice.action === "set") {
      const turn = choice.turn;
      if (!Number.isFinite(turn) || turn < 1) {
        ui.notifications.warn("The turn has to be a whole number, 1 or more.");
        return;
      }
      if (turn === current) return;
      await setKingdomTurn(turn);
      await startNewBaseline();
      ui.notifications.info(`It's now turn ${turn}.`);
      saved();
      return;
    }
  }
  const report = getLastTurnReport();
  if (!report?.id) {
    ui.notifications.info("No turn has been ended yet.");
    return;
  }
  openReport();
}

