/* The tutorial on each player's screen: a red pencil ring round the next
   thing to do, with a note when it needs one. Nothing has to be clicked
   away; the ring moves on when the thing is done. */
import { MODULE_ID, getActiveEventId, getBuildings, getClaimedHexes, getDomains, getFactions, getHiddenKinds, getKingdomName, getLastTurnReport, getUniversalActions } from "../data.js";
import { firstAction, jobKey, lesson, tutorialState } from "../tutorial.js";
import { beginTutorial, endTutorial, settle } from "../tutorial-ops.js";
import { shortRole } from "../role-name.js";
import { kingdomScene, onThisScene } from "../land.js";
import { reportWaiting } from "../turn-report.js";
import { bg, personOf, plainText } from "./shared.js";

/* ---------------- drawing the pencil ---------------- */

/** Twice round a box by hand, never quite closing. */
function scribble([x, y, w, h]) {
  const P = [];
  const n = 64;
  const e = w > h * 1.6 ? 0.58 : 0.9;
  const sq = (c) => Math.sign(c) * Math.abs(c) ** e;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const a = -2.3 + t * Math.PI * 4.25;
    const k = 1 + 0.05 * Math.sin(a * 1.7 + 1) + (t - 0.5) * 0.09;
    P.push([x + ((sq(Math.cos(a)) * w) / 2) * k + (t - 0.5) * 7, y + ((sq(Math.sin(a)) * h) / 2) * k + Math.sin(a * 0.5) * 4 - (t - 0.5) * 5]);
  }
  let d = `M${P[0].map((c) => c.toFixed(1)).join(" ")}`;
  for (let i = 1; i < P.length - 1; i++) {
    const m = [(P[i][0] + P[i + 1][0]) / 2, (P[i][1] + P[i + 1][1]) / 2];
    d += `Q${[...P[i], ...m].map((c) => c.toFixed(1)).join(" ")}`;
  }
  return d;
}

/** A hint as what the markup wants. box is [middle x, middle y, wide, tall];
 *  side says where the note goes. */
export function drawHint(h, wide = 1440, tall = 1060) {
  if (!h?.box) return { rings: [], saying: false };
  const [x, y, w, t] = h.box;
  const room = h.w ?? 340;
  const A = h.arrow;
  const turn = Math.atan2(110, 60);
  const wing = (b) => `${(A[2] - 24 * Math.cos(turn + b)).toFixed(1)} ${(A[3] - 24 * Math.sin(turn + b)).toFixed(1)}`;
  let side = h.side ?? "d";
  if (side === "r" && x + w / 2 + 16 + room > wide - 8) side = "l";
  if (side === "l" && x - w / 2 - 16 - room < 8) side = x + w / 2 + 16 + room <= wide - 8 ? "r" : "d";
  if (side === "d" && y + t / 2 + 110 > tall) side = "u";
  const mid = Math.max(room / 2 + 12, Math.min(wide - room / 2 - 12, x));
  const at = h.at ?? { r: [x + w / 2 + 16, y], l: [x - w / 2 - 16, y], d: [mid, y + t / 2 + 14], u: [mid, y - t / 2 - 14] }[side];
  return {
    rings: [{ key: `${h.id}|${h.box.map((n) => Math.round(n / 6)).join()}`, d: scribble(h.box), arrow: !!A, line: A ? `M${A[0]} ${A[1]}C${A[0] - 26} ${A[1] + 90} ${A[2] - 60} ${A[3] - 110} ${A[2]} ${A[3]}` : "", tip: A ? `M${wing(0.55)}L${A[2]} ${A[3]}L${wing(-0.55)}` : "" }],
    saying: !!h.say,
    say: h.say ?? "",
    strong: h.strong ?? "",
    exT: h.exT ?? "",
    after: h.after ?? "",
    spe: h.strong ? "auto" : "none",
    swide: room,
    sx0: at[0],
    sy0: at[1],
    sturn: h.at ? "none" : { r: "translate(0,-50%)", l: "translate(-100%,-50%)", d: "translate(-50%,0)", u: "translate(-50%,-100%)" }[side]
  };
}

/* ---------------- finding things on the screen ---------------- */

function finder(root) {
  const stage = root.querySelector("[data-screen]");
  const S = stage.getBoundingClientRect();
  const z = S.width / stage.offsetWidth || 1;
  const box = (el, px = 26, py = 20) => {
    const r = el?.getBoundingClientRect();
    return r?.width ? [(r.left + r.width / 2 - S.left) / z, (r.top + r.height / 2 - S.top) / z, r.width / z + px, r.height / z + py] : null;
  };
  return { box, one: (sel) => stage.querySelector(sel), all: (sel) => [...stage.querySelectorAll(sel)] };
}
/** What an action does, in the GM's own words, for the underlined name. */
function rule(name) {
  const a = [...getDomains().flatMap((d) => d.abilities ?? []), ...getUniversalActions()].find((x) => x.title === name);
  return a ? plainText(String(a.description ?? "").replace(/<\/(p|li)>/gi, "$& ")).replace(/\s+/g, " ") : "";
}
const nameOf = (key, test) => {
  const d = getDomains().find((x) => jobKey(x) === key);
  return [...(d?.abilities ?? []), ...getUniversalActions()].find((a) => test.test(a.title))?.title ?? "";
};

/** Everything in the timeline has been done. */
const list0 = (L) => L.resolve.entries.every((e) => e.resolved);

/* ---------------- what to point at ---------------- */

function hint(view, L) {
  const n = lesson();
  const S = view.state;
  const { box, one, all } = finder(view.root);
  if (S.starting) return S.hands?.moved ? null : { id: "swap", box: box(one("main button[draggable]"), 40, 30), say: "You can drag your token to swap jobs.", w: 300 };
  if (!n || L.isGM || S.pop) return null;

  // the end of a turn
  const report = getLastTurnReport();
  if (S.pane === "t" || reportWaiting(report)) {
    if (report.turn === 1) return { id: "sum", box: box(all('.proclaim [aria-label="Report"] > div:first-child > .ink').at(-1), 44, 30), side: "r", say: "This is your kingdom's wealth going into next turn.", w: 320 };
    const lost = report.turn === 2 && (report.moods ?? []).findIndex((m) => m.to < m.from);
    if (lost === false || lost < 0) return null;
    const row = all('.proclaim [role="img"]').find((x) => / to /.test(x.getAttribute("aria-label")) && x.closest(".ink").textContent.includes(report.moods[lost].name))?.closest(".ink");
    return { id: "lost", box: box(row, 38, 26), say: "This faction lost happiness. These are the effects going into next turn.", w: 340 };
  }

  const going = L.resolve.resolving && L.resolve.entries.length;
  if (S.pane === "r" && n === 3) {
    if (S.holding) return null;
    const hold = one("button.hold");
    if (hold && hold.getAttribute("aria-disabled") !== "true") return { id: "hold", box: box(hold, 30, 24), side: "l", say: "Click and hold...", w: 240 };
    return S.fresh || L.rp ? null : { id: "shut", box: box(one('[role="dialog"][aria-label="Research"] button[aria-label="Close"]'), 20, 20) };
  }
  if (S.pane) return null;

  /* ---- Decide ---- */
  if (view.tab === "decide") {
    const nav = () => going && !list0(L) && { id: "resolve", box: box(all("nav button")[1], 20, 20) };
    if (n === 3) {
      if (L.rp > 0 && !view.sawResearch) return { id: "rp", box: box(one('[aria-expanded="false"] ~ div button:last-child') ?? all("header button").find((b) => b.textContent === "Research"), 24, 24), say: "You can spend your RP here.", w: 300 };
      if (!L.mySeat) return { id: "any", box: [720, box(one(".jobrow .job h2"))?.[1] ?? 600, 1360, 66], say: "You can select any available job.", w: 330 };
      return nav() || null;
    }
    if (!L.mySeat) return null;
    const seat = L.seat(L.mySeat);
    if (seat.sealed) return nav() || null;
    if (S.open !== L.mySeat) return null;
    const sec = one("main > section");
    const slots = sec?.querySelector('[role="group"][aria-label*=" of "]');
    const max = L.slotsFor(L.mySeat);
    const used = seat.picks.reduce((t, p) => t + p.cost, 0);
    if (used >= max) return { id: "done", box: box(sec?.querySelector("button.done"), 24, 20) };
    if (S.drag) return null;
    const s = box(slots, 20, 16);
    if (!s) return null;
    if (n === 1) {
      const a = box(sec.querySelector("button[draggable]"), 24, 16);
      if (!a) return null;
      const right = 1440 - (s[0] + s[2] / 2);
      const w = Math.max(280, Math.min(380, right - 30));
      const free = right > 320;
      return { id: "drag", box: a, arrow: [a[0] - 20, a[1] + a[3] / 2 + 2, s[0] - (max > 1 ? s[2] / 4 : 40), s[1] - 14], say: "Drag the action to the slot to add it to your used actions for this turn.", w: free ? w : 320, at: free ? [s[0] + s[2] / 2 + 14, s[1] - 120] : [s[0] - s[2] / 2 - 334, s[1] - 120] };
    }
    const spend = all('header [data-tip="KW"] > div').at(-1);
    if (used && /^\u2212/.test(spend?.textContent.trim() ?? "")) return { id: "cost", box: box(spend, 40, 34), say: "This is how much it costs.", w: 300 };
    const opts = all('main > section button[aria-label^="Add,"]');
    if (!used && jobKey(getDomains().find((d) => d.id === L.mySeat)) === "magister" && opts.length > 2) {
      const a = box(opts[0], 0, 0);
      const b = box(opts.at(-1), 0, 0);
      return { id: "rp3", box: [(a[0] - a[2] / 2 + b[0] + b[2] / 2) / 2, a[1], b[0] + b[2] / 2 - a[0] + a[2] / 2 + 24, a[3] + 20], side: "u", say: "You may spend up to 3 actions to gain that much RP.", w: 330 };
    }
    return { id: "three", box: s, side: "u", ...(used ? {} : { say: "You start each turn with three actions.", w: 270 }) };
  }

  /* ---- Resolve ---- */
  if (view.tab === "resolve") {
    if (!going) return null;
    const list = L.resolve.entries;
    const e = list[S.at ?? L.resolve.step ?? 0];
    const sec = one("main section");
    if (!e || !sec) return null;
    const mine = e.heldBy === L.me;
    const go = (words = {}) => ({ id: `go${e.id}`, box: box(sec.querySelector("[data-do]"), 24, 20), side: "r", ...words });
    const at = list.indexOf(e);
    if (e.resolved) {
      if (n === 1 && at === 0 && L.present.length) return { id: "rep", box: box(one('button[aria-label="Faction reputation"]'), 26, 24), say: "This is your reputation with each faction.", w: 320 };
      return list.every((x) => x.resolved) && getActiveEventId() ? { id: "event", box: box(all("nav button")[2], 20, 20) } : null;
    }
    const group = (label) => sec.querySelector(`[role="group"][aria-label="${label}"]`);
    if (e.interactionType === "wartime-efforts" && !S.sel.length) {
      if (n === 2 && mine && group("War")) return { id: `war${e.id}`, box: box(group("War")), side: "r", say: "The factions begrudgingly accept this if you're at war.", w: 300 };
      return { id: `sad${e.id}`, box: box(group("Factions")), side: "r", say: "This action reduces your faction happiness.", w: 300 };
    }
    if (!mine) return n === 1 && at < 2 ? { id: "order", box: box(one('[role="group"][aria-label="Actions this turn"]'), 30, 24), side: "u", say: "This is the turn order.", w: 260 } : null;
    const strong = (say, key, test, after) => {
      const name = nameOf(key, test);
      return name ? { say, strong: name, exT: rule(name), after, w: 320 } : {};
    };
    if (e.interactionType === "set-taxes" && n === 1 && !Object.keys(S.taxPick).length) return { id: "tax", box: box(sec.querySelector('[role="group"]')), side: "r", say: "Set the taxes for each faction. Each gives you different KW and affects that faction's happiness.", w: 330 };
    if (e.interactionType === "levy-taxes" && n === 2 && !S.sel.length && group("Factions")) return { id: "levy", box: box(group("Factions")), side: "r", ...strong("Tax day! You collect taxes as per your previous ", "treasurer", /set taxes/i, " action.") };
    if (/^research$/i.test(e.action) && n === 1) return go({ say: "This gives you RP to spend on research.", w: 300 });
    if (n === 2 && S.spend === null && group("KW") && view.wonFight) return { id: "bounty", box: box(group("KW")), side: "r", ...strong("You used ", "general", /^advance$/i, " and won the fight, so you get +1 KW!") };
    return go();
  }

  /* ---- Event ---- */
  if (view.tab === "event" && L.event) {
    if (L.keyId === L.me) {
      const open = all("main section button[aria-pressed=false]").filter((b) => /^(Success|Failure)/i.test(b.textContent.trim()));
      if (open.length) {
        const a = box(open[0], 0, 0);
        const b = box(open.at(-1), 0, 0);
        return { id: "roll", box: [a[0], (a[1] + b[1]) / 2, a[2] + 24, b[1] - a[1] + b[3] + 22], side: "r", say: "Select whether it succeeded or failed.", w: 290 };
      }
      const rows = all("main section .words ~ div");
      const a = rows.length && one("main section button[aria-pressed=false]") && box(rows[0], 0, 0);
      const b = a && box(rows.at(-1), 0, 0);
      return a && S.evPick === null ? { id: "pick", box: [a[0], (a[1] - a[3] / 2 + b[1] + b[3] / 2) / 2, a[2] + 26, b[1] + b[3] / 2 - a[1] + a[3] / 2 + 24], side: "r", say: "Pick an option!", w: 240 } : null;
    }
    const w = one('input[aria-label="Whisper"]');
    return w && !S.whisper && !view.whispers.get(L.me)?.text ? { id: "whisper", box: box(w, 34, 28), side: "d", say: "You can whisper to the person making the decision!", w: 320 } : null;
  }
  return null;
}

/* ---------------- handing the jobs out ---------------- */

const SHARE = ["architect", "warden", "quartermaster", "magister", "treasurer", "general"];
function seatsFor() {
  const jobs = getDomains().filter((d) => !d.researchLocked);
  const order = [...jobs].sort((a, b) => (SHARE.indexOf(jobKey(a)) + 9) % 15 - ((SHARE.indexOf(jobKey(b)) + 9) % 15));
  const people = game.users.filter((u) => !u.isGM && (u.active || u.character)).map((u) => u.id);
  const who = {};
  order.forEach((d, i) => people[i] && (who[d.id] = people[i]));
  return { who, held: "", sel: "", moved: false };
}
function startVals(view) {
  const S = view.state;
  S.hands ??= seatsFor();
  const H = S.hands;
  const put = (o) => view.setState({ hands: { ...H, ...o } });
  const jobs = getDomains().filter((d) => !d.researchLocked);
  const arch = jobs.find((d) => jobKey(d) === "architect")?.id;
  const swap = (a, b) => {
    const who = { ...H.who, [a]: H.who[b] ?? "", [b]: H.who[a] ?? "" };
    // the first thing that happens is the Architect's first district
    if (arch && !who[arch] && Object.values(who).some(Boolean)) return put({ held: "", sel: "" });
    put({ who, held: "", sel: "", moved: true });
  };
  return {
    jobs: jobs.slice(0, 6).map((d) => {
      const a = firstAction(d);
      const p = H.who[d.id] ? personOf(H.who[d.id]) : null;
      return {
        key: d.id, r: shortRole(d.name), a: a?.title ?? "", one: (a?.costs[0] ?? 1) === 1, two: a?.costs[0] === 2, who: p?.name ?? "", has: !!p, empty: !p, art: bg(d.portrait), face: bg(p?.art), op: 1, on: String(H.sel === d.id),
        ring: H.sel === d.id || H.held === d.id ? "0 0 0 5px #E8B651" : "none",
        pick: () => (!H.sel ? p && put({ sel: d.id }) : H.sel === d.id ? put({ sel: "" }) : swap(H.sel, d.id)),
        grab: (e) => { e.dataTransfer.setData("text/plain", d.id); view.held = d.id; setTimeout(() => put({ held: d.id, sel: "" }), 0); },
        letgo: () => { view.held = null; if (view.state.hands?.held) view.setState({ hands: { ...view.state.hands, held: "" } }); },
        over: (e) => view.held && e.preventDefault(),
        drop: (e) => { e.preventDefault(); const from = view.held; view.held = null; if (from && from !== d.id) swap(from, d.id); }
      };
    }),
    shuffle: () => {
      const people = Object.values(H.who).filter(Boolean).sort(() => Math.random() - 0.5);
      const ids = jobs.map((d) => d.id).sort(() => Math.random() - 0.5).sort((a, b) => (b === arch) - (a === arch));
      put({ who: Object.fromEntries(people.map((u, i) => [ids[i], u])), sel: "", moved: true });
    },
    begin: () => beginHere(view)
  };
}
let choosing = false;
/** The kingdom needs somewhere to stand first. */
async function beginHere(view) {
  const jobs = Object.fromEntries(Object.entries(view.state.hands.who).filter(([, u]) => u));
  const scene = kingdomScene();
  if (!scene) return void ui.notifications.warn("Open a scene with a grid first.");
  const run = async () => {
    if (!(await beginTutorial(jobs))) return;
    view.setState({ starting: false, hands: null });
    view.hooks.pull("decide");
    view.goTab("decide");
  };
  const here = getClaimedHexes().filter((h) => onThisScene(h, scene));
  if (here.length >= 2) return run();
  if (here.length) {
    await settle(here[0].key, scene);
    return run();
  }
  const api = game.modules.get(MODULE_ID).api;
  const stop = () => {
    choosing = false;
    Hooks.off("rkNews", hook);
    Hooks.off("rkMapShut", shut);
  };
  // going back without picking one leaves the jobs as they were
  const shut = Hooks.on("rkMapShut", () => stop());
  const hook = Hooks.on("rkNews", async (news) => {
    if (news.type !== "claim" || !news.key) return;
    stop();
    await settle(news.key, scene);
    setTimeout(() => api.leaveMap(), 500);
    run();
  });
  choosing = true;
  api.startMapJob("claim", null, { free: true });
}

/* ---------------- joining it to the two screens ---------------- */

export const kingdomTutorial = {
  /** Looks again a few times a second, because banners move. */
  watch(view) {
    if (view.watching) return;
    view.watching = setInterval(() => {
      if (!view.root?.isConnected) {
        clearInterval(view.watching);
        view.watching = null;
        return;
      }
      if ((!lesson() && !view.state.starting) || !view.L) {
        if (view.hint) {
          view.hint = null;
          view.redraw();
        }
        return;
      }
      if (view.state.pane === "r") view.sawResearch = true;
      let h = null;
      try {
        h = hint(view, view.L);
      } catch (err) {
        console.warn("PF2e Revamped Kingdoms | Couldn't place the tutorial's note", err);
      }
      if (!h?.box) h = null;
      const was = view.hint;
      const same = was?.id === h?.id && (!h || (h.say === was.say && h.box.every((v, i) => Math.abs(v - was.box[i]) < 4)));
      // wait until whatever it's pointing at has stopped moving
      const still = view.seen && h && view.seen.id === h.id && h.box.every((v, i) => Math.abs(v - view.seen.box[i]) < 1.5);
      view.seen = h;
      if (same || (h && !still)) return;
      view.hint = h;
      view.redraw();
    }, 160);
  },
  vals(view, L, v) {
    const n = lesson();
    L.event = v.is?.event;
    if (n || view.state.starting) this.watch(view);
    if (n !== 3) view.sawResearch = false;
    view.wonFight = n === 2;
    const joined = L.present.length > 0;
    return {
      facVis: n === 1 && !joined ? "hidden" : "visible",
      distVis: n === 1 ? "hidden" : "visible",
      resShow: !n || n === 3,
      ...(v.is?.start ? startVals(view) : {}),
      ...drawHint(view.hint)
    };
  },
  /** What the end-of-turn report's buttons say. */
  foot(view, report) {
    const t = tutorialState();
    const next = `Begin Turn ${report.nextTurn ?? report.turn + 1}`;
    if (!t.on || !game.user.isGM) return { leave: "", go: next };
    const over = (keep) => async (e) => {
      e.stopPropagation();
      view.setState({ pane: "", written: false });
      await endTutorial(keep);
      view.goTab("decide");
    };
    if (report.turn >= 3) return { leave: t.prior ? `Back to ${t.back?.kingdom?.name || getKingdomName()}` : "Start a New Kingdom", leaveGo: over(false), go: t.prior ? "" : "Keep This Kingdom", goGo: over(true) };
    return { leave: "Leave the Tutorial", leaveGo: over(!t.prior), go: next };
  }
};

/** The district that brings the first faction in. */
export const firstDistrict = () => getBuildings().filter((b) => b.invitesFactionId && !b.requiresFactionId && !b.researchLocked && getFactions().some((f) => f.id === b.invitesFactionId && !f.present)).sort((a, b) => (a.cost ?? 0) - (b.cost ?? 0))[0] ?? null;

/** Hints over Foundry's own map. */
export function mapTutorial(view, M, { spot, fits, hexPx }) {
  const n = lesson();
  const mid = (view.zoom ? innerWidth / view.zoom : 1440) / 2;
  const nearest = (keys) => {
    const on = keys.map((k) => ({ k, ...spot(k) })).filter((p) => p.x > 420 && p.x < mid * 2 - 360 && p.y > 130 && p.y < innerHeight / (view.zoom || 1) - 130);
    return (on.length ? on : []).sort((a, b) => Math.hypot(a.x - mid, a.y - 530) - Math.hypot(b.x - mid, b.y - 530))[0];
  };
  const ring = (p, words) => p && { id: `hex${p.k}`, box: [p.x, p.y, hexPx * 1.18, hexPx * 1.3], side: "r", w: 320, ...words };
  const wide = mid * 2;
  const stop = (h) => drawHint(h, wide, innerHeight / (view.zoom || 1));
  const S = view.state;
  // the GM picking where it all begins
  if (choosing && view.job === "claim" && !view.entryId) return { ...drawHint(null), saying: true, say: "Select your beginning hex.", swide: 420, sx0: mid, sy0: 120, sturn: "translate(-50%,0)", spe: "none" };
  if (!n || game.user.isGM) return { rings: [], saying: false };
  const back = view.root?.querySelector("button");
  if (view.entry?.resolved) {
    const r = back?.getBoundingClientRect();
    const z = view.zoom || 1;
    const fight = n === 1 && S.found && getHiddenKinds().find((k) => k.id === S.found.kind)?.does === "fight";
    return r?.width && !view.fight ? stop({ id: "back", box: [(r.left + r.width / 2) / z, (r.top + r.height / 2) / z, r.width / z + 24, r.height / z + 24], ...(fight ? { say: "You'll fight this at the end of the Resolve stage.", w: 372 } : {}) }) : stop(null);
  }
  if (fits.includes(S.over) || S.sent || S.found || S.ask || S.into) return stop(null);
  const job = view.job;
  if (job === "explore" && n === 1) return stop(ring(nearest(fits), { say: "Select any hex with a dashed edge to explore it." }));
  if (job === "claim" && n === 2) {
    const name = nameOf("warden", /^explore$/i) || "Explore";
    return stop(ring(nearest(fits.filter((k) => M.scouted.has(k))), { say: "You used ", strong: name, exT: rule(name), after: " so you can claim this hex for free!", w: 300 }));
  }
  if (job === "build" && n === 1) {
    const first = firstDistrict();
    const lot = S.lot || !first ? null : [...(view.root?.querySelectorAll('[aria-label="District list"] button') ?? [])].find((b) => b.getAttribute("aria-label").startsWith(first.name));
    const r = lot?.getBoundingClientRect();
    const z = view.zoom || 1;
    if (r?.width) return stop({ id: "lot", box: [(r.left + r.width / 2) / z, (r.top + r.height / 2) / z, r.width / z + 18, r.height / z + 18], side: "r", say: "Select a district to build.", w: 300 });
    return stop(ring(nearest(fits), { say: "Select any hex with a dashed edge to build on it." }));
  }
  if (job === "expedite" && n === 2) {
    const p = nearest(fits);
    const left = p && M.at.get(p.k)?.turnsRemaining;
    return stop(ring(p, { say: `This district has ${left} ${left === 1 ? "turn" : "turns"} remaining, this finishes it early!`, w: 340 }));
  }
  return stop(null);
}

/** GM Tools, Start the tutorial. */
export function startTutorial(open) {
  if (!game.user.isGM) return;
  open().view.setState({ starting: true, hands: null });
}
