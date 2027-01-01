/* Decide: picking a job, then picking what to do with it. */
import { kwForTimes, knownKw, shortRole, holderOf, actionsSpent, mayUseSeat, liveRules } from "../decide.js";
import { describeEffects } from "../factions.js";
import { request } from "../ops.js";
import { artFor, costBox, costPath, costWidth, fitSize, gemFor, plural, sign, tint, titleOf } from "./shared.js";
import { runesFor } from "./runes.js";

const costsOf = (a) => (a?.costs?.length ? a.costs : [1]);
const kwText = (n) => (n ? `${sign(n)} KW` : "");

/** What everyone's picks add up to, and the lines behind it. */
export function planned(L) {
  const lines = new Map();
  let claims = 0;
  let total = 0;
  const add = (name, kw) => {
    if (!kw) return;
    const row = lines.get(name) ?? { kw: 0, times: 0 };
    row.kw += kw;
    row.times += 1;
    lines.set(name, row);
    total += kw;
  };
  if (!L.resolve.resolving) {
    for (const d of L.domains) {
      for (const p of L.seat(d.id).picks) {
        const a = (d.abilities ?? []).find((x) => x.title === p.title) ?? L.general.find((x) => x.title === p.title);
        add(p.title, knownKw(a, claims));
        if (p.title === "Claim a Hex") claims += 1;
      }
    }
  }
  return { total, lines };
}

const slotsFor = (seat, max, lit) => {
  const used = seat.picks.map((p, k) => ({
    key: `u${k}-${p.title}`,
    used: true,
    free: false,
    n: p.title,
    c: p.cost,
    basis: (p.cost - 1) * 8,
    d: costPath([p.cost]),
    vb: `4 0 ${p.cost * 30} 40`,
    w: p.cost * 13.5,
    sw: p.cost * 10.5,
    fs: max > 3 && p.cost < 2 ? 15 : 18,
    label: `Remove ${p.title}`
  }));
  const free = Array.from({ length: Math.max(0, max - actionsSpent(seat)) }, (_, k) => ({ key: `f${k}`, used: false, free: true, lit: k < lit ? "#F4EAC9" : "none" }));
  return [...used, ...free];
};

export function decideVals(view, L) {
  const S = view.state;
  const rules = liveRules();

  // a job somebody has just been given comes to the front
  if (!L.isGM && L.mySeat && view.seatWas !== L.mySeat) S.open = L.mySeat;
  view.seatWas = L.mySeat;
  if (!L.domains.some((d) => d.id === S.open)) S.open = L.mySeat ?? L.domains.find((d) => L.seat(d.id).user)?.id ?? L.domains[0]?.id ?? null;

  const send = (op) => view.decideOp({ domainId: S.open, ...op });
  const roles = L.domains.map((d) => {
    const seat = L.seat(d.id);
    const holder = holderOf(seat);
    const role = shortRole(d.name);
    const on = d.id === S.open;
    const max = L.slotsFor(d.id);
    const room = max - actionsSpent(seat);
    const title = titleOf(d, holder);
    const r = {
      key: d.id,
      id: d.id,
      cur: on,
      off: !on,
      title,
      titleSize: fitSize(title, 540, 46, 22),
      label: title,
      first: holder ? role : d.name === role ? "" : "The",
      second: holder ? holder.name : role,
      sideSize: fitSize([role, holder?.name ?? ""].sort((a, b) => b.length - a.length)[0], 94, 15, 10),
      gem: gemFor(d.name),
      ...artFor(d, holder, on ? 230 : 150),
      done: seat.sealed,
      showSlots: holder || seat.picks.length ? "flex" : "none",
      slots: slotsFor(seat, max, on ? S.drag : 0),
      openMe: () => view.openRole(d.id)
    };
    r.open = r.openMe;
    if (!on) return r;

    const may = mayUseSeat(L.decide, d.id, L.me, rules) && !seat.sealed;
    const own = d.abilities ?? [];
    const all = [...own, ...L.general];
    const look = all.find((a) => a.title === S.look) ?? all.find((a) => a.title === seat.picks[0]?.title) ?? all[0];
    const had = (a) => (costsOf(a).length > 1 ? seat.picks.find((p) => p.title === a.title)?.cost ?? 0 : 0);
    const fits = (a, c) => may && c <= room + had(a) && c !== had(a);
    const add = (a, c) => {
      if (fits(a, c)) send({ type: "add", title: a.title, cost: c });
      view.setState({ look: a.title, drag: 0 });
    };
    const line = (a) => {
      const mine = seat.picks.filter((p) => p.title === a.title);
      const picked = mine.length > 0;
      const ok = costsOf(a)[0] <= room;
      const seen = look === a;
      const kw = kwForTimes(a, mine.length || 1);
      return {
        key: a.title,
        n: a.title,
        on: String(picked),
        d: costPath(picked ? [mine[0].cost] : costsOf(a)),
        cl: picked ? plural(mine[0].cost) : costsOf(a).map(plural).join(" / "),
        times: mine.length > 1 ? `\u00d7${mine.length}` : "",
        kt: kwText(kw),
        kc: picked || ok ? tint(kw) : "#54462a",
        bg: seen ? "#F1E6C8" : picked || ok ? "#C9A57E" : "transparent",
        col: picked || ok ? "#1A1C1E" : "#54462a",
        cur: may && ok ? "grab" : "pointer",
        sh: picked ? "inset 0 0 0 3px #1A1C1E" : ok ? "none" : "inset 0 0 0 1px #b39c6c",
        pick: () => add(a, costsOf(a)[0]),
        look: () => view.setState({ look: a.title, tip: null, pinned: false }),
        less: (e) => {
          e.preventDefault();
          const index = seat.picks.map((p) => p.title).lastIndexOf(a.title);
          if (index >= 0 && may) send({ type: "remove", title: a.title, index });
        },
        grab: (e) => {
          if (!may || !ok) return e.preventDefault();
          e.dataTransfer.setData("text/plain", a.title);
          e.dataTransfer.effectAllowed = "copy";
          view.held = a.title;
          setTimeout(() => view.setState({ drag: costsOf(a)[0], look: a.title, tip: null, pinned: false }), 0);
        },
        letgo: () => {
          view.held = null;
          view.setState({ drag: 0 });
        }
      };
    };
    const ready = room <= 0;
    const long = own.length + L.general.length > 10;
    Object.assign(r, {
      own: own.map(line),
      general: L.general.map(line),
      hasGeneral: L.general.length > 0,
      note: d.note ?? "",
      pad: long ? 30 : 0,
      fade: long ? "linear-gradient(#000 calc(100% - 34px), transparent)" : "none",
      left: room,
      max,
      view: look
        ? {
            n: look.title,
            kt: kwText(knownKw(look)),
            kc: tint(knownKw(look)),
            html: look.description ?? "",
            opts: costsOf(look).map((c) => {
              const can = fits(look, c);
              return {
                key: c,
                cl: `Add, ${plural(c)}`,
                d: costPath([c]),
                w: c * 15,
                vb: `4 0 ${c * 30} 40`,
                no: String(!can),
                bg: can ? "#F4EAC9" : "transparent",
                hov: can ? "#E8B651" : "transparent",
                bd: can ? "#1A1C1E" : "#a98a5c",
                col: can ? "#1A1C1E" : "#7d6540",
                cur: can ? "pointer" : "default",
                pick: () => can && add(look, c)
              };
            })
          }
        : { n: "", html: "", opts: [] },
      over: (e) => view.held && e.preventDefault(),
      drop: (e) => {
        e.preventDefault();
        const a = all.find((x) => x.title === view.held);
        view.held = null;
        if (a) add(a, costsOf(a)[0]);
        else view.setState({ drag: 0 });
      },
      canSeal: may && seat.picks.length > 0,
      sealed: seat.sealed,
      confirm: () => {
        send({ type: "seal" });
        if (L.isGM) view.nextRole(L, d.id);
      },
      unseal: () => (L.isGM || seat.user === L.me) && !L.resolve.resolving && send({ type: "unseal" }),
      go: ready ? { bg: "#8A1C1C", col: "#F4E9C0", gem: "#8A1C1C" } : { bg: "transparent", col: "#8A1C1C", gem: "#DCCB9D" },
      canAssign: L.isGM,
      user: seat.user ?? "",
      people: [{ id: "", name: "\u2014" }, ...game.users.filter((u) => !u.isGM).map((u) => ({ id: u.id, key: u.id, name: u.character?.name ?? u.name }))],
      assign: (e) => send({ type: "assign", holder: e.target.value || null })
    });
    r.slots.forEach((k, i) => {
      if (k.used) k.drop = () => may && send({ type: "remove", title: k.n, index: i });
    });
    return r;
  });

  /* ---- the big banners: everyone without a job picks one here ---- */
  const nobody = !L.domains.some((d) => L.seat(d.id).user);
  const picking = view.tab === "decide" && !S.browsing && (L.isGM ? nobody : !L.mySeat);
  const furled = L.allDomains.filter((d) => d.researchLocked && !L.domains.includes(d));
  const nodeFor = (d) => L.nodes.find((n) => n.grantsDomainId === d.id);
  const big = picking
    ? [
        ...L.domains.map((d) => {
          const seat = L.seat(d.id);
          const holder = holderOf(seat);
          const take = () => view.takeJob(d.id);
          const the = d.name;
          return {
            key: d.id,
            r: shortRole(d.name),
            the,
            size: fitSize(the, 350, 36, 20),
            label: titleOf(d, holder),
            who: holder?.name ?? "",
            hasNote: !!d.note,
            note: d.note,
            free: !holder,
            held: !!holder,
            furled: false,
            hasTags: !!d.tags?.length,
            tags: (d.tags ?? []).map((w) => ({ w })),
            ...artFor(d, holder, holder ? 190 : 300),
            acts: (d.abilities ?? []).map((a) => ({ key: a.title, n: a.title, d: costPath(costsOf(a)), vb: costBox(costsOf(a)), w: costWidth(costsOf(a)) * 0.6, html: a.description ?? "" })),
            slots: slotsFor(seat, L.slotsFor(d.id), 0),
            take
          };
        }),
        ...furled.map((d) => {
          const n = nodeFor(d);
          const w = runesFor(n?.id ?? d.id, "");
          return { key: d.id, furled: true, free: false, held: false, sig: w.sig, rd: w.rd, rb: w.rb, price: n ? `${n.cost ?? 0} RP` : "", sealLabel: n ? `Unreadable, ${n.cost ?? 0} RP` : "Unreadable", seek: () => n && view.setState({ pane: "r", node: n.id }) };
        })
      ]
    : [];
  for (const j of big) {
    j.onKey = (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        j.take?.();
      }
    };
  }
  // the wheel slides the banners along, unless the one under the mouse has
  // more of its own list to show
  const slide = (e) => {
    const row = e.currentTarget;
    const list = [...row.querySelectorAll("[data-list]")].find((x) => x.contains(e.target));
    if (!e.deltaY || e.shiftKey || (list && list.scrollHeight > list.clientHeight + 1) || row.scrollWidth <= row.clientWidth) return;
    e.preventDefault();
    row.scrollLeft += e.deltaY;
  };
  return { slide, deciding: !picking, roles, picking, big, rowPad: L.petitions.length ? 62 : 24 };
}

/* ---- the petitions board that slides out from the left ---- */
export function petitionVals(view, L) {
  const S = view.state;
  const out = S.tray || S.pin;
  const soon = L.petitions.some((p) => p.turnsLeft <= 1);
  const due = (p) => (p.turnsLeft <= 1 ? "Due this turn" : `${p.turnsLeft} turns left`);
  const bits = (effects) => {
    const list = [];
    for (const e of effects ?? []) {
      if (e.type === "happiness" && e.amount) list.push({ f: L.crests.get(e.factionId) ?? null, t: sign(e.amount), col: tint(e.amount) });
      else if (e.type === "kw" && e.amount) list.push({ f: null, t: `${sign(e.amount)} KW`, col: tint(e.amount) });
      else if (e.type === "research" && e.amount) list.push({ f: null, t: `${sign(e.amount)} RP`, col: tint(e.amount) });
      else if (["join", "leave", "tradeOn", "tradeOff"].includes(e.type)) list.push({ f: null, t: describeEffects([e], { factions: L.factions, events: [] }).replace(/\.$/, ""), col: "#1A1C1E" });
    }
    return list;
  };
  const tilts = [-0.7, 0.6, -0.4, 0.5, -0.6, 0.3];
  return {
    hasPets: L.petitions.length > 0 && view.tab === "decide",
    count: L.petitions.length,
    soon,
    calm: !soon,
    trayName: `Petitions, ${L.petitions.length}${soon ? ", Due this turn" : ""}`,
    trayX: out ? 0 : -372,
    trayOn: String(out),
    trayShut: String(!out),
    trayVis: out ? "visible" : "hidden",
    chev: out ? 180 : 0,
    peekOp: out ? 0 : 1,
    peekTray: () => !S.tray && view.setState({ tray: true }),
    leaveTray: () => S.tray && view.setState({ tray: false }),
    inTray: (e) => e.stopPropagation(),
    pinTray: () => view.setState({ pin: !S.pin, tray: !S.pin }),
    pets: [...L.petitions]
      .sort((a, b) => a.turnsLeft - b.turnsLeft)
      .map((p, i) => ({
        ...(L.crests.get(p.factionId) ?? { pic: false, plain: true, letter: "\u2022", src: "" }),
        key: p.id,
        who: L.crests.get(p.factionId)?.name ?? "",
        title: p.title,
        tilt: tilts[i % tilts.length],
        due: due(p),
        col: p.turnsLeft <= 1 ? "#8A1C1C" : "#1A1C1E",
        on: String(S.read === p.id),
        read: S.read === p.id,
        html: p.text,
        fixed: !L.isGM,
        open: () => view.setState({ read: S.read === p.id ? null : p.id }),
        ends: [
          ["Success", p.success, true],
          ["Failure", p.failure, false]
        ].map(([word, effects, won]) => ({ key: word, word, bits: bits(effects), pick: () => request("petition.end", { id: p.id, won }) }))
      }))
  };
}
