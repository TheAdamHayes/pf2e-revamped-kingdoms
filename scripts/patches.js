/* ------------------------------------------------------------------ */
/* Kingdom patches                                                      */
/*                                                                      */
/* Small changes to the kingdom's content (costs, texts, traits, new    */
/* buildings or events) pasted in as text, instead of shipping a new    */
/* module version. Data only: a patch can never run code.               */
/*                                                                      */
/* Flow: paste → check (a preview of every change, nothing saved yet) → */
/* apply (an automatic backup is taken first) → Undo puts the backup    */
/* back.                                                                */
/*                                                                      */
/* Format:                                                              */
/* {                                                                    */
/*   "patch": "rk-patch",                                               */
/*   "label": "Bank tweaks",                                            */
/*   "changes": [                                                       */
/*     { "op": "set", "in": "buildings", "id": "bank",                  */
/*       "field": "cost", "value": 12 },                                */
/*     { "op": "addTo", "in": "buildings", "match": { "name": "Parish" },*/
/*       "field": "traits", "value": "Civic" },                         */
/*     { "op": "set", "in": "domains", "id": "general",                 */
/*       "field": "abilities[title=Advance].costs", "value": [1] },     */
/*     { "op": "add", "in": "events", "value": { "id": "…", … } },      */
/*     { "op": "remove", "in": "buildings", "id": "old-school" },       */
/*     { "op": "set", "in": "kingdom", "field": "kwDelta", "value": 1 } */
/*   ]                                                                  */
/* }                                                                    */
/* ------------------------------------------------------------------ */

import {
  MODULE_ID,
  escapeHTML,
  getDomains,
  setDomains,
  getEvents,
  setEvents,
  getBuildings,
  setBuildings,
  getFactions,
  setFactions,
  getTransformations,
  setTransformations,
  getResearchNodes,
  setResearchNodes,
  getUniversalActions,
  setUniversalActions,
  getKingdomState,
  setKingdomState,
  getKingdomName,
  setKingdomName,
  getResearchPoints,
  setResearchPoints,
  getLastPatchBackup,
  setLastPatchBackup,
  getPatchLog,
  setPatchLog
} from "./data.js";

const clone = (v) => foundry.utils.deepClone(v);
const norm = (v) => String(v ?? "").trim().toLowerCase();

/** Every list a patch can change: how to read it, save it, and name an item. */
const COLLECTIONS = {
  domains: { label: "Domain", get: getDomains, set: setDomains, key: "id", name: (x) => x.name },
  events: { label: "Event", get: getEvents, set: setEvents, key: "id", name: (x) => x.title },
  buildings: { label: "Building", get: getBuildings, set: setBuildings, key: "id", name: (x) => x.name },
  factions: { label: "Faction", get: getFactions, set: setFactions, key: "id", name: (x) => x.name },
  transformations: { label: "Transformation", get: getTransformations, set: setTransformations, key: "id", name: (x) => x.name },
  research: { label: "Research node", get: getResearchNodes, set: setResearchNodes, key: "id", name: (x) => x.name },
  universalActions: { label: "Universal action", get: getUniversalActions, set: setUniversalActions, key: "title", name: (x) => x.title }
};

/** Single kingdom values a patch can set with { "in": "kingdom" }. */
const KINGDOM_FIELDS = {
  kw: { label: "Treasury (KW)", get: () => getKingdomState().kw, set: async (v, s) => (s.state.kw = Number(v) || 0) },
  kwDelta: { label: "Base income (KW a turn)", get: () => getKingdomState().kwDelta, set: async (v, s) => (s.state.kwDelta = Number(v) || 0) },
  name: { label: "Kingdom name", get: () => getKingdomName(), set: async (v, s) => (s.name = String(v)) },
  researchPoints: { label: "Research points", get: () => getResearchPoints(), set: async (v, s) => (s.researchPoints = Number(v) || 0) }
};

/* ------------------------------------------------------------------ */
/* Reading a patch                                                      */
/* ------------------------------------------------------------------ */

/** Accepts the patch on its own or wrapped in a ```json block from chat. */
export function parsePatch(text) {
  let t = String(text ?? "").trim();
  const fenced = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) t = fenced[1].trim();
  if (!t) throw new Error("The box is empty. Paste a patch first.");
  let data;
  try {
    data = JSON.parse(t);
  } catch (err) {
    throw new Error(`That isn't a valid patch: ${err.message}. Copy the whole block, including the first { and the last }.`);
  }
  if (data?.patch !== "rk-patch" || !Array.isArray(data.changes)) {
    throw new Error('That isn\'t a Kingdom patch. It should start with "patch": "rk-patch" and have a list of "changes".');
  }
  return data;
}

/* ------------------------------------------------------------------ */
/* Paths like "abilities[title=Advance].costs"                          */
/* ------------------------------------------------------------------ */

function parsePath(path) {
  return String(path ?? "")
    .split(".")
    .filter(Boolean)
    .map((seg) => {
      const m = seg.match(/^([^[\]]+)(?:\[([^=\]]+)=([^\]]+)\])?$/);
      if (!m) throw new Error(`"${path}" isn't a field path the patch tool understands.`);
      return { key: m[1], selProp: m[2] ?? null, selValue: m[3] ?? null };
    });
}

/** Walks to the object holding the last key. Creates plain objects on
 *  the way when `create` is set; array selectors must already match. */
function resolve(target, path, { create = false } = {}) {
  const segs = parsePath(path);
  let obj = target;
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i];
    const last = i === segs.length - 1;
    if (seg.selProp) {
      const list = obj?.[seg.key];
      if (!Array.isArray(list)) throw new Error(`"${seg.key}" isn't a list.`);
      const found = list.find((x) => norm(x?.[seg.selProp]) === norm(seg.selValue));
      if (!found) throw new Error(`No entry in "${seg.key}" has ${seg.selProp} "${seg.selValue}".`);
      if (last) return { parent: list, key: list.indexOf(found) };
      obj = found;
      continue;
    }
    if (last) return { parent: obj, key: seg.key };
    if (obj[seg.key] == null || typeof obj[seg.key] !== "object") {
      if (!create) throw new Error(`"${seg.key}" doesn't exist.`);
      obj[seg.key] = {};
    }
    obj = obj[seg.key];
  }
  throw new Error("A field is needed.");
}

/* ------------------------------------------------------------------ */
/* Describing values for the preview                                    */
/* ------------------------------------------------------------------ */

function show(v) {
  if (v === undefined || v === null || v === "") return "(empty)";
  if (Array.isArray(v)) return v.length ? v.map((x) => (typeof x === "object" ? "{…}" : String(x))).join(", ") : "(none)";
  if (typeof v === "object") return "{…}";
  const text = String(v).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return text.length > 70 ? `${text.slice(0, 67)}…` : text;
}

/* ------------------------------------------------------------------ */
/* Working a patch out (nothing is saved here)                          */
/* ------------------------------------------------------------------ */

/** Applies every change to copies of the data. Returns the copies, a
 *  line per change for the preview, and any problems. */
export function planPatch(patch) {
  const lists = {};
  const kingdom = { state: clone(getKingdomState()), name: getKingdomName(), researchPoints: getResearchPoints(), touched: new Set() };
  const touched = new Set();
  const lines = [];
  const problems = [];

  const listFor = (name) => {
    if (!COLLECTIONS[name]) throw new Error(`"${name}" isn't something a patch can change. Use one of: ${[...Object.keys(COLLECTIONS), "kingdom"].join(", ")}.`);
    lists[name] ??= clone(COLLECTIONS[name].get() ?? []);
    return lists[name];
  };
  const findItem = (name, change) => {
    const coll = COLLECTIONS[name];
    const list = listFor(name);
    let item = null;
    if (change.id !== undefined) item = list.find((x) => norm(x?.[coll.key]) === norm(change.id));
    else if (change.match && typeof change.match === "object") {
      item = list.find((x) => Object.entries(change.match).every(([k, v]) => norm(x?.[k]) === norm(v)));
    } else throw new Error('Say which one with "id" or "match".');
    if (!item) throw new Error(`No ${coll.label.toLowerCase()} matches ${change.id !== undefined ? `id "${change.id}"` : JSON.stringify(change.match)}.`);
    return item;
  };

  patch.changes.forEach((change, n) => {
    const where = `Change ${n + 1}`;
    try {
      const op = change?.op;
      const name = change?.in;

      if (name === "kingdom") {
        if (op !== "set") throw new Error('For "kingdom", only "set" is allowed.');
        const field = KINGDOM_FIELDS[change.field];
        if (!field) throw new Error(`"${change.field}" isn't a kingdom value. Use one of: ${Object.keys(KINGDOM_FIELDS).join(", ")}.`);
        const before = field.get();
        field.set(change.value, kingdom);
        kingdom.touched.add(change.field);
        lines.push({ kind: "set", text: `Kingdom · ${field.label}: ${show(before)} → ${show(change.value)}` });
        return;
      }

      const coll = COLLECTIONS[name];
      if (!coll) listFor(name); // throws a helpful message

      if (op === "add") {
        const value = change.value;
        if (!value || typeof value !== "object" || value[coll.key] === undefined) {
          throw new Error(`"add" needs a whole ${coll.label.toLowerCase()} in "value", with its "${coll.key}".`);
        }
        const list = listFor(name);
        const i = list.findIndex((x) => norm(x?.[coll.key]) === norm(value[coll.key]));
        if (i === -1) {
          list.push(clone(value));
          lines.push({ kind: "add", text: `New ${coll.label.toLowerCase()}: ${coll.name(value) ?? value[coll.key]}` });
        } else {
          list[i] = { ...list[i], ...clone(value) };
          lines.push({ kind: "set", text: `${coll.label} · ${coll.name(list[i])}: replaced with the patch's version` });
        }
        touched.add(name);
        return;
      }

      if (op === "remove") {
        const item = findItem(name, change);
        const list = listFor(name);
        list.splice(list.indexOf(item), 1);
        lines.push({ kind: "remove", text: `Remove ${coll.label.toLowerCase()}: ${coll.name(item)}` });
        touched.add(name);
        return;
      }

      if (op === "set" || op === "addTo" || op === "removeFrom") {
        if (!change.field) throw new Error('A "field" is needed.');
        const item = findItem(name, change);
        const { parent, key } = resolve(item, change.field, { create: op === "set" });
        const before = clone(parent[key]);
        if (op === "set") {
          parent[key] = clone(change.value);
        } else {
          const list = Array.isArray(parent[key]) ? parent[key] : (parent[key] = []);
          const values = Array.isArray(change.value) ? change.value : [change.value];
          for (const v of values) {
            const at = list.findIndex((x) => norm(x) === norm(v));
            if (op === "addTo" && at === -1) list.push(clone(v));
            if (op === "removeFrom" && at !== -1) list.splice(at, 1);
          }
        }
        lines.push({ kind: "set", text: `${coll.label} · ${coll.name(item)}: ${change.field}: ${show(before)} → ${show(parent[key])}` });
        touched.add(name);
        return;
      }

      throw new Error(`"${op}" isn't a patch operation. Use set, addTo, removeFrom, add or remove.`);
    } catch (err) {
      problems.push(`${where}: ${err.message}`);
    }
  });

  return { lists, kingdom, touched, lines, problems };
}

/** Saves a worked-out patch. A full backup is taken first, for Undo. */
export async function savePlan(patch, plan) {
  const api = game.modules.get(MODULE_ID)?.api;
  const snapshot = api?.getSnapshot?.();
  if (!snapshot) throw new Error("Couldn't take a backup first, so nothing was changed.");
  const label = String(patch.label || "Untitled patch");
  await setLastPatchBackup({ label, at: Date.now(), snapshot });

  for (const name of plan.touched) await COLLECTIONS[name].set(plan.lists[name]);
  const k = plan.kingdom;
  if (k.touched.has("kw") || k.touched.has("kwDelta")) await setKingdomState(k.state);
  if (k.touched.has("name")) await setKingdomName(k.name);
  if (k.touched.has("researchPoints")) await setResearchPoints(k.researchPoints);

  const log = getPatchLog();
  log.push({ label, at: Date.now(), count: plan.lines.length });
  await setPatchLog(log);
}

/* ------------------------------------------------------------------ */
/* The dialogs                                                          */
/* ------------------------------------------------------------------ */

function refreshEverywhere() {
  try {
    game.modules.get(MODULE_ID)?.api?.refreshAll?.();
  } catch {
    // the caller re-renders its own window anyway
  }
  game.socket.emit(`module.${MODULE_ID}`, { action: "refresh" });
}

/** Paste → check → apply. Returns the patch's label once applied. */
export async function runPatchTool() {
  if (!game.user.isGM) return null;
  let text = "";
  for (;;) {
    const pasted = await foundry.applications.api.DialogV2.prompt({
      window: { title: "Apply a patch", icon: "fa-solid fa-puzzle-piece" },
      classes: ["pf2e-rk-dialog", "rk-patch-dialog"],
      position: { width: 640 },
      content: `<p>Paste a Kingdom patch below. You'll see every change it makes before anything is saved, and you can undo it afterwards.</p>
        <textarea name="patch" rows="14" spellcheck="false" placeholder='{ "patch": "rk-patch", "label": "…", "changes": [ … ] }'>${escapeHTML(text)}</textarea>`,
      ok: { label: "Check patch", icon: "fa-solid fa-magnifying-glass", callback: (event, button) => button.form.elements.patch.value },
      rejectClose: false
    }).catch(() => null);
    if (pasted == null) return null;
    text = pasted;

    let patch;
    try {
      patch = parsePatch(text);
    } catch (err) {
      ui.notifications.error(err.message);
      continue;
    }
    const plan = planPatch(patch);
    if (!plan.lines.length) {
      ui.notifications.warn(plan.problems[0] ?? "That patch doesn't change anything.");
      continue;
    }

    const icon = { add: "fa-plus", remove: "fa-trash", set: "fa-pen" };
    const choice = await foundry.applications.api.DialogV2.wait({
      window: { title: `Check: ${String(patch.label || "Untitled patch")}`, icon: "fa-solid fa-puzzle-piece" },
      classes: ["pf2e-rk-dialog", "rk-patch-dialog"],
      position: { width: 640 },
      content: `${patch.notes ? `<p>${escapeHTML(patch.notes)}</p>` : ""}
        <p><strong>${plan.lines.length} change${plan.lines.length === 1 ? "" : "s"}</strong> will be made:</p>
        <ul class="rk-patch-lines">${plan.lines
          .map((l) => `<li class="rk-patch-line rk-patch-line--${l.kind}"><i class="fa-solid ${icon[l.kind]}" aria-hidden="true"></i> ${escapeHTML(l.text)}</li>`)
          .join("")}</ul>
        ${
          plan.problems.length
            ? `<p class="rk-patch-warn"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> These parts can't be applied and will be skipped:</p><ul class="rk-patch-problems">${plan.problems
                .map((p) => `<li>${escapeHTML(p)}</li>`)
                .join("")}</ul>`
            : ""
        }
        <p class="rk-patch-hint">A backup is saved first. GM Tools → Undo last patch puts everything back.</p>`,
      buttons: [
        { action: "apply", label: "Apply", icon: "fa-solid fa-check", default: true },
        { action: "back", label: "Back", icon: "fa-solid fa-arrow-left" }
      ],
      rejectClose: false
    }).catch(() => null);
    if (choice === "back") continue;
    if (choice !== "apply") return null;

    try {
      await savePlan(patch, plan);
    } catch (err) {
      console.error("PF2e Revamped Kingdoms | Patch failed", err);
      ui.notifications.error(`The patch couldn't be applied: ${err.message}`);
      return null;
    }
    refreshEverywhere();
    ui.notifications.info(`Patch applied: ${patch.label || "Untitled patch"} (${plan.lines.length} change${plan.lines.length === 1 ? "" : "s"}).`);
    return patch.label || "Untitled patch";
  }
}

/** Puts back the backup taken just before the last patch. */
export async function undoLastPatch() {
  if (!game.user.isGM) return false;
  const backup = getLastPatchBackup();
  if (!backup?.snapshot) {
    ui.notifications.info("There's no patch to undo.");
    return false;
  }
  const when = new Date(backup.at).toLocaleString();
  const ok = await foundry.applications.api.DialogV2.confirm({
    window: { title: "Undo last patch" },
    content: `<p>Undo <strong>${escapeHTML(backup.label)}</strong>, applied ${escapeHTML(when)}?</p><p>Everything goes back to exactly how it was just before that patch. That includes anything else changed since, such as KW spent or districts built.</p>`,
    rejectClose: false
  }).catch(() => false);
  if (!ok) return false;
  await game.modules.get(MODULE_ID)?.api?.restoreBackup?.(backup.snapshot);
  await setLastPatchBackup({});
  const log = getPatchLog();
  const last = [...log].reverse().find((l) => !l.undone);
  if (last) last.undone = true;
  await setPatchLog(log);
  return true;
}

export function hasPatchToUndo() {
  return !!getLastPatchBackup()?.snapshot;
}
