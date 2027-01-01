/* Resolve: the actions are put in order, then worked through one by one. */
import { TAX_LEVELS, getReconnoiteredHexes } from "../data.js";
import { clampHappiness, tierOf } from "../factions.js";
import { HOSTILE, bribeCost, costOf, festivalPrice, kindOf, liveAbility, request, taxResult, wartimeResult } from "../ops.js";
import { shortRole } from "../decide.js";
import { lesson } from "../tutorial.js";
import { artFor, costBox, costPath, fitSize, gemFor, personOf, plural, sign, tint } from "./shared.js";

/* Actions that are settled on the map, and the words on their button. */
const ON_MAP = {
  claim: ["claim", "Choose a Hex"],
  "mark-reconnoitered": ["explore", "Choose a Hex"],
  advance: ["explore", "Choose a Hex"],
  build: ["build", "Choose a District"],
  destroy: ["destroy", "Choose a District"],
  "expedite-labour": ["expedite", "Choose a District"],
  "upgrade-building": ["upgrade", "Choose a District"],
  "move-district": ["move", "Choose a District"],
  "apply-transformation": ["transform", "Choose a District"],
  "level-up-store": ["store", "Choose a District"]
};

/** The person and job behind an action. */
function faceOf(e, L) {
  const d = L.allDomains.find((x) => x.id === e.seat) ?? L.allDomains.find((x) => x.name === e.domain) ?? { name: e.domain, portrait: e.art };
  const who = e.heldBy ? personOf(e.heldBy) : null;
  const role = shortRole(d.name);
  return { d, who, role, name: who?.name ?? "", full: who ? `${role} ${who.name}` : d.name };
}
const mine = (e, L) => L.isGM || e.heldBy === L.me;

/* ------------------------------------------------------------------ */
/* Putting them in order                                                */
/* ------------------------------------------------------------------ */
const PER = 8;
const WIDE = 160;
const GAP = 12;
const TALL = 314;
/** Where each place in the order hangs; a short last row sits in the middle. */
const place = (i, n) => {
  const row = Math.floor(i / PER);
  const wide = Math.min(PER, n - row * PER);
  return { x: 720 - (wide * (WIDE + GAP) - GAP) / 2 + (i % PER) * (WIDE + GAP), y: row * TALL };
};

export function orderVals(view, L) {
  const S = view.state;
  const all = L.resolve.entries;
  let list = all.map((e) => e.id);
  if (S.heldCard && list.includes(S.heldCard)) {
    list = list.filter((id) => id !== S.heldCard);
    list.splice(Math.max(0, Math.min(list.length, S.heldTo)), 0, S.heldCard);
  }
  const n = list.length;
  const locked = L.resolve.locked;
  const shrink = Math.min(1, 640 / (Math.ceil(n / PER) * TALL || 1));
  const point = (e) => {
    const box = e.currentTarget.closest("[data-screen]").getBoundingClientRect();
    const z = box.width / 1440;
    return { x: ((e.clientX - box.left) / z - 720) / shrink + 720, y: ((e.clientY - box.top) / z - 294) / shrink };
  };
  return {
    isOrder: true,
    orderZoom: `scale(${shrink})`,
    locked,
    lockOn: String(locked),
    lockWord: locked ? "Unlock Order" : "Lock Order",
    shk: locked ? "none" : "translateY(-7px) rotate(24deg)",
    lock: () => request("resolve.lock", { locked: !locked }),
    startResolving: () => request("resolve.start"),
    cards: all.map((e) => {
      const at = list.indexOf(e.id);
      const q = place(at, n);
      const on = S.heldCard === e.id;
      const f = faceOf(e, L);
      const may = !locked && mine(e, L);
      return {
        key: e.id,
        r: f.role,
        w: f.name,
        n: e.action,
        cd: costPath([e.cost || 1]),
        vb: costBox([e.cost || 1]),
        cl: plural(e.cost || 1),
        ...artFor(f.d, f.who, 130),
        at: at + 1,
        label: `${at + 1}, ${f.full}, ${e.action}`,
        x: on ? S.hx : q.x,
        y: on ? S.hy : q.y,
        z: on ? 9 : 1,
        cls: on ? "" : "slip",
        cur: !may ? "default" : on ? "grabbing" : "grab",
        tf: on ? "rotate(-2deg) scale(1.05)" : "none",
        sh: on ? "drop-shadow(0 14px 12px rgba(0,0,0,.55))" : locked ? "brightness(.88)" : "none",
        grab: (ev) => {
          if (!may || ev.button) return;
          ev.preventDefault();
          const p = point(ev);
          view.grip = { dx: p.x - q.x, dy: p.y - q.y };
          view.setState({ heldCard: e.id, heldTo: at, hx: q.x, hy: q.y });
        },
        key_: (ev) => {
          const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -PER, ArrowDown: PER }[ev.key];
          if (!by || !may) return;
          ev.preventDefault();
          request("resolve.order", { id: e.id, to: at + by });
        }
      };
    }),
    dragCard: (ev) => {
      if (!S.heldCard || !view.grip) return;
      const p = point(ev);
      const x = p.x - view.grip.dx;
      const y = p.y - view.grip.dy;
      let to = 0;
      let near = Infinity;
      for (let i = 0; i < n; i++) {
        const q = place(i, n);
        const d = Math.hypot(q.x - x, q.y - y);
        if (d < near) {
          near = d;
          to = i;
        }
      }
      view.setState({ hx: x, hy: y, heldTo: to });
    },
    dropCard: async () => {
      view.grip = null;
      if (!S.heldCard) return;
      const id = S.heldCard;
      const to = S.heldTo;
      if (all.findIndex((e) => e.id === id) === to) return view.setState({ heldCard: null });
      await request("resolve.order", { id, to });
      // leave it where it was dropped until the new order comes back
      setTimeout(() => view.setState({ heldCard: null }), L.isGM ? 0 : 400);
    }
  };
}

/* ------------------------------------------------------------------ */
/* What an action asks for                                              */
/* ------------------------------------------------------------------ */
const look = (on) => ({ on: String(on), bg: on ? "#F1E6C8" : "#C9A57E", sh: on ? "inset 0 0 0 3px #1A1C1E" : "none" });

function choices(view, L, e) {
  const S = view.state;
  const c = { taxes: false, factions: false, list: false, dc: false, gain: false, war: false, go: false, map: false, roll: false, tip: "", rows: [], picks: [], wars: [], across: 3 };
  if (!e || e.resolved || !mine(e, L) || S.fx) return c;
  const kind = kindOf(e);
  const a = liveAbility(e) ?? e;
  const entryId = e.id;
  const kw = L.kingdom.kw;
  const clear = () => view.setState({ sel: [], spend: null, taxPick: {}, war: null });
  const go = (word, ok, run) => Object.assign(c, { go: true, word, off: String(!ok), goOp: ok ? 1 : 0.5, goHov: ok ? "#571313" : "#8A1C1C", do: async () => ok && (await run()) && clear() });
  const only = (id) => view.setState({ sel: S.sel.includes(id) ? [] : [id] });
  const mains = L.present.filter((f) => tierOf(f).id === "main");
  const card = (f, { bad = false, on = false, l1 = "", c1 = "#1A1C1E", l2 = "", c2 = "#1A1C1E", pick }) => ({ ...L.crests.get(f.id), name: f.name.replace(/^The /, ""), no: String(bad), op: bad ? 0.45 : 1, hov: bad ? "#C9A57E" : "#F1E6C8", ...look(!bad && on), l1, c1, l2, c2, pick: () => !bad && pick?.() });
  c.across = (n => (n <= 4 ? Math.max(3, n) : 4))(mains.length);

  if (ON_MAP[kind]) {
    const [job, word] = ON_MAP[kind];
    return Object.assign(c, { map: true, word, toMap: () => view.toMap(job, e) });
  }
  switch (kind) {
    case "set-taxes": {
      const pickd = S.taxPick;
      const now = (f) => pickd[f.id] ?? L.taxes[f.id];
      c.taxes = true;
      c.rows = mains.map((f) => ({
        ...L.crests.get(f.id),
        levels: Object.entries(TAX_LEVELS).map(([id, t]) => ({ key: id, w: t.label, kw: `${sign(t.kw)} KW`, kc: tint(t.kw), h: sign(t.happiness), hc: tint(t.happiness), ...look(now(f) === id), pick: () => view.setState({ taxPick: { ...pickd, [f.id]: id } }) }))
      }));
      return go(a.title ?? e.action, mains.some(now), () => request("taxes.set", { entryId, taxes: pickd }));
    }
    case "levy-taxes": {
      const all = (e.cost ?? 1) >= 3;
      c.factions = true;
      c.rows = mains.map((f) => {
        const level = L.taxes[f.id];
        const r = level ? taxResult(f, level) : null;
        const bad = !r || r.refused;
        return card(f, { bad, on: all || S.sel.includes(f.id), l1: r?.refused ? "Refuses to pay" : r ? `${sign(r.kw)} KW` : "Not set", c1: r?.refused ? "#8A1C1C" : r ? tint(r.kw) : "#54462a", l2: !bad && r.by ? sign(r.by) : "", c2: tint(r?.by ?? 0), pick: () => !all && only(f.id) });
      });
      return go(a.title ?? e.action, all ? mains.some((f) => L.taxes[f.id]) : S.sel.length, () => request("taxes.levy", { entryId, factionId: S.sel[0] }));
    }
    case "issue-subsidy": {
      const later = L.resolve.entries.filter((x, i) => i > L.at && !x.resolved && (costOf(x) > 0 || ["build", "apply-transformation", "upgrade-building", "move-district"].includes(kindOf(x))));
      c.list = true;
      c.picks = later.map((x) => {
        const was = costOf(x);
        return { key: x.id, n: x.action, who: faceOf(x, L).full, was: was ? `${was} KW` : "", now: was ? `${Math.max(0, was - 2)} KW` : "\u22122 KW", ...look(S.sel.includes(x.id)), pick: () => only(x.id) };
      });
      return later.length ? go("Subsidise", S.sel.length, () => request("subsidy", { entryId, targetId: S.sel[0] })) : go(a.title ?? e.action, true, () => request("done", { entryId }));
    }
    case "gain-kw": {
      const most = Number(a.gainKwMax) || 3;
      if (a.needsRecon && !getReconnoiteredHexes().length) return go(`+${most} KW`, false, () => false);
      if (most <= 1) return go(`+${most} KW`, true, () => request("gain", { entryId, amount: most }));
      const spend = Math.max(0, Math.min(most, S.spend ?? (lesson() === 2 ? 1 : Number(a.kwEffect) || 0)));
      Object.assign(c, { gain: true, gainNow: `${spend ? "+" : ""}${spend} KW`, less: () => view.setState({ spend: Math.max(0, spend - 1) }), more: () => view.setState({ spend: Math.min(most, spend + 1) }) });
      return go(a.title ?? e.action, true, () => request("gain", { entryId, amount: spend }));
    }
    case "tame": {
      const spend = Math.max(0, Math.min(14, kw, S.spend ?? 0));
      const end = (won) => async () => (await request("tame", { entryId, spend, won })) && clear();
      return Object.assign(c, { dc: true, dcNow: 15 - spend, dcKw: spend ? `${sign(-spend)} KW` : "0 KW", dcCol: spend ? "#8A1C1C" : "#1A1C1E", less: () => view.setState({ spend: Math.max(0, spend - 1) }), more: () => view.setState({ spend: Math.max(0, Math.min(kw, 14, spend + 1)) }), roll: true, win: end(true), lose: end(false) });
    }
    case "address-populace": {
      c.factions = true;
      c.rows = mains.map((f) => {
        const bad = (f.happiness ?? 0) > HOSTILE;
        return card(f, { bad, on: S.sel.includes(f.id), l1: sign(f.happiness ?? 0), c1: tint(f.happiness ?? 0), l2: bad ? "" : "Hostile", c2: "#8A1C1C", pick: () => only(f.id) });
      });
      const cost = bribeCost();
      if (S.sel.length) return go(`Bribe them: \u2212${cost} KW`, kw >= cost, () => request("bribe", { entryId, factionId: S.sel[0] }));
      return go(a.title ?? e.action, true, () => request("done", { entryId }));
    }
    case "festival": {
      c.factions = true;
      const cost = festivalPrice(e);
      c.rows = L.present.map((f) => {
        const h = f.happiness ?? 0;
        const next = clampHappiness(f, h + 1);
        const on = S.sel.includes(f.id);
        return card(f, { bad: next === h, on, l1: on ? `${sign(h)} \u2192 ${sign(next)}` : sign(h), c1: tint(on ? next : h), pick: () => view.setState({ sel: on ? S.sel.filter((x) => x !== f.id) : [...S.sel, f.id].slice(-2) }) });
      });
      const can = c.rows.filter((r) => r.no === "false").length;
      return go(`Host a Festival: \u2212${cost} KW`, S.sel.length >= Math.min(2, can) && S.sel.length > 0 && kw >= cost, () => request("festival", { entryId, factionIds: S.sel }));
    }
    case "wartime-efforts": {
      const war = S.war ?? L.atWar;
      c.war = true;
      c.factions = true;
      c.wars = [["At war", true], ["At peace", false]].map(([w, b]) => ({ key: w, w, ...look(war === b), pick: () => view.setState({ war: b }) }));
      c.rows = mains.map((f) => {
        const r = wartimeResult(f, war);
        const bad = !r.kw;
        return card(f, { bad, on: S.sel.includes(f.id), l1: `${sign(r.kw)} KW`, c1: bad ? "#8A1C1C" : "#2f5222", l2: r.by ? sign(r.by) : "", c2: "#8A1C1C", pick: () => only(f.id) });
      });
      return go(a.title ?? e.action, S.sel.length, () => request("wartime", { entryId, factionId: S.sel[0], atWar: war }));
    }
    case "salvage":
      return go(a.title ?? e.action, true, () => request("salvage", { entryId }));
    case "research":
      return go(`+${e.cost || 1} RP`, true, () => request("research.gain", { entryId }));
    case "post-effect":
      return go("Send to Chat", true, () => request("effect.send", { entryId }));
    default:
      if (/^(scry)$/i.test(e.action)) return go("Send to Chat", true, () => request("effect.send", { entryId }));
      return go(a.title ?? e.action, true, () => request("done", { entryId }));
  }
}

/* ------------------------------------------------------------------ */
/* Working through them                                                 */
/* ------------------------------------------------------------------ */
export function resolveVals(view, L) {
  const S = view.state;
  const all = L.resolve.entries;
  const n = all.length;
  // The GM's place moves everyone; a player can look ahead on their own
  // until the GM moves on.
  const shared = Math.max(0, Math.min(n - 1, L.resolve.step ?? 0));
  if (view.sharedStep !== shared) {
    view.sharedStep = shared;
    Object.assign(S, { at: shared, sel: [], spend: null, adj: null, fx: null, taxPick: {}, war: null, sent: [], peek: -1 });
  }
  const at = L.isGM ? shared : Math.max(0, Math.min(n - 1, S.at ?? shared));
  L.at = at;
  const now = all[at] ?? null;
  const go = (i) => {
    if (i === at) return;
    if (L.isGM) request("resolve.step", { step: i });
    else view.setState({ at: i, sel: [], spend: null, adj: null, fx: null, taxPick: {}, war: null, sent: [], peek: -1 });
  };
  const sheets = all.map((e, i) => {
    const f = faceOf(e, L);
    const gem = gemFor(f.d.name);
    const a = liveAbility(e) ?? e;
    return {
      key: e.id,
      cur: i === at,
      oth: i !== at,
      now: i === at ? "step" : "false",
      who: f.full,
      size: fitSize(f.full, 510, 42, 22),
      role: f.role,
      name: f.name,
      act: e.action,
      cd: costPath([e.cost || 1]),
      vb: costBox([e.cost || 1]),
      cl: plural(e.cost || 1),
      ...artFor(f.d, f.who, i === at ? 184 : 158),
      gem,
      done: !!e.resolved,
      todo: !e.resolved,
      line: i === at ? "#E8B651" : "transparent",
      dot: i === at ? "#F4E9C0" : "#a08c5e",
      hasText: !(i === at && kindOf(e) === "set-taxes" && mine(e, L) && !e.resolved),
      html: a.description ?? e.description ?? "",
      go: () => go(i),
      peek: () => view.setState({ peek: i })
    };
  });
  const may = !!now && mine(now, L);
  const bump = (name, args) => () => request(name, { entryId: now.id, ...args });
  const beads = Math.max(0, Math.min(10, Math.floor((1060 - n * 44) / Math.max(1, n - 1))));
  const bead = Math.min(44, Math.floor(1060 / Math.max(1, n)));
  const left = 720 - (n * bead + (n - 1) * beads) / 2;
  const peek = all[S.peek];
  const fx = S.fx;
  const adj = S.adj;
  return {
    sheets,
    shift: 440 - at * 172,
    c: choices(view, L, now),
    notFirst: L.isGM ? at > 0 : at > 0,
    isFirst: at === 0 && L.isGM,
    notLast: at < n - 1,
    isLast: at >= n - 1,
    prev: () => go(at - 1),
    next: () => go(at + 1),
    toOrder: () => request("resolve.stop"),
    toEvent: () => view.goTab("event", true),
    beadGap: beads,
    beadWide: bead,
    chipsShown: may ? "flex" : "none",
    canAdj: may && !adj,
    hasAdj: may && !!adj,
    adjust: () => view.setState({ adj: { kw: L.kingdom.kw } }),
    chips: may && adj
      ? [
          { key: "kw", f: null, plain: true, w: "KW", num: sign(L.kingdom.kw - adj.kw), col: tint(L.kingdom.kw - adj.kw), up: bump("adjust.kw", { by: 1 }), down: bump("adjust.kw", { by: -1 }) },
          ...L.present.map((f) => ({ key: f.id, f: L.crests.get(f.id), plain: false, w: f.name, num: sign(f.happiness ?? 0), col: tint(f.happiness ?? 0), up: bump("adjust.happiness", { factionId: f.id, by: 1 }), down: bump("adjust.happiness", { factionId: f.id, by: -1 }) }))
        ]
      : [],
    fxOpen: String(!!fx),
    fxShow: may && !!fx,
    fxN: fx?.n ?? "",
    fxT: fx?.t ?? "",
    fxPick: () => view.setState({ fx: fx ? null : { n: "", t: "" } }),
    fxSetN: (e) => view.setState({ fx: { ...S.fx, n: e.target.value } }),
    fxSetT: (e) => view.setState({ fx: { ...S.fx, t: e.target.value } }),
    fxOff: String(!fx?.n.trim()),
    fxOp: fx?.n.trim() ? 1 : 0.5,
    fxSend: async () => {
      const f = S.fx;
      if (!f?.n.trim()) return;
      view.setState({ fx: null, sent: [...S.sent, { n: f.n.trim() }] });
      await request("effect.custom", { entryId: now.id, name: f.n, text: f.t });
    },
    sent: S.sent,
    hasTip: !!peek && S.peek !== at,
    beadTipX: Math.max(10, Math.min(1210, left + S.peek * (bead + beads) + bead / 2 - 110)),
    tipWho: peek ? faceOf(peek, L).full : "",
    tipAct: peek?.action ?? "",
    unpeek: () => view.setState({ peek: -1 })
  };
}
