/* ------------------------------------------------------------------ */
/* The three-turn tutorial: what's allowed while it runs.               */
/*                                                                      */
/* Saved as { on, jobs: { [domainId]: userId }, back: snapshot,         */
/* prior }. "prior" means there was already a kingdom here, which comes */
/* back when the tutorial is over. The hints on each player's screen    */
/* live in ui/tutorial-part.js.                                         */
/* ------------------------------------------------------------------ */
import { MODULE_ID, getDomains, getKingdomTurn, getUniversalActions } from "./data.js";
import { shortRole } from "./role-name.js";

export const tutorialState = () => game.settings.get(MODULE_ID, "tutorial") ?? {};
export const setTutorial = (v) => game.settings.set(MODULE_ID, "tutorial", v);
/** 1, 2 or 3 while the tutorial is running, otherwise 0. */
export function lesson() {
  const t = tutorialState();
  if (!t.on) return 0;
  const n = getKingdomTurn();
  return n >= 1 && n <= 3 ? n : 0;
}

/** Each job's one action for turn 1, found by what it does first and by
 *  name second, so renamed actions still work. */
const FIRST = [
  ["treasurer", "set-taxes", /set taxes/i],
  ["general", "", /^advance$/i],
  ["warden", "mark-reconnoitered", /^explore$/i],
  ["magister", "", /^research$/i],
  ["architect", "", /build a district/i],
  ["quartermaster", "wartime-efforts", /wartime/i]
];
export const jobKey = (domain) => FIRST.find(([k]) => `${domain?.id} ${shortRole(domain?.name)}`.toLowerCase().includes(k))?.[0] ?? "";
export function firstAction(domain) {
  const rule = FIRST.find(([k]) => k === jobKey(domain));
  const all = [...(domain?.abilities ?? []), ...getUniversalActions()];
  const a = (rule && (all.find((x) => rule[2].test(x.title)) ?? (rule[1] && all.find((x) => x.interactionType === rule[1])))) || domain?.abilities?.[0];
  return a ? { ...a, costs: [(a.costs?.length ? a.costs : [1])[0]] } : null;
}
export const firstCost = (domainId) => firstAction(getDomains().find((d) => d.id === domainId))?.costs[0] ?? 1;

/** Districts go up first, and anything the factions dislike goes last, so
 *  each thing that needs something else comes after it. */
export function lessonOrder(entries, n) {
  const arch = (e) => jobKey({ id: e.seat, name: e.domain }) === "architect";
  const weight = (e) => {
    const build = /build a district/i.test(e.action);
    if (n === 1) return arch(e) ? 0 : 1;
    if (build && !arch(e)) return 0;
    if (arch(e)) return 1;
    return e.interactionType === "wartime-efforts" ? 3 : 2;
  };
  return entries.map((e, i) => [e, i]).sort((a, b) => weight(a[0]) - weight(b[0]) || a[1] - b[1]).map(([e]) => e);
}
