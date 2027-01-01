/* The Events desk. An event is edited as a run of steps, each with its
   words, its picture, who it's for and what can be chosen; saving puts
   that back into whichever shape the event already had. */
import { getDomains, getFactions } from "../data.js";
import { EFFECT_TYPES, describeEffects } from "../factions.js";
import { readOutcome } from "../ops.js";
import { shortRole } from "../decide.js";
import { bg, crestOf, gemFor, sign, tint, WAX } from "./shared.js";
import { clone, pickImage, row } from "./config-kit.js";

const SKILLS = ["Acrobatics", "Arcana", "Athletics", "Crafting", "Deception", "Diplomacy", "Intimidation", "Medicine", "Nature", "Occultism", "Perception", "Performance", "Religion", "Society", "Stealth", "Survival", "Thievery"];
const blank = () => ({ name: "", text: "", kind: "fight", skill: "Diplomacy", dc: 15, win: [], lose: [] });
const page = () => ({ title: "", body: "", art: "", key: "", options: [blank()] });

/** "+1 Settler Happiness, Golem unit" as the changes in it, plus whatever's left. */
function fromWords(text) {
  const effects = readOutcome(text, { everyone: true });
  const left = String(text ?? "")
    .replace(/\u2212/g, "-")
    .replace(/<[^>]+>/g, " ")
    .replace(/[+-]\d+\s*KW\b/gi, "")
    .replace(/[+-]\d+\s*(?:RP|research points?)\b/gi, "")
    .replace(/[+-]\d+\s+[A-Za-z' ]+?\s+happiness/gi, (m) => (effects.some((e) => e.type === "happiness") ? "" : m))
    .split(/[,;]|\.(?=\s|$)/)
    .map((x) => x.trim())
    .filter((x) => /\w/.test(x))
    .join(", ");
  return left ? [...effects, { type: "text", text: left }] : effects;
}
const optionsOf = (list) => (list ?? []).map((c) => ({ name: c.label ?? "", text: c.text ?? "", kind: c.kind ?? "none", skill: c.skill || "Diplomacy", dc: c.dc ?? 15, win: clone(c.effects ?? []), lose: clone(c.failEffects ?? []) }));

export function eventForm(rec) {
  const first = { title: rec.title ?? "", body: rec.body ?? "", art: rec.art ?? "", key: rec.keyDomain ?? "", options: [] };
  if (rec.type === "petition") {
    const p = rec.petition ?? {};
    return { from: p.factionId ?? "", turns: Math.max(1, Number(p.turns) || 2), steps: [{ ...first, options: [{ ...blank(), win: clone(p.success ?? []), lose: clone(p.failure ?? []) }] }] };
  }
  const list = rec.type === "multiscreen" ? rec.pages : rec.type === "questline" ? rec.stages : null;
  const steps = list?.length ? list.map((p) => ({ title: p.title || "", body: p.body ?? "", art: p.art ?? "", key: p.keyDomain ?? "", options: optionsOf(p.choices) })) : [first];
  const last = steps[steps.length - 1];
  let old = false;
  if (!last.options.length) {
    last.options = optionsOf(rec.choices);
    if (!last.options.length && rec.outcomes?.length) {
      old = true;
      const o = rec.outcomes;
      last.options = o.length === 2 ? [{ ...blank(), win: fromWords(o[0].text), lose: fromWords(o[1].text) }] : o.map((x) => ({ ...blank(), kind: "none", name: x.label ?? "", win: fromWords(x.text) }));
    }
  }
  // the event's own name can differ from its first page's heading
  if (list?.length && !steps[0].title) steps[0].title = rec.title ?? "";
  return { steps, old, ownName: !!list?.length && !!list[0].title && list[0].title !== rec.title };
}

const empty = (o) => !o.name.trim() && !o.win.length && !o.lose.length;
const choicesFrom = (options) => options.filter((o) => !empty(o)).map((o) => ({ label: o.name.trim(), text: o.text ?? "", kind: o.kind, skill: o.skill, dc: Number(o.dc) || 0, effects: o.win, failEffects: o.kind === "none" ? [] : o.lose }));

/** Everything the desk doesn't show (tags, memories, colours…) is kept. */
export function eventRecord(rec, form) {
  const s = form.steps;
  const title = (form.ownName ? rec.title : s[0].title).trim();
  const quest = rec.type === "questline";
  const out = { category: "", tintColor: "#1b2e1f", conditions: [], outcomes: [], pages: [], stages: [], choices: [], ...rec, title };
  if (form.from !== undefined) return { ...out, type: "petition", art: s[0].art, body: s[0].body, petition: { ...(rec.petition ?? {}), factionId: form.from || null, turns: form.turns, success: s[0].options[0]?.win ?? [], failure: s[0].options[0]?.lose ?? [] } };
  if (!form.old) out.outcomes = [];
  if (s.length === 1 && !quest) return { ...out, type: "single", art: s[0].art, body: s[0].body, keyDomain: s[0].key, pages: [], stages: [], choices: form.old ? [] : choicesFrom(s[0].options) };
  const was = rec.stages?.length ? rec.stages : rec.pages;
  const list = s.map((p, i) => ({ ...(p.from !== undefined ? was?.[p.from] : was?.[i]), title: p.title.trim(), body: p.body, art: p.art, keyDomain: p.key, choices: form.old && i === s.length - 1 ? [] : choicesFrom(p.options) }));
  return { ...out, type: quest ? "questline" : "multiscreen", art: s[0].art || rec.art || "", keyDomain: "", choices: [], ...(quest ? { stages: list, pages: [] } : { pages: list, stages: [] }) };
}

const seal = (d, on) => ({ key: d.id, name: shortRole(d.name), d: gemFor(d.name), wax: WAX, ink: "#F4E9C0", on: String(on), bd: on ? "#E8B651" : "transparent" });

export function eventDeskVals(view) {
  const S = view.state;
  const shelf = view.shelf("events");
  const rec = shelf.now;
  if (!rec) return { ev: false, isPet: false, events: [], steps: [], options: [], fresh: () => view.fresh("events", { type: "single", form: { steps: [page()] } }), freshPet: () => view.fresh("events", { type: "petition" }) };
  const factions = getFactions();
  const F = rec.form ?? eventForm(rec);
  const isPet = F.from !== undefined;
  const at = Math.min(S.step ?? 0, F.steps.length - 1);
  const E = F.steps[at];
  const calm = { step: 0, card: 0, sel: "", menu: "" };
  const whole = (patch, ui) => {
    view.put("events", { form: { ...F, ...patch } });
    if (ui) view.setState(ui);
  };
  const put = (patch, ui) => whole({ ...(patch.options ? { old: false } : {}), steps: F.steps.map((x, k) => (k === at ? { ...x, ...patch } : x)) }, ui);
  const edit = (i, patch, ui) => put({ options: E.options.map((x, k) => (k === i ? { ...x, ...patch } : x)) }, ui);
  const crest = (id) => crestOf(factions.find((f) => f.id === id));

  const named = (e) => ({ key: e.id, v: e.id, w: (e.form?.steps[0].title ?? e.title) || "Untitled" });
  const pets = shelf.saved.filter((e) => e.type === "petition").map(named);
  const tales = shelf.saved.filter((e) => e.type !== "petition").map(named);
  const pointAt = (e, set) => {
    const t = EFFECT_TYPES.find((x) => x.id === e.type);
    const kind = t?.fields[0];
    if (kind !== "event" && (kind !== "faction" || e.type === "happiness")) return { sel: null };
    return kind === "event" ? { pre: t.label, sel: e.type === "petition" ? pets : tales, sv: e.eventId ?? "", setS: (ev) => set({ eventId: ev.target.value }) } : { pre: t.label, sel: factions.map((f) => ({ key: f.id, v: f.id, w: f.name })), sv: e.factionId ?? "", setS: (ev) => set({ factionId: ev.target.value }) };
  };
  const face = (e) => {
    if (e.type === "happiness") return { ...crest(e.factionId), num: sign(Number(e.amount) || 0), word: crest(e.factionId).name.replace(/^The /, "") };
    if (e.type === "kw" || e.type === "research") return { pic: false, letter: "", num: sign(Number(e.amount) || 0), word: e.type === "kw" ? "KW" : "RP" };
    return { pic: false, letter: "", num: "", word: e.type === "text" ? e.text : describeEffects([e]).replace(/\.$/, "") };
  };
  const says = (list) => (list.length ? describeEffects(list).replace(/\.$/, "") : "");
  const result = (x, i, w, label) => {
    const list = x[w];
    const id = `${i}${w}`;
    const set = (l, ui) => edit(i, { [w]: l }, ui);
    const first = w === "win" ? 1 : -1;
    const offer = [
      ...factions.filter((f) => !list.some((e) => e.type === "happiness" && e.factionId === f.id)).map((f) => ({ ...crestOf(f), key: f.id, label: f.name, say: false, e: { type: "happiness", factionId: f.id, amount: first } })),
      ...[["kw", "KW"], ["research", "RP"]].filter(([t]) => !list.some((e) => e.type === t)).map(([t, n]) => ({ key: t, label: n, say: true, pic: false, letter: "", e: { type: t, amount: first } })),
      { key: "text", label: "Text", say: true, pic: false, letter: "", e: { type: "text", text: "" } }
    ];
    return {
      label,
      addLabel: `Add to ${label || "result"}`,
      canAdd: S.menu !== id,
      picking: S.menu === id,
      menu: (ev) => { ev.stopPropagation(); view.setState({ menu: id, sel: "" }); },
      others: [{ key: "", v: "", w: "Anything else" }, ...EFFECT_TYPES.filter((t) => !["happiness", "kw", "research", "text"].includes(t.id)).map((t) => ({ key: t.id, v: t.id, w: t.label }))],
      other: (ev) => {
        const type = ev.target.value;
        const kind = EFFECT_TYPES.find((t) => t.id === type)?.fields[0];
        if (!kind) return;
        set([...list, { type, ...(kind === "faction" ? { factionId: factions[0]?.id ?? null } : kind === "event" ? { eventId: (type === "petition" ? pets : tales)[0]?.v ?? null } : { text: "" }) }], { menu: "", sel: id + list.length });
      },
      choices: offer.map((o) => ({ ...o, letter: o.pic || o.say ? "" : o.letter, add: () => set([...list, o.e], { menu: "", sel: id + list.length }) })),
      chips: list.map((e, q) => {
        const live = S.sel === id + q;
        const count = ["happiness", "kw", "research"].includes(e.type);
        const c = face(e);
        const cap = e.type === "happiness" ? 3 : 99;
        const by = (d) => {
          let n = (Number(e.amount) || 0) + d;
          if (n === 0) n += d;
          set(list.map((y, z) => (z === q ? { ...y, amount: Math.max(-cap, Math.min(cap, n)) } : y)));
        };
        return { ...c, ...(live && ["remember", "forget"].includes(e.type) ? { word: e.text } : {}), key: q, letter: c.pic ? "" : c.letter, live, shut: !live, count, text: ["text", "remember", "forget"].includes(e.type), ...pointAt(e, (o) => set(list.map((y, z) => (z === q ? { ...y, ...o } : y)))), col: tint(Number(e.amount) || 0), open: () => view.setState({ sel: id + q, menu: "" }), less: `${c.word} down`, more: `${c.word} up`, down: () => by(-1), up: () => by(1), type: (ev) => set(list.map((y, z) => (z === q ? { ...y, text: ev.target.value } : y))), dropLabel: `Remove ${c.word}`, drop: () => set(list.filter((_, z) => z !== q), { sel: "" }) };
      })
    };
  };

  const jobs = getDomains();
  const keyJob = jobs.find((d) => d.id === E.key);
  const asker = crest(F.from);
  const swap = (from, to) => {
    const list = F.steps.map((p, i) => ({ from: i, ...p }));
    const [one] = list.splice(from, 1);
    list.splice(to, 0, one);
    whole({ steps: list, old: false }, { ...calm, step: to });
  };
  return {
    ev: !isPet,
    isPet,
    saveWord: isPet ? "Save petition" : "Save event",
    events: shelf.list.map((x) => {
      const f = x.form ?? null;
      const many = f ? f.steps.length : x.type === "multiscreen" ? x.pages?.length ?? 1 : x.type === "questline" ? x.stages?.length ?? 1 : 1;
      const pet = f ? f.from !== undefined : x.type === "petition";
      const who = crest(f ? f.from : x.petition?.factionId);
      return { ...who, key: x.id, pic: pet && who.pic, letter: pet && !who.pic ? who.letter : "", pet, name: (f && !f.ownName ? f.steps[0].title : x.title) || (pet ? "New petition" : "New event"), many: many > 1, dots: Array.from({ length: Math.min(8, many) }, (_, i) => ({ key: i })), stepsLabel: `${many} steps`, ...row(x.id === rec.id), open: () => view.pickItem("events", x.id, calm) };
    }),
    fresh: () => view.fresh("events", { type: "single", form: { steps: [page()] } }, calm),
    freshPet: () => view.fresh("events", { type: "petition", petition: { factionId: factions[0]?.id ?? null, turns: 2 } }, calm),
    steps: F.steps.map((x, k) => {
      const on = k === at;
      const many = F.steps.length > 1;
      return {
        key: k, num: k + 1, name: x.title, on: String(on), many: String(many), bg: on ? "#F4EAC9" : "#bfad80", line: on ? "#E8B651" : "#bfad80", can: on && many,
        open: () => view.setState({ ...calm, step: k }),
        dropLabel: `Remove step ${k + 1}`,
        cut: () => whole({ old: false, steps: F.steps.map((p, i) => ({ from: i, ...p })).filter((_, q) => q !== k) }, { ...calm, step: Math.max(0, k - 1) }),
        grab: (e) => { view.held = k; e.dataTransfer.setData("text/plain", String(k)); e.dataTransfer.effectAllowed = "move"; },
        over: (e) => view.held != null && e.preventDefault(),
        drop: (e) => { e.preventDefault(); e.stopPropagation(); const from = view.held; view.held = null; if (from != null && from !== k) swap(from, k); }
      };
    }),
    addStep: () => {
      whole({ old: false, steps: [...F.steps.map((p, i) => ({ from: i, ...p })), { from: -1, ...page() }] }, { ...calm, step: F.steps.length });
      setTimeout(() => { const el = view.root?.querySelector('[aria-label="Steps"]'); if (el) el.scrollLeft = 9999; }, 60);
    },
    art: E.art ? bg(E.art) : "",
    artNone: !E.art,
    pickArt: () => pickImage(E.art, (art) => put({ art })),
    title: E.title,
    body: E.body,
    setTitle: (e) => put({ title: e.target.value }),
    setBody: (html) => put({ body: html }),
    asker: { ...asker, name: asker.name, letter: asker.pic ? "" : asker.letter },
    askers: factions.map((f) => { const c = crestOf(f); return { ...c, key: f.id, letter: c.pic ? "" : c.letter, on: String(F.from === f.id), bd: F.from === f.id ? "#E8B651" : "transparent", pick: () => whole({ from: f.id }) }; }),
    turns: `${F.turns ?? 1} ${F.turns === 1 ? "turn" : "turns"}`,
    lessT: () => whole({ turns: Math.max(1, F.turns - 1) }),
    moreT: () => whole({ turns: Math.min(20, F.turns + 1) }),
    random: !keyJob,
    set: !!keyJob,
    key: keyJob ? seal(keyJob, true) : { name: "Random", d: "", wax: "", ink: "" },
    roles: jobs.map((d) => ({ ...seal(d, E.key === d.id), pick: () => put({ key: E.key === d.id ? "" : d.id }) })),
    skills: SKILLS,
    addOption: () => put({ options: [...E.options, blank()] }, { card: E.options.length, sel: "", menu: "" }),
    options: E.options.map((x, i) => ({
      key: i, named: !isPet, on: S.card === i, off: S.card !== i, edit: () => view.setState({ card: i, sel: "", menu: "" }), name: x.name, setName: (e) => edit(i, { name: e.target.value }),
      dropLabel: `Remove ${x.name || "choice"}`, drop: () => put({ options: E.options.filter((_, k) => k !== i) }, { card: Math.max(0, i - 1), sel: "", menu: "" }),
      kinds: [["fight", "Fight"], ["check", "Check"], ["none", "No roll"]].map(([id, word]) => ({ key: id, word, on: String(x.kind === id), skull: id === "fight", die: id === "check", bg: x.kind === id ? "#F1E6C8" : "transparent", ink: "#1A1C1E", sh: x.kind === id ? "inset 0 0 0 3px #1A1C1E" : "none", pick: () => edit(i, { kind: id }) })),
      fight: x.kind === "fight", check: x.kind === "check", two: isPet || x.kind !== "none", one: !isPet && x.kind === "none", skill: x.skill, setSkill: (e) => edit(i, { skill: e.target.value }), dc: x.dc, setDc: (e) => edit(i, { dc: e.target.value }),
      winSays: says(x.win), loseSays: says(x.lose), win: result(x, i, "win", !isPet && x.kind === "none" ? "" : "Success"), lose: result(x, i, "lose", "Failure")
    }))
  };
}
