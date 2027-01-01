/* Event: the GM picks one, everybody reads it, and the key person settles it. */
import { MODULE_ID, escapeHTML, getActiveEventChoice, getActiveEventId, getActiveEventPage, getEvents, getQueuedEvents, getQuestlineProgress } from "../data.js";
import { describeEffects } from "../factions.js";
import { choiceKey, choicesNow, eligibleEvents, request } from "../ops.js";
import { shortRole } from "../decide.js";
import { bg, fitSize, gemFor, personOf } from "./shared.js";

/** What to show right now, whatever kind of event it is. */
function pageOf(def) {
  const pick = (p) => ({ art: p?.art || def.art, title: p?.title || def.title, body: p?.body ?? "" });
  if (def.type === "multiscreen" && def.pages?.length) {
    const at = Math.max(0, Math.min(getActiveEventPage(), def.pages.length - 1));
    return { ...pick(def.pages[at]), at, count: def.pages.length };
  }
  if (def.type === "questline" && def.stages?.length) {
    const at = Math.max(0, Math.min(getQuestlineProgress()[def.id] ?? 0, def.stages.length - 1));
    return { ...pick(def.stages[at]), at, count: def.stages.length };
  }
  return { ...pick(null), title: def.title, body: def.body ?? "", at: 0, count: 1 };
}

const sentence = (t) => String(t ?? "");
const isFight = (def) => /\b(combat|fight|attack|ambush|slay|battle|initiative)\b/i.test(`${def.title} ${def.body}`);

export function eventVals(view, L) {
  const S = view.state;
  const def = getEvents().find((e) => e.id === getActiveEventId());
  if (!def) return {};
  const keyId = game.settings.get(MODULE_ID, "eventKeyPerson");
  const jobOf = (id) => L.allDomains.find((d) => L.seat(d.id).user === id);
  const face = (id) => {
    const who = personOf(id);
    const job = jobOf(id);
    return who && { id, name: job ? `${shortRole(job.name)} ${who.name}` : who.name, art: bg(who.art), d: gemFor(job?.name) };
  };
  const key = face(keyId);
  const page = pageOf(def);
  const last = page.at >= page.count - 1;
  const chosen = getActiveEventChoice();
  const done = chosen?.key === choiceKey(def) ? chosen.index : null;
  const may = L.isGM || keyId === L.me;
  const row = (w, t, pick, sealed, open, other) => ({ key: w, w, t, ask: open || sealed, rest: !(open || sealed), on: String(sealed), done: sealed, bd: sealed ? "#1A1C1E" : "#8f6f45", op: other ? 0.55 : 1, pick: (e) => { e.stopPropagation(); if (open && done === null) pick(); } });
  const box = (i, o) => {
    const on = S.evPick === i || o.sealed;
    const open = may && done === null;
    return { key: i, gap: o.rows.length || o.html ? 7 : 0, on: String(on), cur: open ? "pointer" : "default", op: done !== null && !o.sealed ? 0.55 : 1, bg: S.evOver === i && !on && open ? "#F1E6C8" : "#C9A57E", sh: on ? "inset 0 0 0 3px #1A1C1E" : "none", fight: false, html: "", ...o, pick: () => open && S.evPick !== i && view.setState({ evPick: i }), over: () => open && view.setState({ evOver: i }), out: () => view.setState({ evOver: null }) };
  };
  let options = [];
  let two = null;
  const choices = choicesNow(def);
  if ((last || choices.length) && def.type !== "petition") {
    if (choices.length) {
      options = choices.map((c, i) => {
        if (c.kind === "fight" || c.kind === "check") {
          const say = (e) => (e?.length ? describeEffects(e, { factions: L.factions, events: getEvents() }) : "");
          const sure = (won) => done === i && !!chosen.won === won;
          const ready = may && done === null && (S.evPick === i || choices.length === 1);
          return box(i, {
            n: c.label || "",
            fight: c.kind === "fight",
            html: `${c.kind === "check" ? `<p><strong>${escapeHTML(c.skill ?? "")} DC ${Number(c.dc) || 0}</strong></p>` : ""}${c.text ?? ""}`,
            sealed: done === i,
            rows: [true, false].map((won) => row(won ? "Success" : "Failure", say(won ? c.effects : c.failEffects), () => request("event.choose", { index: i, won }), sure(won), ready, done === i && !sure(won)))
          });
        }
        const text = describeEffects(c.effects ?? [], { factions: L.factions, events: getEvents() });
        const nothing = !c.effects?.length;
        return box(i, { n: c.label || `Choice ${i + 1}`, html: c.text ?? "", sealed: done === i, rows: [row("", nothing ? "" : text, () => request("event.choose", { index: i }), done === i, may && done === null && S.evPick === i, false)].filter((r) => r.t || r.ask) });
      });
      for (const o of options) if (o.rows[0] && !o.rows[0].t) o.rows[0].w = o.n;
    } else if (def.outcomes?.length) {
      options = [box(0, { n: "", fight: isFight(def), sealed: done !== null, rows: def.outcomes.map((o, i) => row(o.label, sentence(o.text), () => request("event.outcome", { index: i }), done === `outcome-${i}`, may && done === null, done !== null && done !== `outcome-${i}`)) })];
      options[0].op = 1;
    }
  }
  if (def.type === "petition") {
    const p = def.petition ?? {};
    const pinned = L.petitions.some((x) => x.eventId === def.id);
    const turns = Math.max(1, Number(p.turns) || 2);
    const text = (e) => describeEffects(e ?? [], { factions: L.factions, events: getEvents() });
    options = [box(0, { n: "", sealed: false, rows: [row("Success", text(p.success), () => {}, false, false), row("Failure", text(p.failure), () => {}, false, false)], html: `<p>${turns === 1 ? "You have 1 kingdom turn to see it done." : `You have ${turns} kingdom turns to see it done.`}</p>` })];
    options[0].cur = "default";
    options[0].op = 1;
    if (pinned) options[0].html = "<p>Pinned to the board on the Decide screen.</p>";
    else if (done === "refused") options[0].html = "<p>Turned down.</p>";
    else if (L.isGM)
      two = [
        { key: "no", w: "Turn them down", go: () => request("event.refuse"), bg: "transparent", hov: "#F1E6C8", bd: "#6a5a38", col: "#1A1C1E" },
        { key: "yes", w: "Take it on", go: () => request("event.accept"), bg: "#8A1C1C", hov: "#571313", bd: "#8A1C1C", col: "#F4E9C0" }
      ];
  }
  const people = L.domains.map((d) => L.seat(d.id).user).filter((id, i, a) => id && a.indexOf(id) === i && game.users.get(id));
  const sees = (from) => L.isGM || from === L.me || keyId === L.me;
  const iAmKey = keyId === L.me;
  return {
    hasKey: !!key,
    key: key ?? { name: "", art: "none", d: "" },
    roll: () => request("event.key", {}),
    others: people
      .filter((id) => id !== keyId)
      .map((id) => {
        const w = view.whispers.get(id);
        const f = face(id);
        return { ...f, key: id, label: L.isGM ? `Make ${f.name} the key person` : f.name, hov: L.isGM ? "#2d2b23" : "transparent", said: sees(id) ? w?.text ?? "" : "", typing: sees(id) && !!w?.typing && !w?.text, pick: () => L.isGM && request("event.key", { user: id }) };
      }),
    canWhisper: !L.isGM && !iAmKey && !!key,
    whisper: S.whisper,
    typeWhisper: (e) => {
      view.setState({ whisper: e.target.value });
      view.sendWhisper({ typing: !!e.target.value });
    },
    sendWhisper: (e) => {
      e.stopPropagation();
      if (e.key !== "Enter" || !S.whisper.trim()) return;
      view.sendWhisper({ text: S.whisper.trim() });
      view.setState({ whisper: "" });
    },
    ev: {
      title: page.title,
      size: fitSize(page.title, 590, 42, 24),
      art: page.art ? bg(page.art) : "",
      artH: page.art ? 200 : 120,
      html: page.body,
      options,
      two,
      paged: page.count > 1,
      pips: Array.from({ length: page.count }, (_, i) => ({ key: i, bg: i <= page.at ? "#8A1C1C" : "transparent" })),
      first: page.at === 0,
      last,
      prevOp: page.at === 0 ? 0.35 : 1,
      nextOp: last ? 0.35 : 1,
      prev: () => request("event.page", { by: -1 }),
      next: () => request("event.page", { by: 1 })
    },
    changeEvent: () => request("event.clear")
  };
}

/** The GM's shelf of events. */
export function pickerVals(view, L) {
  const S = view.state;
  const events = getEvents();
  const progress = getQuestlineProgress();
  const card = (e, why = "") => {
    const who = e.petition?.factionId || e.featuredFactionIds?.[0] || e.factionConditions?.[0]?.factionId;
    const c = L.crests.get(who);
    const steps = e.type === "questline" ? (e.stages?.length ?? 0) : e.type === "multiscreen" ? (e.pages?.length ?? 0) : 0;
    return { key: e.id, t: e.title, size: fitSize(e.title, 290, 20, 15), why, art: e.art ? bg(e.art) : "none", quest: steps > 1, ql: e.type === "questline" ? `Stage ${Math.min(steps, (progress[e.id] ?? 0) + 1)}/${steps}` : `${steps} steps`, steps: Array.from({ length: Math.min(8, steps) }, (_, i) => ({ key: i })), pic: !!c?.pic, plain: !!c?.plain, src: c?.src, letter: c?.letter, on: String(S.evCard === e.id), bg: why ? "#E4D5AE" : "#bfad80", pick: () => view.setState({ evCard: e.id }) };
  };
  const lined = getQueuedEvents().map((q) => ({ q, e: events.find((x) => x.id === q.eventId) })).filter((x) => x.e);
  const by = new Map();
  for (const e of events) {
    const name = e.category?.trim() || "Uncategorized";
    if (!by.has(name)) by.set(name, []);
    by.get(name).push(card(e));
  }
  const now = events.find((e) => e.id === S.evCard);
  const steps = now?.type === "questline" ? now.stages?.length ?? 0 : now?.type === "multiscreen" ? now.pages?.length ?? 0 : 0;
  return {
    groups: [...(lined.length ? [{ key: "next", n: "Up next", col: "#E8B651", list: lined.map(({ q, e }) => card(e, q.reason || " ")) }] : []), ...[...by].sort((a, b) => a[0].localeCompare(b[0])).map(([n, list]) => ({ key: n, n, col: "#E4D5AE", list }))],
    chosen: !!now,
    pick: now ? { t: now.title, size: fitSize(now.title, 520, 42, 24), line: steps > 1 ? `${steps} steps` : now.category || "", art: now.art ? bg(now.art) : "none" } : {},
    back: () => view.setState({ evCard: null }),
    showIt: () => {
      const id = S.evCard;
      view.setState({ evCard: null });
      request("event.show", { id });
    },
    none: () => view.endTurn(),
    spin: S.rolling ? "spin" : "",
    roll: () => {
      const list = eligibleEvents().filter((e) => e.id !== S.evCard);
      if (!list.length || S.rolling) return;
      view.setState({ rolling: true });
      setTimeout(() => view.setState({ rolling: false, evCard: list[Math.floor(Math.random() * list.length)].id }), 760);
    }
  };
}
