/* What hangs from the header: factions, districts, research and the
   treasury, plus the end of turn report. */
import { TAX_LEVELS, escapeHTML, getLastTurnReport, getResearchRegions, isBuildingResearchUnlocked } from "../data.js";
import { favourAvailable, ladderRows, tierOf } from "../factions.js";
import { mayResearch, nodeReady, request, wayTo } from "../ops.js";
import { beginTurn, reportWaiting } from "../turn-report.js";
import { bg, crestOf, fitSize, gemFor, picturesOf, sign, tint, wash } from "./shared.js";
import { runesFor } from "./runes.js";
import { planned } from "./decide-part.js";
import { kingdomTutorial } from "./tutorial-part.js";
import { ANSWER, DECOR } from "./templates/research-decor.js";

const row = (on) => ({ on: String(on), bg: on ? "#F1E6C8" : "#C9A57E", sh: on ? "inset 0 0 0 3px #1A1C1E" : "none" });

/* ------------------------------------------------------------------ */
/* Factions                                                             */
/* ------------------------------------------------------------------ */
export function factionVals(view, L) {
  const S = view.state;
  if (S.pane !== "f") return { facOpen: false };
  const at = (n) => 390 + n * 56;
  const KIND = { main: "", minor: "Minor faction", patron: "Patron" };
  const list = L.present;
  const now = list.find((f) => f.id === S.view) ?? list[0] ?? null;
  const reach = (f) => tierOf(f).max;
  let v = null;
  if (now) {
    const h = now.happiness ?? 0;
    const tax = L.taxes[now.id];
    const rival = L.factions.find((f) => f.id === now.rivalId);
    const steps = ladderRows(now);
    v = {
      ...L.crests.get(now.id),
      size: fitSize(now.name, 300, 38, 20),
      facts: [tax && tierOf(now).id === "main" && `Taxes: ${TAX_LEVELS[tax]?.label}`, rival && `At odds with ${rival.name}`].filter(Boolean).join("\n"),
      num: sign(h),
      col: tint(h),
      up: () => request("faction.happiness", { id: now.id, by: 1 }),
      down: () => request("faction.happiness", { id: now.id, by: -1 }),
      leave: () => request("faction.present", { id: now.id, present: false }),
      steps: steps.map((t, k) => ({
        key: t.step,
        n: sign(t.step),
        html: t.text,
        line: t.step < 0 && (steps[k - 1]?.step ?? 0) > 0,
        bg: t.inEffect ? "#F4EAC9" : "transparent",
        sh: t.inEffect ? "inset 0 0 0 3px #1A1C1E" : "inset 0 0 0 1px #a98a5c",
        col: tint(t.step)
      })),
      hasFavour: !!now.favour?.title && tierOf(now).id !== "patron",
      favour: now.favour?.title,
      fHtml: now.favour?.description ?? "",
      fOff: !favourAvailable(now),
      fOp: 1
    };
  }
  const absent = L.factions.filter((f) => !f.present);
  return {
    facOpen: true,
    scale: [-3, -2, -1, 0, 1, 2, 3].map((n) => ({ key: n, n: sign(n), at: at(n) - 216 })),
    facs: list.map((f) => {
      const m = reach(f);
      const h = f.happiness ?? 0;
      return {
        ...L.crests.get(f.id),
        kind: KIND[tierOf(f).id],
        hasKind: !!KIND[tierOf(f).id],
        label: `${f.name}, ${sign(h)}`,
        ...row(f === now),
        from: at(-m),
        long: m * 112,
        at: at(h),
        ticks: Array.from({ length: m * 2 + 1 }, (_, k) => k - m).map((n) => ({ key: n, at: at(n), top: n ? 36 : 29, h: n ? 14 : 28, c: n ? "#54462a" : "#8A1C1C" })),
        look: () => view.setState({ view: f.id })
      };
    }),
    v,
    canInvite: L.isGM && absent.length > 0,
    inviting: L.isGM && S.inviting && absent.length > 0,
    invite: () => view.setState({ inviting: !S.inviting }),
    absent: absent.map((f) => ({
      ...L.crests.get(f.id),
      join: () => {
        view.setState({ inviting: false, view: f.id });
        request("faction.present", { id: f.id, present: true });
      }
    }))
  };
}

/* ------------------------------------------------------------------ */
/* Districts                                                            */
/* ------------------------------------------------------------------ */

/** The faction a district belongs to: one that has to be here to build
 *  it, or one named in its traits. */
export function ownerOf(b, factions) {
  if (b.requiresFactionId && factions.some((f) => f.id === b.requiresFactionId)) return b.requiresFactionId;
  const traits = (b.traits ?? []).map((t) => String(t).toLowerCase());
  return factions.find((f) => traits.includes(String(f.name).replace(/^the /i, "").toLowerCase()))?.id ?? "";
}

const isRoad = (b) => b.id === "road";
/** "at +1 Happiness or higher" in the requirements means exactly that. */
export function meetsFaction(b, factions) {
  if (!b.requiresFactionId) return true;
  const f = factions.find((x) => x.id === b.requiresFactionId);
  if (!f?.present) return false;
  return !(b.flags ?? []).includes("happiness-threshold") || (f.happiness ?? 0) >= 1;
}

export function districtVals(view, L) {
  const S = view.state;
  if (S.pane !== "d") return { distOpen: false };
  const lots = L.buildings.filter((b) => !isRoad(b));
  const opened = (b) => !b.researchLocked || isBuildingResearchUnlocked(b.id);
  const rank = (b) => (opened(b) ? (meetsFaction(b, L.factions) ? 0 : 1) : 2);
  const shade = (b) => (opened(b) ? { fil: "sepia(1) contrast(1.05)", op: meetsFaction(b, L.factions) ? 1 : 0.75 } : { fil: "brightness(0) sepia(1) opacity(.55)", op: 0.6 });
  const now = lots.find((b) => b.id === S.lot) ?? [...lots].sort((a, b) => rank(a) - rank(b))[0] ?? null;
  const wards = [...L.factions.filter((f) => tierOf(f).id === "main").map((f) => f.id), ""];
  const other = new Set(lots.map((b) => ownerOf(b, L.factions)).filter((id) => id && !wards.includes(id)));
  return {
    distOpen: true,
    wards: [...wards.slice(0, -1), ...other, ""]
      .map((id) => {
        const f = L.factions.find((x) => x.id === id);
        return {
          key: id || "general",
          name: f?.name ?? "General",
          has: !!L.crests.get(id)?.src,
          src: L.crests.get(id)?.src ?? "",
          lots: lots
            .filter((b) => ownerOf(b, L.factions) === id)
            .sort((a, b) => rank(a) - rank(b) || (a.cost ?? 0) - (b.cost ?? 0))
            .map((b) => {
              const on = b === now;
              const r = rank(b);
              return {
                key: b.id,
                n: b.name,
                c: b.cost ?? 0,
                pic: bg(b.tileImage || b.icon),
                ...shade(b),
                label: `${b.name}, ${b.cost ?? 0} KW`,
                on: String(on),
                bg: on ? "#F1E6C8" : r ? "transparent" : "#C9A57E",
                ink: r ? "#54462a" : "#1A1C1E",
                pc: (b.cost ?? 0) > L.kingdom.kw ? "#8A1C1C" : r ? "#54462a" : "#1A1C1E",
                sh: on ? "inset 0 0 0 3px #1A1C1E" : r ? "inset 0 0 0 1px #b39c6c" : "none",
                look: () => view.setState({ lot: b.id })
              };
            })
        };
      })
      .filter((w) => w.lots.length),
    b: now && {
      n: now.name,
      pic: bg(now.tileImage || now.icon),
      ...shade(now),
      traits: (now.traits ?? []).map((w) => ({ w })),
      cost: `${now.cost ?? 0} KW`,
      turns: `${now.buildTime ?? 0}${now.buildTime === 1 ? " turn" : " turns"}`,
      hasReq: !!now.prerequisitesText,
      req: now.prerequisitesText,
      reqCol: meetsFaction(now, L.factions) ? "#1A1C1E" : "#8A1C1C",
      html: now.effect ?? "",
      lock: !opened(now),
      toTree: () => view.setState({ pane: "r", node: L.nodes.find((n) => n.grantsBuildingId === now.id)?.id ?? S.node })
    }
  };
}

/* ------------------------------------------------------------------ */
/* Research                                                             */
/* ------------------------------------------------------------------ */
const ROOM = { l: 74, r: 872, t: 104, b: 596 };
const TIER = { small: 0.85, medium: 1, large: 1.15, huge: 1.3, gargantuan: 1.4 };

/** Fits the GM's own layout onto the hide. A tree too big to fit keeps
 *  its pages far enough apart to read and can be dragged around. */
export function layOut(nodes) {
  if (!nodes.length) return { at: new Map(), wide: 0, tall: 0, place: (x, y) => [x, y], zx: 1, zy: 1 };
  const xs = nodes.map((n) => Number(n.x) || 0);
  const ys = nodes.map((n) => Number(n.y) || 0);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const w = Math.max(1, Math.max(...xs) - x0);
  const h = Math.max(1, Math.max(...ys) - y0);
  const fitX = (ROOM.r - ROOM.l) / w;
  const fitY = (ROOM.b - ROOM.t) / h;
  let z = Math.min(fitX, fitY, 0.9);
  // the closest pair still needs room for a page and its name underneath
  let need = 0;
  for (let i = 0; i < nodes.length; i++) {
    for (let j = 0; j < i; j++) {
      const dx = Math.abs(xs[i] - xs[j]);
      const dy = Math.abs(ys[i] - ys[j]);
      if (!dx && !dy) continue;
      need = Math.max(need, Math.min(122 / (dx || 1e-6), 142 / (dy || 1e-6)));
    }
  }
  z = Math.max(z, Math.min(need, 1.6));
  const zx = Math.max(z, Math.min(fitX, z * 1.5));
  const zy = Math.max(z, Math.min(fitY, z * 1.5));
  const wide = w * zx;
  const tall = h * zy;
  const ox = (ROOM.l + ROOM.r) / 2 - wide / 2;
  const oy = (ROOM.t + ROOM.b) / 2 - tall / 2;
  return { at: new Map(nodes.map((n, i) => [n.id, [ox + (xs[i] - x0) * zx, oy + (ys[i] - y0) * zy]])), wide, tall, place: (x, y) => [ox + (x - x0) * zx, oy + (y - y0) * zy], zx, zy };
}

const MID = [(ROOM.l + ROOM.r) / 2, (ROOM.t + ROOM.b) / 2];
/** Where the tree has been dragged to and how close it is: z, and how far
 *  its middle sits from the middle of the hide. It never leaves the hide. */
function lookFrom(view, plan, c = view.cam) {
  if (!c) return lookFrom(view, plan, { z: 1, x: Math.max(0, (plan.wide - (ROOM.r - ROOM.l)) / 2), y: 0 });
  const fit = Math.min((ROOM.r - ROOM.l) / (plan.wide || 1), (ROOM.b - ROOM.t) / (plan.tall || 1));
  const z = Math.max(Math.min(0.8, fit), Math.min(2.4, c.z));
  // room to spare at the edges once it's any closer than usual, so the
  // spot under the mouse stays under the mouse
  const spare = z > Math.min(1, fit) + 0.01 ? 260 : 0;
  const x = Math.max(0, (plan.wide * z - (ROOM.r - ROOM.l)) / 2 + spare);
  const y = Math.max(0, (plan.tall * z - (ROOM.b - ROOM.t)) / 2 + spare);
  return { z, x: Math.max(-x, Math.min(x, c.x)), y: Math.max(-y, Math.min(y, c.y)), roams: x > 0 || y > 0 };
}
const pageAt = (c) => `translate(${(MID[0] + c.x - MID[0] * c.z).toFixed(2)}px,${(MID[1] + c.y - MID[1] * c.z).toFixed(2)}px) scale(${c.z.toFixed(4)})`;

export function researchVals(view, L) {
  const S = view.state;
  if (S.pane !== "r") {
    view.drawnNodes = null;
    return { resOpen: false };
  }
  const nodes = L.nodes;
  const plan = layOut(nodes);
  const cam = (view.cam = lookFrom(view, plan));
  const pan = [0, 0];
  const at = (id) => plan.at.get(id);
  /** The same spot as it's seen on the hide, after dragging and zooming. */
  const out = (p) => [MID[0] + view.cam.x + (p[0] - MID[0]) * view.cam.z, MID[1] + view.cam.y + (p[1] - MID[1]) * view.cam.z];
  // Dragging and zooming slide the finished page about; nothing is drawn
  // again until the hand stops.
  const slide = (clip, to) => {
    view.cam = lookFrom(view, plan, to);
    const page = clip.querySelector(".page");
    page.style.willChange = "transform";
    page.style.transform = pageAt(view.cam);
    clearTimeout(view.slid);
    view.slid = setTimeout(() => {
      page.style.willChange = "";
      view.redraw();
    }, 220);
  };
  const spot = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const k = r.width / e.currentTarget.offsetWidth || 1;
    return [(e.clientX - r.left) / k, (e.clientY - r.top) / k];
  };
  const known = (n) => !!n?.unlocked;
  const kind = (n) => (known(n) ? 2 : nodeReady(n, nodes) ? 1 : 0);
  const size = (n) => TIER[n.tier] ?? 1;

  // someone just unlocked a page (me or anyone else): play it once
  const ids = new Set(nodes.filter(known).map((n) => n.id));
  if (view.drawnNodes) {
    const fresh = [...ids].find((id) => !view.drawnNodes.has(id));
    if (fresh) {
      S.fresh = fresh;
      S.node = fresh;
      clearTimeout(view.freshTimer);
      view.freshTimer = setTimeout(() => view.setState({ fresh: null }), 3400);
    }
  }
  view.drawnNodes = ids;

  const now = nodes.find((n) => n.id === S.node) ?? nodes.find((n) => kind(n) === 1) ?? nodes[0] ?? null;
  const F = nodes.find((n) => n.id === S.fresh) ?? null;
  const woke = F ? nodes.filter((n) => (n.prerequisites ?? []).includes(F.id) && kind(n) === 1).map((n) => n.id) : [];
  const links = [];
  for (const n of nodes) {
    for (const id of n.prerequisites ?? []) {
      const from = nodes.find((x) => x.id === id);
      const a = at(id);
      const b = at(n.id);
      if (!from || !a || !b) continue;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const u = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
      const ga = 50 * size(from);
      const gb = 50 * size(n);
      if (len < ga + gb + 4) continue;
      links.push({ from, to: n, d: `M${(a[0] + u[0] * ga).toFixed(1)} ${(a[1] + u[1] * ga).toFixed(1)}L${(b[0] - u[0] * gb).toFixed(1)} ${(b[1] - u[1] * gb).toFixed(1)}` });
    }
  }
  // the way to the page everyone is saving towards
  const goal = nodes.find((n) => n.id === L.goal && !n.unlocked) ?? null;
  const way = goal ? wayTo(goal, nodes) : null;
  const aimAt = (n) => `Research Goal: ${kind(n) ? `${n.name} ` : ""}${L.rp}/${wayTo(n, nodes).cost} RP`;
  const onWay = (l) => !!way && way.ids.has(l.to.id) && (known(l.from) || way.ids.has(l.from.id));
  const join = (f) => links.filter(f).map((l) => l.d).join(" ") || "M0 0";
  const pictureOf = (n) => {
    if (n.icon) return bg(n.icon);
    const b = L.buildings.find((x) => x.id === n.grantsBuildingId);
    const t = n.grantsTransformationId && view.transformations().find((x) => x.id === n.grantsTransformationId);
    const d = L.allDomains.find((x) => x.id === n.grantsDomainId);
    const to = t && L.buildings.find((x) => x.id === t.toBuildingId);
    const src = b?.tileImage || t?.icon || to?.tileImage || (d ? "" : "");
    return src ? bg(src) : "";
  };
  const markOf = (n) => gemFor(L.allDomains.find((x) => x.id === n.grantsDomainId)?.name ?? "");
  const may = mayResearch(game.user, L.decide.seats);
  const gk = now ? kind(now) : 0;
  const cost = Number(now?.cost) || 0;
  const poor = cost > L.rp;
  const middle = () => (now ? out(at(now.id)) : [460, 360]);
  const centre = middle();
  const f = F ? at(F.id) : [0, 0];
  const fo = out(f);

  const hold = () => {
    if (!may || gk !== 1 || poor || S.holding) return;
    clearTimeout(view.burn);
    view.setState({ holding: true });
    view.burn = setTimeout(() => {
      view.setState({ holding: false });
      request("research.unlock", { id: now.id });
    }, 1200);
  };
  const shine = (el, x, y, rest) => {
    const glow = el.querySelector(".glow");
    glow?.classList.toggle("resting", rest);
    const c = middle();
    if (glow) glow.style.transform = rest ? `translate(${c[0]}px,${c[1]}px) scale(.62)` : `translate(${x}px,${y}px)`;
  };
  const drop = () => {
    clearTimeout(view.burn);
    if (S.holding) view.setState({ holding: false });
  };

  return {
    resOpen: true,
    decor: DECOR,
    answer: ANSWER,
    newly: !!F,
    great: !!F?.grantsDomainId,
    fx: fo[0],
    fy: fo[1],
    px: f[0],
    py: f[1],
    page: pageAt(cam),
    newNear: join((l) => F && l.from.id === F.id && !known(l.to)),
    rp: L.rp,
    rpLabel: `${L.rp} RP`,
    rpX: 222,
    rpY: 10,
    rpEdit: L.isGM && S.rpEdit,
    rpClick: () => L.isGM && view.setState({ rpEdit: true }),
    rpSet: (e) => {
      request("rp.set", { rp: e.target.value });
      view.setState({ rpEdit: false });
    },
    rpDone: () => view.setState({ rpEdit: false }),
    editTree: () => view.openEditor("research"),
    lit: join((l) => known(l.from) && known(l.to)),
    way: join(onWay),
    hasGoal: !!goal,
    goalName: goal && kind(goal) ? goal.name : "",
    goalCost: way ? `${L.rp}/${way.cost} RP` : "",
    goalTip: goal ? aimAt(goal) : "",
    toGoal: () => {
      const p = at(goal.id);
      view.cam = lookFrom(view, plan, { z: view.cam.z, x: -(p[0] - MID[0]) * view.cam.z, y: -(p[1] - MID[1]) * view.cam.z });
      view.setState({ node: goal.id, holding: false });
    },
    near: join((l) => !onWay(l) && known(l.from) && !known(l.to) && !(F && l.from.id === F.id)),
    faint: join((l) => !onWay(l) && !known(l.from)),
    sx: centre[0],
    sy: centre[1],
    gripOp: S.holding ? 1 : 0,
    gripT: S.holding ? "1.2s" : ".3s",
    // the light follows the mouse over the hide, and rests on the chosen page
    // when the mouse goes to read about it
    candle: (e) => {
      const el = e.currentTarget;
      const r = el.getBoundingClientRect();
      const z = r.width / 1272;
      const x = (e.clientX - r.left) / z;
      const y = (e.clientY - r.top) / z;
      if (view.dragTree) {
        const d = view.dragTree;
        d.far ||= Math.hypot(x - d.mx, y - d.my) > 5;
        if (d.far) slide(el, { z: d.z, x: d.x + x - d.mx, y: d.y + y - d.my });
        return;
      }
      shine(el, x, y, x > 926);
    },
    settle: (e) => {
      view.dragTree = null;
      shine(e.currentTarget, 0, 0, true);
    },
    panStart: (e) => {
      view.letGo = null;
      if (e.button || !view.cam.roams) return;
      const [mx, my] = spot(e);
      view.dragTree = { ...view.cam, mx, my, far: false };
    },
    panEnd: () => {
      view.letGo = view.dragTree;
      setTimeout(() => (view.letGo = null), 50);
      view.dragTree = null;
    },
    // towards whatever's under the mouse
    zoomTree: (e) => {
      e.preventDefault();
      const c = view.cam;
      const [mx, my] = spot(e);
      const by = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1) * 0.0016);
      const { z } = lookFrom(view, plan, { ...c, z: c.z * by });
      slide(e.currentTarget, { z, x: mx - MID[0] - ((mx - MID[0] - c.x) / c.z) * z, y: my - MID[1] - ((my - MID[1] - c.y) / c.z) * z });
    },
    treeCur: cam.roams ? "grab" : "default",
    ...picturesOf(getResearchRegions()
      .filter((r) => r.isImage)
      .map((r) => {
        const p = plan.place(Number(r.x) || 0, Number(r.y) || 0);
        return { k: r.id, x: p[0] + pan[0], y: p[1] + pan[1], w: (r.width ?? 400) * plan.zx, h: (r.height ?? 400) * plan.zy, src: r.imagePath, a: r.bgOpacity ?? 100, fade: r.edgeFade, z: r.zIndex ?? -1 };
      })),
    washes: getResearchRegions()
      .filter((r) => !r.isImage && r.id !== "__global_config__")
      .map((r) => {
        const p = plan.place(Number(r.x) || 0, Number(r.y) || 0);
        const q = { k: r.id, x: p[0] + pan[0], y: p[1] + pan[1], w: (r.width ?? 400) * plan.zx, h: (r.height ?? 300) * plan.zy };
        const a = (r.bgOpacity ?? 26) / 100;
        return { key: r.id, d: wash(q), col: r.color ?? "#8A1C1C", a, e: Math.min(0.85, a * 1.5), x: q.x + q.w / 2, y: q.y + 12, t: r.title };
      }),
    nodes: nodes.map((n, q) => {
      const k = kind(n);
      const on = n === now;
      const z = size(n);
      const [x, y] = at(n.id);
      const pic = pictureOf(n);
      const c = Number(n.cost) || 0;
      const w = runesFor(n.id, view.plain(n.description));
      return {
        ...w,
        key: n.id,
        cls: S.holding && on ? "strain" : F && n.id === F.id ? "fresh" : woke.includes(n.id) ? "woke" : "",
        woke: woke.includes(n.id),
        drawing: S.holding && on,
        name: n.name,
        label: k ? n.name + (k === 2 ? "" : `, ${c} RP`) : `Unreadable, ${c} RP`,
        w: 84 * z,
        h: 84 * z,
        x: x - 42 * z,
        y: y - 42 * z,
        tilt: [-8, 5, -3, 9, -6, 4, 7][q % 7],
        on: String(on),
        flag: n === goal,
        past: k === 2,
        clear: k > 0,
        dark: k === 0,
        pic: !!pic,
        gem: !pic,
        art: pic || "none",
        d: pic ? "" : markOf(n),
        fil: k === 2 ? "sepia(1) contrast(1.15)" : "grayscale(1) invert(1) sepia(.45) brightness(.92) contrast(1.15)",
        gc: k === 2 ? "#4a2f12" : "#cdbb92",
        ink: on || way?.ids.has(n.id) ? "#E8B651" : k ? "#cdbb92" : "#a8382d",
        lw: on ? 2.6 : 1.7,
        dash: k === 1 ? "9 6" : "none",
        nc: on ? "#F4E9C0" : "#cdbb92",
        priced: k === 1,
        c,
        pc: c > L.rp ? "#c4483a" : "#F4E9C0",
        look: () => {
          // letting go of a drag isn't a click
          if (view.letGo?.far) return;
          clearTimeout(view.burn);
          view.setState({ node: n.id, holding: false });
        }
      };
    }),
    g: now && {
      ...runesFor(now.id, view.plain(now.description)),
      sealed: gk === 2,
      aims: gk !== 2,
      aimTip: aimAt(now),
      aim: () => request("research.goal", { id: now.id }),
      aimOn: String(now === goal),
      aimBg: now === goal ? "#8A1C1C" : "transparent",
      aimInk: now === goal ? "#F4E9C0" : "#5b3d1c",
      stamp: F && F.id === now.id ? "press stamp" : "",
      pool: !!F && F.id === now.id,
      hc: S.holding ? "strain" : poor ? "" : "ready",
      clip: S.holding ? "0%" : "100%",
      ease: S.holding ? "cubic-bezier(.45,.05,.7,.95)" : "ease-out",
      clear: gk > 0,
      dark: gk === 0,
      pic: !!pictureOf(now),
      gem: !pictureOf(now),
      art: pictureOf(now) || "none",
      d: markOf(now),
      name: now.name,
      size: fitSize(now.name, 420, 30, 20),
      html: `${now.description ?? ""}${now.grantsLabel ? `<p><strong>${escapeHTML(now.grantsLabel)}</strong></p>` : ""}`,
      pre: (now.prerequisites ?? [])
        .map((id) => nodes.find((n) => n.id === id))
        .filter((n) => n && !known(n))
        .map((n) => ({ ...runesFor(n.id, view.plain(n.description)), key: n.id, name: n.name, clear: kind(n) > 0, dark: kind(n) === 0, w: runesFor(n.id, view.plain(n.description)).rw * 1.1 })),
      can: gk === 1 && may,
      c: cost,
      poor: String(poor),
      bb: poor ? "#a98a5c" : "#8A1C1C",
      bc: poor ? "#7d6540" : "#8A1C1C",
      cur: poor ? "default" : "pointer",
      fill: S.holding ? "100%" : "0%",
      time: S.holding ? "1.2s" : ".25s"
    },
    magisterGem: gemFor("magister"),
    hold,
    holdKey: (e) => {
      if ((e.key === " " || e.key === "Enter") && !e.repeat) {
        e.preventDefault();
        hold();
      }
    },
    drop
  };
}

/* ------------------------------------------------------------------ */
/* Treasury                                                             */
/* ------------------------------------------------------------------ */
export function treasuryVals(view, L) {
  const S = view.state;
  const plan = planned(L);
  if (S.pane !== "k") return { kwOpen: false, planTotal: plan.total };
  const line = (n, x, v, extra = {}) => ({ key: n + x, n, x, v: `${sign(v)} KW`, col: tint(v), still: true, ...extra });
  const I = L.income;
  const income = [
    ...(I.base || L.isGM ? [line("Regular income and upkeep", "", I.base, L.isGM ? { still: false, edit: true, raw: I.base, set: (e) => request("kw.set", { delta: e.target.value }) } : {})] : []),
    ...I.districts.filter((r) => r.total).map((r) => line(r.name, r.detail ? "" : r.count > 1 ? `\u00d7${r.count}` : "", r.total)),
    ...(I.storage ? [line("Full storage bonus", "", I.storage)] : []),
    ...I.trade.map((r) => line(`Trade with ${r.name}`, "", r.total))
  ];
  const then = L.kingdom.kw + plan.total + L.perTurn;
  return {
    planTotal: plan.total,
    kwOpen: true,
    kwNow: L.kingdom.kw,
    kwNowCol: L.kingdom.kw < 0 ? "#8A1C1C" : "#1A1C1E",
    kwStill: !L.isGM,
    kwEdits: L.isGM,
    setKw: (e) => e.target.value !== "" && request("kw.set", { kw: e.target.value }),
    hasPlan: plan.lines.size > 0,
    plan: [...plan.lines].map(([n, r]) => line(n, r.times > 1 ? `\u00d7${r.times}` : "", r.kw)),
    income,
    nextTurn: L.turn + 1,
    kwThen: String(then).replace("-", "\u2212"),
    kwThenCol: then < 0 ? "#8A1C1C" : "#1A1C1E"
  };
}

/* ------------------------------------------------------------------ */
/* End of turn report                                                   */
/* ------------------------------------------------------------------ */
export function reportVals(view, L) {
  const S = view.state;
  const report = getLastTurnReport();
  const open = S.pane === "t" || reportWaiting(report);
  if (!open || !report?.id) return { repOpen: false };
  const i = { n: 2 };
  const rows = (list) =>
    (list ?? []).map((r, q) => {
      const value = typeof r.value === "number" ? r.value : null;
      return { key: q, i: ++i.n, n: r.label, x: r.detail ?? (r.count ? `\u00d7${r.count}` : ""), v: value === null ? "" : `${sign(value)}${r.unit ? ` ${r.unit}` : ""}`, col: r.tone === "good" ? "#2f5222" : r.tone === "bad" ? "#8A1C1C" : "#1A1C1E" };
    });
  const part = (title) => report.sections?.find((s) => s.title === title)?.rows ?? [];
  const block = (t, list) => {
    i.n += 1;
    const at = i.n;
    return { key: t, t, i: at, rows: rows(list) };
  };
  const moods = report.moods ?? null;
  const during = part("During the turn").filter((r) => !(moods && r.unit === "mood") && r.unit !== "RP" && !(r.unit === "" || r.count));
  const found = part("During the turn").filter((r) => r.unit === "RP" || r.unit === "" || r.count);
  const left = [block("During the turn", during), block("Income", part("Income"))].filter((s) => s.rows.length);
  const facs = (moods ?? [])
    .filter((m) => m.from !== m.to || m.steps?.length)
    .map((m) => {
      const c = crestOf(L.factions.find((f) => f.id === m.id) ?? m);
      const x = (n) => 150 + n * 42;
      const g = x(m.from);
      return {
        ...c,
        i: ++i.n,
        key: m.id,
        name: m.name,
        label: `${sign(m.from)} to ${sign(m.to)}`,
        at: x(m.to),
        by: m.to === m.from ? "" : sign(m.to - m.from),
        col: tint(m.to - m.from),
        ghost: m.to === m.from ? "M0 0" : `M${g - 14} 14 H${g + 14} V31 C${g + 14} 40 ${g + 8} 45 ${g} 48 C${g - 8} 45 ${g - 14} 40 ${g - 14} 31 Z`,
        ticks: [{ key: "l", d: `M${x(-m.max)} 31 H${x(m.max)}`, c: "#54462a" }, ...Array.from({ length: m.max * 2 + 1 }, (_, k) => k - m.max).map((n) => ({ key: n, d: n ? `M${x(n)} 24 V38` : `M${x(0)} 17 V45`, c: n ? "#54462a" : "#8A1C1C" }))],
        steps: (m.steps ?? []).map((t) => ({ key: t.step, n: sign(t.step), html: t.text, col: tint(t.step) }))
      };
    });
  const news = [...found, ...part("News"), ...(moods ? [] : part("Mood effects in play"))];
  const people = (report.people ?? []).map((p) => ({ ...p, key: p.role, i: ++i.n, gem: gemFor(p.role), acts: p.acts.map((a) => (a.n > 1 ? `${a.t} \u00d7${a.n}` : a.t)).join(", ") }));
  const newsRows = rows(news);
  const foot = kingdomTutorial.foot(view, report);
  return {
    repOpen: true,
    written: S.written ? "written" : "",
    skip: () => !S.written && view.setState({ written: true }),
    begin: (e) => {
      e.stopPropagation();
      beginTurn(report);
      if (foot.goGo) return foot.goGo(e);
      view.setState({ pane: "", written: false });
      view.goTab("decide");
    },
    rep: {
      ...foot,
      turn: report.turn,
      next: report.nextTurn ?? report.turn + 1,
      hasStart: report.kwStart !== null && report.kwStart !== undefined,
      start: report.kwStart,
      left,
      end: String(report.kwEnd).replace("-", "\u2212"),
      endCol: report.kwEnd < 0 ? "#8A1C1C" : "#1A1C1E",
      hasFacs: facs.length > 0,
      facs,
      hasNews: newsRows.length > 0,
      news: [{ key: "n", rows: newsRows }],
      hasRight: facs.length > 0 || newsRows.length > 0,
      hasPeople: people.length > 0,
      people,
      cols: Math.min(5, Math.max(1, people.length))
    }
  };
}
