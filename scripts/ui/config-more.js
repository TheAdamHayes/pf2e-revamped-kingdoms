/* "More settings": a strip of parchment beside each desk with whatever that
   desk has no room for. Each desk hands back a list of rows:
     h heading · f text · s pick one · n number · b buttons · rich long text
     pic picture · l list · c a rule about a faction                        */
import { EVENT_CONDITIONS, getBuildings, getFactions, getMemories, getPatchLog, getResearchPoints, setMemories, setResearchPoints, getDomains, setBuildings, setDomains } from "../data.js";
import { CONDITION_OPS, memoryKey, tierOf } from "../factions.js";
import { CHARTER_RULES } from "../income.js";
import { LADDER_RULES } from "../merchant-credit.js";
import { rollInspiration } from "../inspiration.js";
import { request } from "../ops.js";
import { openOrFocusKingdomApp } from "../kingdom.js";
import { bg, crestOf, sign, tint } from "./shared.js";
import { pickImage, tog } from "./config-kit.js";
import { eventForm } from "./config-event.js";

const chip = (w, on, pick, more = {}) => ({ ...tog(w, on, pick), ...more });
const words = (v) => String(v ?? "").split(",").map((x) => x.trim()).filter(Boolean);
const num = (w, value, set, { min = -99, max = 99, by = 1, show = false, unit = "" } = {}) => {
  const n = Number(value) || 0;
  return { key: w, w, n: { w, n: `${show ? sign(n) || "0" : n}${unit}`, col: show ? tint(n) : "#1A1C1E", down: () => set(Math.max(min, n - by)), up: () => set(Math.min(max, n + by)) } };
};
const text = (w, v, set, more = {}) => ({ key: w, w, f: true, v: v ?? "", set: (e) => set(e.target.value), ...more });
const choose = (w, v, options, set) => ({ key: w, w, s: options.map((o) => ({ key: o[0], v: o[0], w: o[1] })), v: v ?? "", set: (e) => set(e.target.value) });
const picture = (w, src, set) => ({ key: w, w, pic: src ? bg(src) : "none", has: !!src, pick: () => pickImage(src, set), clear: () => set("") });
const buttons = (w, b, key = w) => ({ key: `b${key}`, w, b: b.map((x, i) => ({ key: i, t: "", src: "", ...x })) });
const act = (w, pick) => ({ ...tog(w, false, pick) });
const head = (h) => ({ key: `h${h}`, h });
/** Comma lists are only tidied up once the typing stops. */
function list(view, w, value, set) {
  const k = `more ${w}`;
  const joined = (value ?? []).join(", ");
  return text(w, view.typed?.k === k && words(view.typed.v).join(", ") === joined ? view.typed.v : joined, (v) => {
    view.typed = { k, v };
    set(words(v));
  });
}
const crests = (w, factions, on, pick) => buttons(w, factions.map((f) => { const c = crestOf(f); return chip(c.pic ? "" : f.name, on(f), () => pick(f), { key: f.id, t: f.name, src: c.src }); }));

const DESK = {
  domains(view, { now }) {
    const put = (o) => view.put("domains", o);
    const A = now.abilities ?? [];
    const a = A[view.state.open];
    const rows = [list(view, "Tags", now.tags, (tags) => put({ tags }))];
    if (a) {
      const set = (o) => put({ abilities: A.map((x, i) => (i === view.state.open ? { ...x, ...o } : x)) });
      const factions = getFactions();
      rows.push(
        head(a.title || "Name"),
        num("Proposed KW", a.kwEffect, (kwEffect) => set({ kwEffect }), { show: true }),
        crests("Faction", factions, (f) => a.happinessFactionId === f.id, (f) => set(a.happinessFactionId === f.id ? { happinessFactionId: null, happinessEffect: 0 } : { happinessFactionId: f.id }))
      );
      if (a.happinessFactionId) rows.push(num("Proposed happiness", a.happinessEffect, (happinessEffect) => set({ happinessEffect }), { min: -3, max: 3, show: true }));
    }
    return rows;
  },

  events(view, { now, saved }) {
    const S = view.state;
    const put = (o) => view.put("events", o);
    const F = now.form ?? eventForm(now);
    const factions = getFactions();
    const pet = F.from !== undefined;
    const isNew = !saved.some((e) => e.id === now.id);
    const rows = [];
    rows.push(buttons("", [
      act("Roll for inspiration", () => {
        const seed = rollInspiration();
        const at = Math.min(S.step ?? 0, F.steps.length - 1);
        const body = [F.steps[at].body, `<p>${seed.setup}</p><p>${seed.twist}</p>`].filter(Boolean).join("");
        put({ form: { ...F, old: false, steps: F.steps.map((p, i) => (i === at ? { ...p, title: p.title || seed.title, body, options: pet ? p.options : [...p.options.filter((o) => o.name || o.win.length || o.lose.length), ...seed.choices.map((name) => ({ name, text: "", kind: "none", skill: "Diplomacy", dc: 15, win: [], lose: [] }))] } : p)) } });
      }),
      ...(isNew ? [] : [act("Run it now", async () => {
        await view.save("events");
        await request("event.show", { id: now.id });
        openOrFocusKingdomApp("event");
      })])
    ], "do"));
    rows.push(text("Category", now.category, (category) => put({ category })));
    if (!pet) {
      const quest = now.type === "questline";
      const many = F.steps.length > 1;
      rows.push(buttons("How it plays out", [
        chip(many ? "Slideshow" : "Single screen", !quest, () => put({ form: F, type: many ? "multiscreen" : "single" }), { t: many ? "A few pages you click through." : "One screen, done in one go." }),
        chip("Quest line", quest, () => put({ form: F, type: "questline" }), { t: "Stages that carry over between turns." })
      ]));
      const at = Math.min(S.step ?? 0, F.steps.length - 1);
      const o = F.steps[at].options[S.card];
      if (o) rows.push({ key: "line", w: o.name ? `${o.name}: line under the button` : "Line under the button", rich: true, v: o.text, set: (v) => put({ form: { ...F, old: false, steps: F.steps.map((p, i) => (i === at ? { ...p, options: p.options.map((x, q) => (q === S.card ? { ...x, text: v } : x)) } : p)) } }) });
    }
    const featured = now.featuredFactionIds ?? [];
    rows.push(crests("Factions in this event", factions, (f) => featured.includes(f.id), (f) => put({ featuredFactionIds: featured.includes(f.id) ? featured.filter((x) => x !== f.id) : [...featured, f.id] })));
    const tags = now.conditions ?? [];
    rows.push(head("When it can come up"), buttons("Good fit when\u2026", EVENT_CONDITIONS.map((c) => chip(c.label, tags.includes(c.id), () => put({ conditions: tags.includes(c.id) ? tags.filter((x) => x !== c.id) : [...tags, c.id] })))));
    const rules = now.factionConditions ?? [];
    const rule = (i, o) => put({ factionConditions: rules.map((x, q) => (q === i ? { ...x, ...o } : x)) });
    rules.forEach((c, i) => {
      const counts = c.op === "atLeast" || c.op === "atMost";
      rows.push({ key: `c${i}`, fw: "Faction", ow: "Only if\u2026", c: { f: c.factionId ?? "", fs: factions.map((f) => ({ key: f.id, v: f.id, w: f.name })), setF: (e) => rule(i, { factionId: e.target.value }), op: c.op, ops: CONDITION_OPS.map((x) => ({ key: x.id, v: x.id, w: x.label })), setOp: (e) => rule(i, { op: e.target.value }), val: counts && num("Happiness", c.value, (value) => rule(i, { value }), { min: -3, max: 3, show: true }).n, drop: () => put({ factionConditions: rules.filter((_, q) => q !== i) }) } });
    });
    rows.push(buttons("", [act("Add a faction happiness stage", () => put({ factionConditions: [...rules, { factionId: factions[0]?.id ?? null, op: "atLeast", value: 1 }] })), chip("Never pick this at random", now.queueOnly, () => put({ queueOnly: !now.queueOnly }), { t: "It only turns up from a choice, a petition or a faction's story." })], "rules"));
    rows.push(head("Kingdom History Choice"), list(view, "Only if it includes", now.requiresMemories, (requiresMemories) => put({ requiresMemories })), list(view, "Not if it includes", now.forbidsMemories, (forbidsMemories) => put({ forbidsMemories })));
    const memories = getMemories();
    const shown = memories.filter((m) => !m.hidden);
    if (shown.length) rows.push({ key: "mem", l: shown.map((m) => ({ key: m.key, w: m.label, drop: async () => { await setMemories(memories.filter((x) => x.key !== m.key)); view.changed(); } })) });
    rows.push(text("Add a Kingdom History Choice", S.memory ?? "", (memory) => view.setState({ memory }), {
      key_: async (e) => {
        const label = (S.memory ?? "").trim();
        if (e.key !== "Enter" || !label) return;
        view.setState({ memory: "" });
        if (!memories.some((m) => m.key === memoryKey(label))) await setMemories([...memories, { key: memoryKey(label), label, turn: null }]);
        view.changed();
      }
    }));
    return rows;
  },

  districts(view, { now }) {
    const put = (o) => view.put("districts", o);
    const rows = [
      text("Category", now.category, (category) => put({ category })),
      choose("Charter rule", now.charterRule, CHARTER_RULES.map((r) => [r.id, r.label]), (charterRule) => put({ charterRule })),
      buttons("Placement", [chip("One full-size tile", now.placementMode !== "scatter", () => put({ placementMode: "single" })), chip("3 to 5 small copies, scattered", now.placementMode === "scatter", () => put({ placementMode: "scatter" }))]),
      list(view, "Flags", now.flags, (flags) => put({ flags }))
    ];
    if (now.storageCapacity) rows.push(num("Stores up to", now.storageCapacity, (storageCapacity) => put({ storageCapacity }), { min: 1, unit: " KW" }), num("KW each turn while at max storage", now.storageBonusKw, (storageBonusKw) => put({ storageBonusKw }), { min: 0, show: true }));
    rows.push(buttons("When it's built", [chip("Each player gains one more action per turn.", now.grantsBonusActionSlot, () => put({ grantsBonusActionSlot: !now.grantsBonusActionSlot }))]));
    return rows;
  },

  transformations(view, { now }) {
    return [picture("Icon", now.icon, (icon) => view.put("transformations", { icon }))];
  },

  factions(view, { now }) {
    const put = (o) => view.put("factions", o);
    const costs = now.favour?.costs?.length ? now.favour.costs : [1];
    const flip = (n) => {
      const c = costs.includes(n) ? costs.filter((x) => x !== n) : [...costs, n].sort();
      if (c.length) put({ favour: { title: "", description: "", ...(now.favour ?? {}), costs: c } });
    };
    return [
      buttons("", [chip("In the kingdom", now.present, () => put({ present: !now.present })), ...(tierOf(now).id === "patron" ? [chip("Trade agreement open", now.tradeActive, () => put({ tradeActive: !now.tradeActive }))] : [])], "in"),
      choose("Automated ladder", now.ladderRule, LADDER_RULES.map((r) => [r.id, r.label]), (ladderRule) => put({ ladderRule })),
      buttons("Favour", [1, 2, 3].map((n) => chip(`${n} ${n > 1 ? "actions" : "action"}`, costs.includes(n), () => flip(n))))
    ];
  },

  tools() {
    const log = getPatchLog().slice(-8).reverse();
    return log.length ? [head("Patches"), { key: "log", l: log.map((p) => ({ key: p.at, w: `${p.label}, ${new Date(p.at).toLocaleDateString()}${p.undone ? " (undone)" : ""}` })) }] : [];
  },

  research(view) {
    const T = view.tree;
    const S = T.state;
    const rows = [num("Research Points", getResearchPoints(), async (n) => { await setResearchPoints(n); view.changed(); view.redraw(); }, { min: 0, max: 999 })];
    const image = S.rg.find((r) => r.k === S.reg && r.image);
    if (image) {
      const set = (o) => T.tint(S.rg.map((r) => (r.k === image.k ? { ...r, ...o } : r)));
      rows.push(
        head("Image"),
        picture("Image", image.src, (src) => set({ src })),
        num("Opacity", image.a, (a) => set({ a }), { min: 5, max: 100, by: 5, unit: "%" }),
        num("Edge fade", image.fade, (fade) => set({ fade }), { min: 0, max: 100, by: 5, unit: "%" }),
        choose("Layer", String(image.z), [["-2", "Deep background"], ["-1", "Background (under nodes)"], ["0", "Mid-ground"], ["3", "Foreground (over nodes)"]], (z) => set({ z: Number(z) })),
        buttons("", [act("Delete", () => T.tint(S.rg.filter((r) => r.k !== image.k), { reg: "" }))], "gone")
      );
      return rows;
    }
    const n = S.sel.length === 1 ? T.by(S.sel[0]) : null;
    if (n) {
      const set = (o, tag) => T.commit(S.list.map((x) => (x.k === n.k ? { ...x, ...o } : x)), {}, tag ? tag + n.k : "");
      const b = getBuildings().find((x) => x.id === n.gb);
      const nothing = ["", "Nothing"];
      rows.push(
        head(n.n || "Name"),
        picture("Icon", n.icon, (icon) => set({ icon })),
        text("Reward text", n.label, (label) => set({ label }, "label")),
        choose("Unlocks a building", n.gb, [nothing, ...getBuildings().map((x) => [x.id, x.name])], (v) => set({ gb: v, ...T.main({ ...n, gb: v }) })),
        choose("Unlocks a transformation", n.gt, [nothing, ...T.grants().filter((x) => x.kind === "t").map((x) => [x.v.slice(2), x.n])], (v) => set({ gt: v, ...T.main({ ...n, gt: v }) })),
        choose("Unlocks a domain", n.gd, [nothing, ...getDomains().map((x) => [x.id, x.name])], (v) => set({ gd: v, ...T.main({ ...n, gd: v }) })),
        buttons("Size on the tree", T.sizes().map(([w, z]) => chip(w, n.z === z, () => set({ z }))))
      );
      const more = [];
      if (b) {
        more.push(act("Copy to building", () => n.d.trim() && view.confirm(`Copy to ${b.name}?`, "Copy", async () => { const all = getBuildings(); all.find((x) => x.id === b.id).effect = n.d; await setBuildings(all); view.changed(); }, "Cancel")));
        more.push(act("Copy from building", () => b.effect?.trim() && set({ d: b.effect })));
      } else more.push(act("New building", async () => {
        const id = foundry.utils.randomID();
        await setBuildings([...getBuildings(), { id, name: n.n, category: "General", traits: [], flags: [], cost: 1, buildTime: 1, prerequisitesText: "", requiresFactionId: null, invitesFactionId: null, kwPerTurn: 0, escalationPerCopy: 0, researchLocked: true, placementMode: "single", offsetX: 0, offsetY: 0, scale: null, tileImage: n.icon || "", effect: n.d, charterRule: "" }]);
        set({ gb: id, ...T.main({ ...n, gb: id }) });
        await T.save();
        view.goTab("districts");
        view.pickItem("districts", id);
      }));
      if (!n.gd) more.push(act("New domain", async () => {
        const id = foundry.utils.randomID();
        await setDomains([...getDomains(), { id, name: n.n, portrait: n.icon || "", remote: false, tags: [], note: "", researchLocked: true, abilities: [{ title: "New Ability", costs: [1], description: n.d }] }]);
        set({ gd: id, ...T.main({ ...n, gd: id }) });
        await T.save();
        view.goTab("domains");
        view.pickItem("domains", id);
      }));
      rows.push(buttons("", more, "sync"));
    }
    rows.push(buttons("", [act("New image", () => pickImage("", (src) => T.picture(src)))], "img"));
    return rows;
  }
};

/** The rows for the desk that's open, or an empty list if it has none. */
export function moreRows(view, tab, shelf) {
  if (!DESK[tab] || (shelf && !shelf.now)) return [];
  return DESK[tab](view, shelf).map((r) => ({ h: "", f: false, s: null, n: null, b: null, rich: false, pic: "", l: null, c: null, ...r }));
}
