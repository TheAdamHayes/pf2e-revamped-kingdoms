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
  REFINED_BUILDINGS
} from "./data.js";

const clone = (v) => foundry.utils.deepClone(v);
const norm = (s) => String(s ?? "").trim().toLowerCase();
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
      state.kw = 10;
      state.kwDelta = 1;
      await setKingdomState(state);
      log.push("Treasury set to 10 KW, +1 KW a turn");
    }
  },
  {
    id: "decoration",
    label: "Decoration: +1 mood once when built (to +2), not every turn",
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
      <input type="checkbox" name="${c.id}" ${ok ? "checked" : "disabled"}>
      <span><strong>${c.label}</strong>${c.detail ? `<small>${c.detail}</small>` : ""}${ok ? "" : "<small>Not available: your research tree already has nodes.</small>"}</span>
    </label>`;
  }).join("");

  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title: "Apply the balance update" },
    classes: ["pf2e-rk-dialog", "rk-balance-dialog"],
    position: { width: 560 },
    content: `<p>Tick the changes to apply to this world. Your own domains, buildings and events are kept; only the parts listed change.</p><p><em>Download a backup first if you might want to undo this.</em></p><div class="rk-balance-list">${rows}</div>`,
    ok: {
      label: "Apply",
      icon: "fa-solid fa-scale-balanced",
      callback: (event, button) => BALANCE_CHANGES.filter((c) => button.form.elements[c.id]?.checked).map((c) => c.id)
    },
    rejectClose: false
  }).catch(() => null);
  if (!picked?.length) return null;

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
