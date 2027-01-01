/* ------------------------------------------------------------------ */
/* Balance update (December 2026)                                       */
/*                                                                      */
/* New worlds get these changes from the defaults in data.js. Existing  */
/* worlds keep whatever they saved, so this patches them in place: each */
/* change is its own tick box, and nothing else the GM wrote is touched. */
/* ------------------------------------------------------------------ */

import {
  MODULE_ID,
  getDomains,
  setDomains,
  getUniversalActions,
  setUniversalActions,
  getBuildings,
  setBuildings,
  getTransformations,
  setTransformations,
  getResearchNodes,
  setResearchNodes,
  getKingdomState,
  setKingdomState,
  DEFAULT_DOMAINS,
  DEFAULT_UNIVERSAL_ACTIONS,
  DEFAULT_BUILDINGS,
  DEFAULT_TRANSFORMATIONS,
  DEFAULT_RESEARCH_NODES,
  REFINED_BUILDINGS,
  OBELISK_BUILDINGS
} from "./data.js";
import { recordGmAdjustment } from "./turn-report.js";
import { MERCHANT_CREDIT_LADDER } from "./merchant-credit.js";
import { getFactions, setFactions, getEvents, setEvents } from "./data.js";

const clone = (v) => foundry.utils.deepClone(v);

const MERCHANTS_GUILD_TEXT =
  "<p>This is a charter building. Only one charter building may be present in a settlement.</p>" +
  "<p>Whilst this building is in a settlement the following effects apply to that settlement:</p>" +
  "<ul><li>Whenever a district would produce KW, it instead produces an amount of KW at the start of the Kingdom Turn in accordance with this charter building's effect.</li>" +
  "<li>A district produces +1 KW at the start of the Kingdom Turn for each unique district with the [Civic] trait that is adjacent to it.</li></ul>";
const norm = (s) => String(s ?? "").trim().toLowerCase();
/** How many times "citizens" appears in text people read (ids skipped). */
function countCitizens() {
  let n = 0;
  const walk = (v, key = "") => {
    if (typeof v === "string") {
      if (!/id$|ids$|^id/i.test(key)) n += (v.match(/\bcitizens\b/gi) ?? []).length;
    } else if (Array.isArray(v)) v.forEach((x) => walk(x, key));
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, k);
  };
  walk(getEvents());
  walk(getFactions());
  return n;
}
const findMerchants = (factions) =>
  factions.find((f) => f.id === "merchants") ?? factions.find((f) => /merchant/i.test(f.name ?? "") && (f.tier ?? "main") === "main") ?? null;
const defaultAbility = (domainId, title) =>
  clone(DEFAULT_DOMAINS.find((d) => d.id === domainId)?.abilities.find((a) => a.title === title));

/** Adds an ability to a domain (or replaces one by title). Returns a line
 *  for the summary, or null when that domain isn't in this world. */
function putAbility(domains, domainId, ability, { replaceTitle = null } = {}) {
  const domain = domains.find((d) => d.id === domainId);
  if (!domain || !ability) return null;
  domain.abilities ??= [];
  const existing = domain.abilities.findIndex((a) => norm(a.title) === norm(ability.title));
  if (existing !== -1) {
    domain.abilities[existing] = { ...domain.abilities[existing], ...ability };
    return `${domain.name}: updated ${ability.title}`;
  }
  const old = replaceTitle ? domain.abilities.findIndex((a) => norm(a.title) === norm(replaceTitle)) : -1;
  if (old !== -1) {
    domain.abilities[old] = ability;
    return `${domain.name}: ${replaceTitle} replaced by ${ability.title}`;
  }
  domain.abilities.push(ability);
  return `${domain.name}: added ${ability.title}`;
}

export const BALANCE_CHANGES = [
  {
    id: "treasury",
    label: "Set the treasury to 10 KW, with +1 KW base income a turn",
    detail: "Overwrites the KW you have now.",
    async apply(log) {
      const state = getKingdomState();
      await recordGmAdjustment(10 - (Number(state.kw) || 0));
      state.kw = 10;
      state.kwDelta = 1;
      await setKingdomState(state);
      log.push("Treasury set to 10 KW, +1 KW a turn");
    }
  },
  {
    id: "decoration",
    label: "Decoration: +1 happiness once when built (to +2), not every turn",
    async apply(log) {
      const buildings = getBuildings();
      const deco = buildings.find((b) => b.id === "decoration");
      const def = DEFAULT_BUILDINGS.find((b) => b.id === "decoration");
      if (!deco || !def) return;
      deco.effect = def.effect;
      deco.traits = clone(def.traits);
      await setBuildings(buildings);
      log.push("Decoration rules updated");
    }
  },
  {
    id: "levy",
    label: "Levy Taxes: 1 action for one faction (3 for all)",
    async apply(log, ctx) {
      const line = putAbility(ctx.domains, "treasurer", defaultAbility("treasurer", "Levy Taxes"));
      if (line) log.push(line);
    }
  },
  {
    id: "festival",
    label: "Host a Festival: 3 actions",
    async apply(log) {
      const actions = getUniversalActions();
      const fest = actions.find((a) => norm(a.title) === "host a festival");
      if (!fest) return;
      fest.costs = [3];
      await setUniversalActions(actions);
      log.push("Host a Festival now takes 3 actions");
    }
  },
  {
    id: "general",
    label: "General: Collect Bounties replaces Scout",
    async apply(log, ctx) {
      const line = putAbility(ctx.domains, "general", defaultAbility("general", "Collect Bounties"), { replaceTitle: "Scout" });
      if (line) log.push(line);
    }
  },
  {
    id: "warden",
    label: "Warden: add Forage (+1 KW with a Reconnoitered hex)",
    async apply(log, ctx) {
      const line = putAbility(ctx.domains, "warden", defaultAbility("warden", "Forage"));
      if (line) log.push(line);
    }
  },
  {
    id: "magister",
    label: "Magister: add Sell Divinations (2 actions, +1 KW)",
    async apply(log, ctx) {
      const line = putAbility(ctx.domains, "magister", defaultAbility("magister", "Sell Divinations"));
      if (line) log.push(line);
    }
  },
  {
    id: "architect",
    label: "Architect: add Salvage (next district costs 1 KW less)",
    detail: "Also reconnects the Transform, Upgrade and Move buttons in Resolve if they've come unhooked.",
    async apply(log, ctx) {
      const line = putAbility(ctx.domains, "architect", defaultAbility("architect", "Salvage"));
      if (line) log.push(line);
      // Rewritten Architect abilities can lose the interactionType that
      // shows their button during Resolve; put it back by title.
      const architect = ctx.domains.find((d) => d.id === "architect");
      const hooks = [
        [/transform|special modif/i, "apply-transformation"],
        [/upgrade/i, "upgrade-building"],
        [/move a district/i, "move-district"]
      ];
      for (const ability of architect?.abilities ?? []) {
        if (ability.interactionType && ability.interactionType !== "generic") continue;
        const hook = hooks.find(([re]) => re.test(ability.title ?? ""));
        if (hook) {
          ability.interactionType = hook[1];
          log.push(`${architect.name}: ${ability.title} button reconnected`);
        }
      }
    }
  },
  {
    id: "refined",
    label: "Add the Refined transformations for Housing and Wood Mills",
    detail: "If your research tree has no node for them, they're available straight away.",
    async apply(log) {
      const buildings = getBuildings();
      for (const b of REFINED_BUILDINGS) if (!buildings.some((x) => x.id === b.id)) buildings.push(clone(b));
      await setBuildings(buildings);

      const nodes = getResearchNodes();
      const transformations = getTransformations();
      for (const t of DEFAULT_TRANSFORMATIONS) {
        if (transformations.some((x) => x.id === t.id)) continue;
        const gated = nodes.some((n) => n.grantsTransformationId === t.id);
        transformations.push({ ...clone(t), researchLocked: gated });
      }
      await setTransformations(transformations);
      log.push("Refined Housing and Refined Wood Mills added (Architect → Special Modifications)");
    }
  },
  {
    id: "merchants-guild",
    label: "Merchants Guild: variety pays (and tag Civic buildings)",
    detail: "Gives your Merchants Guild the new charter rule and text, updates its research node to match, and adds [Civic] to Parish, Bank, Town Hall, the 5 KW School, Guild Library and Community Garden.",
    available: () => getBuildings().some((b) => /merchants?\s+guild/i.test(b.name ?? "")),
    async apply(log) {
      const buildings = getBuildings();
      const guild = buildings.find((b) => /merchants?\s+guild/i.test(b.name ?? ""));
      if (!guild) return;
      guild.charterRule = "civic-variety";
      guild.effect = MERCHANTS_GUILD_TEXT;
      guild.traits = [...new Set([...(guild.traits ?? []), "Charter"])];
      const civicNames = [/^parish$/i, /^bank$/i, /^town hall$/i, /^guild library$/i, /community garden/i];
      let tagged = 0;
      for (const b of buildings) {
        const isSchool = /^school$/i.test(b.name ?? "") && (Number(b.cost) || 0) >= 3;
        if (!isSchool && !civicNames.some((re) => re.test(b.name ?? ""))) continue;
        if ((Number(b.kwPerTurn) || 0) > 0) continue;
        if ((b.traits ?? []).some((t) => /^\[?civic\]?$/i.test(t))) continue;
        b.traits = [...(b.traits ?? []), "Civic"];
        tagged += 1;
      }
      await setBuildings(buildings);
      const nodes = getResearchNodes();
      const node = nodes.find((n) => n.grantsBuildingId === guild.id);
      if (node) {
        node.description = MERCHANTS_GUILD_TEXT;
        await setResearchNodes(nodes);
      }
      log.push(`Merchants Guild now uses "variety pays"; ${tagged} building${tagged === 1 ? "" : "s"} tagged [Civic]`);
    }
  },
  {
    id: "merchant-credit",
    label: "Give the Merchants the credit ladder (automated)",
    detail: "Replaces their happiness ladder with the credit ladder and switches on its automation: ±1 KW, a 5 KW line of credit at +2, loans called in at -2, a half-price building at +3.",
    available: () => !!findMerchants(getFactions()),
    unavailableText: "No Merchants faction found in this world.",
    async apply(log) {
      const factions = getFactions();
      const f = findMerchants(factions);
      if (!f) return;
      f.ladder = { ...MERCHANT_CREDIT_LADDER };
      f.effectHigh = MERCHANT_CREDIT_LADDER[3];
      f.effectLow = MERCHANT_CREDIT_LADDER["-3"];
      f.ladderRule = "merchant-credit";
      await setFactions(factions);
      log.push(`${f.name}: credit ladder added and automated`);
    }
  },
  {
    id: "citizens-to-settlers",
    defaultOn: true,
    label: 'Change "Citizens" to "Settlers" in events and factions',
    detail: "Rewrites the word wherever it appears in event text, choices, petitions, quest stages and faction ladders, so it matches your Settlers faction.",
    available: () => countCitizens() > 0,
    unavailableText: 'nothing in this world says "Citizens".',
    async apply(log) {
      const fix = (v) => {
        if (typeof v === "string") return v.replace(/\bCitizens\b/g, "Settlers").replace(/\bcitizens\b/g, "settlers").replace(/\bCITIZENS\b/g, "SETTLERS");
        if (Array.isArray(v)) return v.map(fix);
        if (v && typeof v === "object") {
          const out = {};
          // ids and links stay as they are, only words people read change
          for (const [k, x] of Object.entries(v)) out[k] = /id$|ids$|^id/i.test(k) ? x : fix(x);
          return out;
        }
        return v;
      };
      const before = countCitizens();
      await setEvents(fix(getEvents()));
      await setFactions(fix(getFactions()));
      log.push(`Changed ${before} mention${before === 1 ? "" : "s"} of "Citizens" to "Settlers"`);
    }
  },
  {
    id: "obelisks",
    label: "Add Tier 3 and Tier 4 Milestone Obelisks (40 and 80 KW)",
    detail: "Each gives every player one more kingdom action, so your table's 4 and 5 actions are reachable.",
    async apply(log) {
      const buildings = getBuildings();
      let added = 0;
      for (const b of OBELISK_BUILDINGS) {
        if (buildings.some((x) => x.id === b.id)) continue;
        buildings.push(clone(b));
        added += 1;
      }
      if (added) {
        await setBuildings(buildings);
        log.push(`Added ${added} Milestone Obelisk${added === 1 ? "" : "s"}`);
      }
    }
  },
  {
    id: "starter-tree",
    label: "Add the starter research tree (6 nodes)",
    detail: "Only when your tree is empty, so it never mixes into a tree you've built.",
    available: () => getResearchNodes().length === 0,
    async apply(log) {
      if (getResearchNodes().length) return;
      await setResearchNodes(clone(DEFAULT_RESEARCH_NODES));
      // The nodes gate these, so lock them now that something unlocks them.
      const buildings = getBuildings();
      for (const id of ["trade-depot-network", "bank", "ranger-waystations"]) {
        const b = buildings.find((x) => x.id === id);
        if (b) b.researchLocked = true;
      }
      await setBuildings(buildings);
      const transformations = getTransformations();
      for (const t of transformations) if (t.id.startsWith("rk-refine-")) t.researchLocked = true;
      await setTransformations(transformations);
      log.push("Starter research tree added");
    }
  }
];

/** Shows the tick-box dialog and applies whatever the GM picks. */
export async function runBalanceUpdate() {
  if (!game.user.isGM) return null;
  const rows = BALANCE_CHANGES.map((c) => {
    const ok = c.available ? c.available() : true;
    return `<label class="rk-balance-row${ok ? "" : " is-disabled"}">
      <input type="checkbox" name="${c.id}" ${!ok ? "disabled" : c.defaultOn ? "checked" : ""}>
      <span><strong>${c.label}</strong>${c.detail ? `<small>${c.detail}</small>` : ""}${ok ? "" : `<small>Not available: ${c.unavailableText ?? "your research tree already has nodes."}</small>`}</span>
    </label>`;
  }).join("");

  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title: "Apply the balance update" },
    classes: ["pf2e-rk-dialog", "rk-balance-dialog"],
    position: { width: 560 },
    content: `<p>Tick the changes to apply to this world. Only the newest one starts ticked, so changes you've already applied aren't redone by accident. Your own domains, buildings and events are kept; only the parts listed change.</p><p><em>Download a backup first if you might want to undo this.</em></p><div class="rk-balance-list">${rows}</div>`,
    ok: {
      label: "Apply",
      icon: "fa-solid fa-scale-balanced",
      callback: (event, button) => BALANCE_CHANGES.filter((c) => button.form.elements[c.id]?.checked).map((c) => c.id)
    },
    rejectClose: false
  }).catch(() => null);
  if (!picked?.length) return null;
  return applyBalance(picked);
}

/** Applies the chosen changes, in order, and returns what was done. */
export async function applyBalance(picked) {
  if (!game.user.isGM || !picked?.length) return null;
  const log = [];
  const ctx = { domains: getDomains() };
  const domainChanges = new Set(["levy", "general", "warden", "magister", "architect"]);
  for (const change of BALANCE_CHANGES) {
    if (!picked.includes(change.id)) continue;
    try {
      await change.apply(log, ctx);
    } catch (err) {
      console.error(`PF2e Revamped Kingdoms | Balance update step "${change.id}" failed`, err);
      log.push(`Couldn't apply: ${change.label}`);
    }
  }
  if (picked.some((id) => domainChanges.has(id))) await setDomains(ctx.domains);
  return log;
}
