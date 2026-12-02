/* ------------------------------------------------------------------ */
/* District income                                                      */
/*                                                                      */
/* One place that works out what every built district pays at the end  */
/* of a turn, so the KW badge, the End Turn confirmation and the turn   */
/* report always agree. It also applies charter rules, such as the      */
/* Merchants Guild's "variety pays".                                    */
/* ------------------------------------------------------------------ */

import { getBuildings, getPlacedBuildings } from "./data.js";

/** Charter rules a building can carry (Buildings tab → Charter rule). */
export const CHARTER_RULES = [
  { id: "", label: "None" },
  {
    id: "civic-variety",
    label: "Variety pays (Merchants Guild)",
    hint: "Districts in its settlement that would make KW instead make +1 KW for each unique adjacent [Civic] district."
  }
];

/* [Civic] is the trait; [Civil] is accepted too, so a slip in a tag
   doesn't quietly stop a building counting. */
const CIVIC_TRAITS = new Set(["civic", "civil"]);
const isCivic = (def) => (def?.traits ?? []).some((t) => CIVIC_TRAITS.has(String(t).trim().toLowerCase().replace(/[[\]]/g, "")));
const isBuilt = (p) => (p.turnsRemaining ?? 0) <= 0;
const SWITCH_FLAGS = new Set(["adjacency-bonus", "adjacency-requirement", "happiness-threshold"]);

/** Neighbouring hex keys ("i,j") of a placed district, from its own
 *  scene's grid, so it works whichever scene the GM is looking at. */
function neighbourKeys(record) {
  const scene = (record.sceneId && game.scenes?.get(record.sceneId)) || canvas?.scene;
  const grid = scene?.grid ?? canvas?.grid;
  try {
    return (grid?.getAdjacentOffsets?.({ i: record.i, j: record.j }) ?? []).map((o) => `${o.i},${o.j}`);
  } catch {
    return [];
  }
}

/** Groups built districts into settlements: districts that touch each
 *  other, on the same scene, belong to the same settlement. */
function settlements(placed) {
  const byKey = new Map(placed.map((p) => [`${p.sceneId ?? ""}|${p.key}`, p]));
  const seen = new Set();
  const groups = [];
  for (const start of placed) {
    const id = `${start.sceneId ?? ""}|${start.key}`;
    if (seen.has(id)) continue;
    const group = [];
    const queue = [start];
    seen.add(id);
    while (queue.length) {
      const p = queue.shift();
      group.push(p);
      for (const k of neighbourKeys(p)) {
        const nid = `${p.sceneId ?? ""}|${k}`;
        const n = byKey.get(nid);
        if (n && !seen.has(nid)) {
          seen.add(nid);
          queue.push(n);
        }
      }
    }
    groups.push(group);
  }
  return groups;
}

/**
 * What every built district pays this turn.
 * Returns { total, rows: [{ name, count, total, detail? }], checks: [text] }
 *  - rows group ordinary income by building, and list charter districts
 *    one by one with how many [Civic] neighbours they counted.
 *  - checks are reminders for the GM: on/off conditions written in a
 *    building's text that the module can't test for itself.
 */
export function computeDistrictIncome({ placed = getPlacedBuildings(), defs = getBuildings() } = {}) {
  const defsById = new Map(defs.map((b) => [b.id, b]));
  const built = placed.filter(isBuilt);
  const groups = settlements(built);
  const rows = [];
  const checks = [];
  const grouped = new Map();
  let total = 0;

  for (const group of groups) {
    const charter = group.map((p) => defsById.get(p.buildingId)).find((d) => d?.charterRule === "civic-variety");
    const keyMap = new Map(group.map((p) => [p.key, p]));

    for (const p of group) {
      const def = defsById.get(p.buildingId);
      const base = Number(def?.kwPerTurn) || 0;
      if (base <= 0) continue;

      if (charter) {
        const civicTypes = new Set();
        for (const k of neighbourKeys(p)) {
          const n = keyMap.get(k);
          const nd = n && defsById.get(n.buildingId);
          if (nd && isCivic(nd) && !(Number(nd.kwPerTurn) > 0)) civicTypes.add(nd.id);
        }
        const kw = civicTypes.size;
        total += kw;
        const names = [...civicTypes].map((id) => defsById.get(id)?.name ?? "?");
        rows.push({
          name: `${def.name} (${charter.name})`,
          count: 1,
          total: kw,
          detail: names.length ? `${names.length} Civic neighbour${names.length === 1 ? "" : "s"}: ${names.join(", ")}` : "No Civic neighbours"
        });
        if ((def.flags ?? []).some((f) => SWITCH_FLAGS.has(f))) {
          checks.push(`${def.name} in the ${charter.name} settlement: its own on/off conditions still apply. Check them.`);
        }
        continue;
      }

      total += base;
      const row = grouped.get(def.id) ?? { name: def.name, count: 0, total: 0 };
      row.count += 1;
      row.total += base;
      grouped.set(def.id, row);
    }
  }
  rows.unshift(...grouped.values());
  return { total, rows, checks: [...new Set(checks)] };
}
