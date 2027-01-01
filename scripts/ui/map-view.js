/* ------------------------------------------------------------------ */
/* Choosing a hex. The Kingdom window steps aside and Foundry's own map  */
/* is used, so everyone sees exactly what they can normally see; the     */
/* banners, prices and the line being drawn are laid over the top.       */
/* ------------------------------------------------------------------ */
import { getFactions, getHiddenHexes, getHiddenKinds, getKingdomState, getResolveState, setHiddenHexes, setHiddenKinds } from "../data.js";
import { computeDistrictIncome } from "../income.js";
import { tierOf, tradeIncome } from "../factions.js";
import { halfPrice, halfPriceEligible, halfPriceOffer } from "../merchant-credit.js";
import { MARKS } from "../hidden-things.js";
import { request } from "../ops.js";
import { shortRole } from "../decide.js";
import { buildCost, buildable, landIncome, priceOf, readMap, whyNot } from "../map-ops.js";
import { availableTransformationsFor, pauseTooltips } from "../hexes.js";
import { LAND, groundOf, hexAt, hexCentre, hexKey, hexPath, hexWide, hexesRound, kingdomScene, offsetOf, onThisScene, outline, roadPath } from "../land.js";
import { kingdomWindow, minimizeAllModuleWindows, openOrFocusKingdomApp, restoreAllModuleWindows } from "../kingdom.js";
import { View } from "./view.js";
import { bg, costBox, costPath, crestOf, gemFor, personOf, plural, sign, tint } from "./shared.js";
import { meetsFaction, ownerOf } from "./panes-part.js";
import { joinedOpen } from "./joined-view.js";
import { RINGS, TIP } from "./templates/frame.js";
import { lesson } from "../tutorial.js";
import { firstDistrict, mapTutorial } from "./tutorial-part.js";
import { HUD, WORLD } from "./templates/map.js";

const TITLE = { claim: "Claim a Hex", explore: "Explore", build: "Build a District", road: "Build a Road", destroy: "Destroy a District", expedite: "Expedite Labour", upgrade: "Upgrade a District", move: "Move a District", transform: "Transform a District", store: "Level Up a Store", unclaim: "Unclaim a Hex", bank: "Bank" };
const LINED = new Set(["hunt", "bog"]);
const look = (on) => ({ on: String(on), bg: on ? "#F1E6C8" : "#C9A57E", sh: on ? "inset 0 0 0 3px #1A1C1E" : "none" });
const turns = (n) => `${n} ${n === 1 ? "turn" : "turns"}`;

const drawing = (t, ink = "#1A1C1E") => ({ d: MARKS[t.mark] ?? MARKS[t.id] ?? MARKS.stones, fill: LINED.has(t.mark ?? t.id) ? "none" : "#E4D5AE", ink });
/** "+1 KW each turn", "Combat", or a faction's crest and a number. */
function worth(t) {
  if (t.does === "fight") return { num: "Combat", col: "#8A1C1C", f: null };
  const n = Number(t.amount) || 0;
  if (t.does?.startsWith("faction:")) return { num: sign(n), col: tint(n), f: crestOf(getFactions().find((f) => f.id === t.does.slice(8)) ?? { name: "?" }) };
  return { num: `${sign(n)} ${t.does === "rp" ? "RP" : "KW"}${t.eachTurn ? " each turn" : ""}`, col: tint(n), f: null };
}

class MapView extends View {
  static markup = `<div data-screen style="position:absolute;inset:0;font-weight:500;color:#1A1C1E">${WORLD}${HUD}${RINGS}${TIP}</div>`;
  state = { over: "", lot: null, first: "", ask: "", into: null, bank: "", found: null, fresh: "", freshWay: null, sent: false, kind: null, share: 4, edit: null, paint: false };

  constructor(job, entry, { free = false } = {}) {
    super();
    Object.assign(this, { job, entryId: entry?.id ?? null, free, kwWas: getKingdomState().kw, scene: kingdomScene() });
  }
  get entry() {
    return this.entryId ? getResolveState().entries.find((e) => e.id === this.entryId) ?? null : null;
  }
  get opts() {
    const e = this.entry;
    return { laid: e?.laid ?? [], first: this.state.first, building: this.building, free: this.free, discount: e?.discount, into: null };
  }

  /* ---------------- the mouse ---------------- */

  /** The open scene's hex under a point on the screen. */
  under(e) {
    const view = canvas.app.view;
    const r = view.getBoundingClientRect();
    const t = canvas.stage.worldTransform;
    try {
      return hexKey(hexAt({ x: (e.clientX - r.left - t.tx) / t.a, y: (e.clientY - r.top - t.ty) / t.d }, this.scene));
    } catch {
      return "";
    }
  }
  listen() {
    const onCanvas = (e) => e.target === canvas.app.view;
    const busy = () => this.state.sent || this.fight || this.state.ask || this.state.into || joinedOpen();
    this.on = {
      pointermove: (e) => {
        if (!onCanvas(e)) return void (this.state.over && this.setState({ over: "" }));
        const k = this.under(e);
        if (k !== this.state.over) this.setState({ over: k });
        if (this.state.paint) this.lay(k);
      },
      // Only the left button is ours: the right button still drags the map
      // and the wheel still zooms it.
      pointerdown: (e) => {
        if (!onCanvas(e) || e.button !== 0) return;
        e.stopPropagation();
        if (busy()) return;
        const k = this.under(e);
        if (this.job === "road") {
          if (this.opts.laid.includes(k)) return void request("map.road", { key: k, entryId: this.entryId });
          this.setState({ paint: true });
          return this.lay(k);
        }
        this.down = k;
      },
      pointerup: (e) => {
        if (e.button !== 0) return;
        if (this.state.paint) return this.setState({ paint: false });
        if (!onCanvas(e) || !this.down) return;
        e.stopPropagation();
        const k = this.under(e);
        if (k === this.down && !busy()) this.pick(k);
        this.down = null;
      },
      keydown: (e) => {
        if (e.key !== "Escape" || e.target.closest?.("input, textarea")) return;
        e.preventDefault();
        e.stopPropagation();
        if (this.state.ask || this.state.into || this.state.bank || this.state.found) this.setState({ ask: "", into: null, bank: "", found: null });
        else if (this.state.first) this.setState({ first: "" });
        else if (!this.fight) leaveMap();
      }
    };
    for (const [n, f] of Object.entries(this.on)) addEventListener(n, f, true);
    this.news = Hooks.on("rkNews", (n) => this.hear(n));
    this.pan = Hooks.on("canvasPan", () => this.redraw());
    this.gone = Hooks.on("canvasTearDown", () => leaveMap());
    this.resize = () => this.fit();
    addEventListener("resize", this.resize);
  }
  stopListening() {
    for (const [n, f] of Object.entries(this.on)) removeEventListener(n, f, true);
    Hooks.off("rkNews", this.news);
    Hooks.off("canvasPan", this.pan);
    Hooks.off("canvasTearDown", this.gone);
    removeEventListener("resize", this.resize);
  }
  fit() {
    const z = (this.zoom = Math.max(0.55, Math.min(1.15, innerHeight / 1060)));
    Object.assign(this.root.style, { width: `${innerWidth / z}px`, height: `${innerHeight / z}px`, transform: `scale(${z})` });
    this.redraw();
  }

  /* ---------------- choosing ---------------- */

  async pick(k) {
    const M = readMap(this.scene);
    const o = this.opts;
    const why = whyNot(this.job, k, M, o);
    if (this.job === "hidden") return this.hide(k);
    if (why) return this.setState({ found: null });
    const cost = priceOf(this.job, k, M, o);
    if ((cost ?? 0) > M.kw) return;
    const args = { key: k, entryId: this.entryId, free: this.free };
    if (this.job === "destroy") return this.setState({ ask: k });
    if (this.job === "bank") return this.setState({ bank: k });
    if (this.job === "move" && !o.first) return this.setState({ first: k });
    if (this.job === "move") args.first = o.first;
    if (this.job === "build") {
      args.buildingId = o.building?.id;
      if (!args.buildingId || (!this.free && !meetsFaction(o.building, M.factions))) return;
      const offer = !this.free && halfPriceOffer();
      if (offer && halfPriceEligible(o.building) && halfPrice(cost) < cost) {
        const go = (deal) => () => {
          this.setState({ into: null });
          this.ask("build", { ...args, deal });
        };
        const pic = bg(o.building.tileImage);
        return this.setState({ into: [{ key: 1, n: `Pay ${halfPrice(cost)} KW`, pic, cost: "", col: "#2f5222", pick: go(true) }, { key: 2, n: `Pay ${cost} KW`, pic, cost: "", col: "#1A1C1E", pick: go(false) }], intoTitle: o.building.name, intoLine: `${offer.name ?? "The Merchants"} offer you half price.\nOnce per turn.` });
      }
    }
    if (this.job === "transform") {
      const list = availableTransformationsFor(M.at.get(k).buildingId);
      const go = (t) => () => {
        this.setState({ into: null });
        this.ask("transform", { ...args, into: t.id });
      };
      if (list.length > 1) return this.setState({ intoLine: "", intoTitle: M.defs.get(M.at.get(k).buildingId)?.name, into: list.map((t) => ({ key: t.id, n: t.name, pic: bg(t.icon || M.defs.get(t.toBuildingId)?.tileImage), cost: `${t.kwCost ?? 0} KW`, no: (t.kwCost ?? 0) > M.kw, col: (t.kwCost ?? 0) > M.kw ? "#8A1C1C" : "#1A1C1E", pick: go(t) })) });
      args.into = list[0].id;
    }
    this.ask(this.job, args);
  }
  /** Sends the choice off and waits for it to come back. */
  async ask(job, args) {
    this.setState({ sent: true, found: null });
    clearTimeout(this.giveUp);
    this.giveUp = setTimeout(() => this.setState({ sent: false }), 4000);
    if (!(await request(`map.${job}`, args))) this.setState({ sent: false });
  }
  lay(k) {
    const M = readMap(this.scene);
    const laid = this.opts.laid;
    if (!k || laid.includes(k) || this.laying === k || whyNot("road", k, M, { laid }) || (!this.free && M.kw < 1)) return;
    this.laying = k;
    request("map.road", { key: k, entryId: this.entryId, free: this.free }).then(() => (this.laying = this.laying === k ? null : this.laying));
  }

  /** Something happened on the map, here or on anyone else's screen. */
  hear(n) {
    if (!n.key) return this.redraw();
    clearTimeout(this.giveUp);
    const own = ["claim", "won"].includes(n.type) ? n.key : "";
    const M = readMap(this.scene);
    const near = own && hexesRound(own, this.scene).find((x) => M.own.has(x));
    const mine = n.by === game.user.id;
    this.setState({ sent: false, fresh: n.key, freshType: n.type, over: mine ? "" : this.state.over, first: "", ask: "", freshFrom: near ?? null, found: n.kind !== undefined && (n.kind || n.type === "explore") ? { key: n.key, kind: n.kind, type: n.type } : n.type === "won" || n.type === "lost" ? null : this.state.found });
  }

  /* ---------------- the GM's hidden things ---------------- */

  async hide(k) {
    const all = getHiddenHexes();
    const at = all.findIndex((h) => h.key === k && onThisScene(h, this.scene));
    const kind = this.state.kind;
    if (at >= 0 && all[at].kind === kind) all.splice(at, 1);
    else {
      const rec = { key: k, kind, byHand: true, known: false, sceneId: this.scene?.id ?? null };
      if (at >= 0) all[at] = rec;
      else all.push(rec);
    }
    await setHiddenHexes(all);
    this.redraw();
  }
  /** Fills the rest of the map by chance: what suits the ground, what
   *  belongs far from home, and never two of a kind side by side. */
  async sow() {
    const M = readMap(this.scene);
    const all = getHiddenHexes().filter((h) => !onThisScene(h, this.scene) || h.byHand || h.known);
    const kinds = getHiddenKinds();
    const at = new Map(all.filter((h) => onThisScene(h, this.scene)).map((h) => [h.key, h.kind]));
    const home = new Set(M.own);
    let ring = new Set(home);
    for (let i = 0; i < 2; i++) ring = new Set([...ring, ...[...ring].flatMap((k) => hexesRound(k, this.scene))]);
    for (const k of this.everyHex()) {
      if (at.has(k) || home.has(k) || Math.random() > 1 / this.state.share) continue;
      const ground = groundOf(k);
      const near = hexesRound(k, this.scene);
      const fits = kinds.filter((t) => (!ground || [...ground].some((g) => (t.land ?? "").includes(g))) && (!t.far || !ring.has(k)) && !near.some((n) => at.get(n) === t.id));
      const bag = fits.flatMap((t) => Array(1 + 2 * [...ground].filter((g) => g !== "P" && (t.land ?? "").includes(g)).length).fill(t.id));
      if (!bag.length) continue;
      const kind = bag[Math.floor(Math.random() * bag.length)];
      at.set(k, kind);
      all.push({ key: k, kind, byHand: false, known: false, sceneId: this.scene?.id ?? null });
    }
    await setHiddenHexes(all);
    this.redraw();
  }
  everyHex() {
    const r = this.scene.dimensions?.sceneRect ?? canvas.dimensions?.sceneRect ?? { x: 0, y: 0, width: this.scene.width, height: this.scene.height };
    const step = hexWide(this.scene) * 0.4;
    const out = new Set();
    for (let y = r.y + step; y < r.y + r.height; y += step) {
      for (let x = r.x + step; x < r.x + r.width; x += step) {
        const k = hexKey(hexAt({ x, y }, this.scene));
        if (out.has(k)) continue;
        const c = hexCentre(offsetOf(k), this.scene);
        if (c.x >= r.x && c.y >= r.y && c.x <= r.x + r.width && c.y <= r.y + r.height) out.add(k);
      }
    }
    return out;
  }
  async put(id, change) {
    const all = getHiddenKinds();
    const t = all.find((x) => x.id === id);
    if (!t) return;
    Object.assign(t, change);
    await setHiddenKinds(all);
    this.redraw();
  }

  /* ---------------- everything the markup asks for ---------------- */

  vals() {
    const S = this.state;
    const job = this.job;
    const scene = this.scene;
    const entry = this.entry;
    const M = readMap(scene);
    const z = this.zoom ?? 1;
    const view = canvas.app.view.getBoundingClientRect();
    const t = canvas.stage.worldTransform;
    const u = hexWide(scene) / 150;
    const at = (p) => ({ x: (p.x * t.a + t.tx + view.left) / z, y: (p.y * t.d + t.ty + view.top) / z });
    const spot = (k) => at(hexCentre(offsetOf(k), scene));
    const gm = job === "hidden";

    // what can be built, and which one is chosen
    const only = job === "build" && entry && !entry.resolved && lesson() === 1 ? firstDistrict() : null;
    const lots = job === "build" ? (only ? [only] : buildable(M)) : [];
    this.building = lots.find((b) => b.id === S.lot) ?? lots.find((b) => meetsFaction(b, M.factions) && buildCost(M, b) <= M.kw) ?? lots[0] ?? null;
    const o = this.opts;

    // a fight on a hex being claimed has to be settled before anything else
    const fight = [...M.hidden.values()].find((h) => h.fight && (this.entryId ? h.fight === this.entryId : h.fight === "gm" && game.user.isGM));
    this.fight = fight?.key ?? "";
    const done = !!entry?.resolved;
    const busy = !!(this.fight || S.ask || S.into || S.bank || S.sent || (done && job !== "road"));

    const near = new Set(M.own.size ? [...M.own].flatMap((k) => hexesRound(k, scene)) : []);
    const places = job === "claim" || job === "explore" ? [...near] : ["build", "road", "unclaim"].includes(job) ? [...M.own] : gm ? [] : [...M.at.keys()];
    const fits = busy ? [] : places.filter((k) => !whyNot(job, k, M, o) && !o.laid.includes(k));
    const over = busy || S.paint ? "" : S.over;
    const why = over && !gm ? whyNot(job, over, M, o) : "";
    const cost = over && !gm && !why ? priceOf(job, over, M, o) : null;
    const poor = cost !== null && cost > M.kw;
    const own = [...M.own];
    const newLand = ["claim", "won"].includes(S.freshType) && S.fresh && M.own.has(S.fresh) ? S.fresh : "";
    const kw = M.kw;
    const mark = kw - this.kwWas;

    const income = (Number(getKingdomState().kwDelta) || 0) + computeDistrictIncome().total + tradeIncome() + landIncome().reduce((n, r) => n + r.total, 0);

    const c = at({ x: 0, y: 0 });
    const world = `matrix(${t.a / z} 0 0 ${t.d / z} ${c.x} ${c.y})`;
    const r = scene.dimensions?.sceneRect ?? canvas.dimensions?.sceneRect;
    const land = r ? `M${r.x} ${r.y}H${r.x + r.width}V${r.y + r.height}H${r.x}Z${own.map((k) => hexPath(k, scene)).join("")}` : "M0 0";

    // pictures of what's been found (or, for the GM, what's hidden)
    const marks = [...M.hidden.values()]
      .filter((h) => gm || h.known)
      .map((h) => {
        const p = hexCentre(offsetOf(h.key), scene);
        const full = M.at.has(h.key) && !gm;
        const s = ((full ? 38 : 62) / 54) * u;
        const now = h.key === S.fresh && !gm;
        return { key: h.key, ...drawing(h.thing, gm && h.byHand ? "#8A1C1C" : "#1A1C1E"), at: `translate(${p.x + (full ? 50 * u : 0) - 24 * s} ${p.y - (full ? 44 * u : 0) - 24 * s}) scale(${s})`, op: 1, cls: now ? `pen${S.freshType === "claim" ? " late" : ""}` : "" };
      });
    const labels = gm
      ? []
      : [...M.at.values()].map((b) => {
          const def = M.defs.get(b.buildingId);
          const p = spot(b.key);
          const left = b.turnsRemaining > 0 ? b.turnsRemaining : b.pendingTransformationId ? b.transformTurnsRemaining : 0;
          const dim = !["claim", "explore", "build", "road", "unclaim"].includes(job) && !fits.includes(b.key) && b.key !== S.first && b.key !== S.fresh;
          const scale = Math.max(0.55, Math.min(1.2, (t.a * u) / z));
          return { key: b.key, x: p.x, y: p.y + 26 * u * (t.a / z), z: scale, op: dim ? 0.45 : 1, name: def?.name ?? "", poles: left > 0, num: left > 0 ? turns(left) : (b.level ?? 1) > 1 ? `Level ${b.level}` : def?.kwPerTurn ? `${sign(def.kwPerTurn)} KW` : "", col: left > 0 ? "#1A1C1E" : tint(def?.kwPerTurn ?? 0) };
        });

    const overPt = over ? spot(over) : { x: 0, y: 0 };
    const hexPx = (hexWide(scene) * t.a) / z;
    const way = M.roads;
    const next = job === "road" && over && !why && !poor && !way.includes(over) ? [...way, over] : null;
    const showPrice = over && cost !== null && !(M.at.has(over) && job !== "road") && !S.paint;

    const v = {
      world,
      land,
      tint: gm ? 0.12 : 0.34,
      w: { a: 2.5 * u, b: 9 * u, c: 4.6 * u, d: 5 * u, e: 7 * u, dash: `${9 * u} ${7 * u}`, r1: 19 * u, r2: 14 * u, r3: 7.6 * u, r4: 4.4 * u },
      newHex: newLand || this.fight ? hexPath(newLand || this.fight, scene) : "M0 0",
      newFill: this.fight ? "#7a1212" : "#F4EAC9",
      open: fits.filter((k) => k !== S.first).map((k) => hexPath(k, scene)).join("") || "M0 0",
      edge: outline(own, scene, newLand ? own.filter((k) => k !== newLand) : own) || "M0 0",
      edge2: newLand ? outline(own, scene, [newLand]) : "",
      chosen: S.first ? hexPath(S.first, scene) : "M0 0",
      over: over ? hexPath(over, scene) : "M0 0",
      overOp: over ? (why ? 0.45 : 1) : 0,
      overFill: over && !why ? "rgba(244,234,201,.3)" : "none",
      road: way.length ? roadPath(way, scene) : "M0 0",
      plan: next ? roadPath(next, scene, [over, ...hexesRound(over, scene).filter((k) => way.includes(k))]) : "M0 0",
      planOp: next ? 0.9 : 0,
      marks,
      labels,
      price: showPrice ? `${cost} KW` : "",
      pcol: poor ? "#8A1C1C" : "#1A1C1E",
      px: overPt.x,
      py: overPt.y + (job === "build" ? 0.38 : job === "road" ? -0.12 : M.hidden.get(over)?.known ? 0.34 : 0) * hexPx,
      ghost: over && job === "build" && !why && this.building?.tileImage ? bg(this.building.tileImage) : "",
      gy: overPt.y - 0.06 * hexPx,
      gs: hexPx * 0.7,
      fighting: !!this.fight,
      // the top of the screen
      kw: String(kw).replace("-", "\u2212"),
      kwLabel: `${kw} KW`,
      inc: sign(income) || "0",
      hasMark: !!mark,
      mark: sign(mark),
      markColor: tint(mark),
      purse: !gm,
      purseR: this.rightGap(),
      edgeL: this.leftGap(),
      hasBack: true,
      back: () => leaveMap(),
      backWord: this.entryId ? "Resolve" : gm ? "Kingdom Configuration" : "Kingdom",
      backBg: (done || o.laid.length) && !this.fight ? "#8A1C1C" : "#26251f",
      hasTask: !gm,
      task: job === "road" ? TITLE.road : entry?.action ?? TITLE[job],
      ...this.who(entry)
    };
    if (this.fight) Object.assign(v, { fx: spot(this.fight).x, fy: spot(this.fight).y });

    /* ---- what was found ---- */
    const found = this.fight ? { key: this.fight, kind: fight.thing.id } : S.found;
    v.hasFound = !!found;
    if (found) {
      const thing = M.hidden.get(found.key)?.thing ?? getHiddenKinds().find((k) => k.id === found.kind) ?? null;
      const p = spot(found.key);
      const right = p.x + hexPx * 0.75;
      const width = innerWidth / z;
      const ground = LAND[groundOf(found.key)[0]] ?? "";
      const w = thing ? worth(thing) : { num: ground, col: "#1A1C1E", f: null };
      v.found = { ...(thing ? drawing(thing) : { d: "", fill: "none", ink: "#1A1C1E" }), n: thing?.name ?? "Nothing here", say: thing?.text ?? "", ...w, tone: thing?.does === "fight" ? "#8A1C1C" : "#1A1C1E" };
      v.foundX = Math.max(20, right + 372 < width - 20 ? right : p.x - hexPx * 0.75 - 372);
      v.foundY = Math.max(150, Math.min(p.y - 170, innerHeight / z - 500));
      v.canShut = !this.fight;
      v.wait = S.found?.type === "claim" && !this.fight ? "wait" : "";
      v.shutFound = () => this.setState({ found: null });
      v.won = () => request("map.fight", { key: this.fight, won: true, entryId: this.entryId });
      v.lost = () => request("map.fight", { key: this.fight, won: false, entryId: this.entryId });
    }

    /* ---- pulling a district down ---- */
    v.asking = !!S.ask && M.at.has(S.ask);
    if (v.asking) {
      const def = M.defs.get(M.at.get(S.ask).buildingId);
      const f = M.factions.find((x) => x.id === ownerOf(def ?? {}, M.factions));
      const drop = f?.present && (f.happiness ?? 0) > 0;
      v.ask = { title: `Destroy ${def?.name ?? "District"}?`, pic: bg(def?.tileImage), gain: this.free ? "0 KW" : `+${Math.ceil((def?.cost ?? 0) / 2)} KW${drop ? `, \u22121 ${f.name.replace(/^The /, "")}` : ""}` };
      v.no = () => this.setState({ ask: "" });
      v.yes = () => this.ask("destroy", { key: S.ask, entryId: this.entryId, free: this.free });
    }
    v.into = S.into;
    v.intoTitle = S.intoTitle;
    v.intoLine = S.intoLine;
    if (S.bank && M.at.has(S.bank)) {
      const b = M.at.get(S.bank);
      const def = M.defs.get(b.buildingId);
      const cap = def?.storageCapacity ?? 10;
      const held = b.storedKw ?? 0;
      const pays = def?.storageBonusKw ?? 0;
      const move = (by) => () => request("map.bank", { key: S.bank, by });
      v.bank = { n: def?.name, pic: bg(def?.tileImage), held, cap, less: move(-1), more: move(1), coins: Array.from({ length: cap }, (_, i) => ({ key: i, bg: i < held ? "#c9a24e" : "transparent" })), bonus: held >= cap ? `+${pays} KW each turn` : `${cap - held} more for +${pays} KW each turn`, bonusCol: held >= cap ? "#2f5222" : "#1A1C1E" };
    }

    Object.assign(v, this.tipFor({ over, why, cost, poor, M, job, gm, spot, hexPx, z, found }));
    if (job === "build") Object.assign(v, this.panel(lots, M));
    v.canRoad = job === "build" && !busy && !this.free;
    v.roadL = v.edgeL + 416;
    v.toRoad = () => {
      this.job = "road";
      this.setState({ found: null });
    };
    v.paving = job === "road";
    v.roadPrice = "1 KW per hex.";
    v.gm = gm;
    if (gm) Object.assign(v, this.hiddenPanel());
    Object.assign(v, mapTutorial(this, M, { spot, fits, hexPx }));
    return v;
  }

  who(entry) {
    if (!entry) return { who: "", gem: gemFor(this.job === "claim" || this.job === "explore" ? "warden" : "architect"), cd: "" };
    const p = entry.heldBy ? personOf(entry.heldBy) : null;
    const role = shortRole(entry.domain);
    const cost = entry.cost || 1;
    return { who: p ? `${role} ${p.name}` : entry.domain, gem: gemFor(role), cd: costPath([cost]), cvb: costBox([cost]), cl: plural(cost) };
  }
  /** Keeps clear of Foundry's own sidebar and tool buttons. */
  rightGap() {
    const r = document.querySelector("#sidebar, #ui-right")?.getBoundingClientRect();
    return Math.round(((r?.width && r.left > innerWidth / 2 ? innerWidth - r.left : 0) + 20) / (this.zoom ?? 1));
  }
  leftGap() {
    const r = document.querySelector("#scene-controls, #controls")?.getBoundingClientRect();
    return Math.round(((r?.width && r.right < 260 ? r.right : 0) + 20) / (this.zoom ?? 1));
  }

  /** The little banner beside the hex under the mouse. */
  tipFor({ over, why, cost, poor, M, job, gm, spot, hexPx, z, found }) {
    if (!over || found?.key === over) return { hasMtip: false };
    const b = M.at.get(over);
    const def = b && M.defs.get(b.buildingId);
    const h = M.hidden.get(over);
    const known = h && (gm || h.known) ? h.thing : null;
    const bad = why || (poor ? "Not enough KW" : "");
    let tip = null;
    if (job === "road") tip = bad ? { n: def?.name ?? "", bad } : null;
    else if (gm) tip = known ? { n: known.name, ...worth(known), fx: known.text } : null;
    else if (def) {
      const left = b.turnsRemaining ?? 0;
      let fx = "";
      if (job === "transform" && !why) {
        const t = availableTransformationsFor(b.buildingId)[0];
        fx = `Becomes a ${M.defs.get(t.toBuildingId)?.name ?? t.name} in ${turns(t.turnTimeout ?? 0)}.`;
      }
      tip = { n: def.name, lv: (b.level ?? 1) > 1 ? `Level ${b.level}` : "", num: cost !== null ? `${cost} KW` : left ? `${turns(left)} left` : def.kwPerTurn ? `${sign(def.kwPerTurn)} KW each turn` : "", col: poor ? "#8A1C1C" : "#1A1C1E", fx, bad };
    } else if (known) tip = { n: known.name, ...worth(known), fx: known.text, bad };
    else if (job === "build" && !why) {
      const e = Number(this.building?.kwPerTurn) || 0;
      const no = this.building && !this.free && !meetsFaction(this.building, M.factions) ? this.building.prerequisitesText : "";
      tip = e || poor || no ? { n: this.building.name, num: e ? `${sign(e)} KW each turn` : "", col: tint(e), bad: no || bad } : null;
    } else if (["claim", "explore", "build"].includes(job)) {
      const ground = LAND[groundOf(over)[0]] ?? "";
      tip = ground || bad ? { n: ground || bad, bad: ground ? bad : "" } : null;
    } else if (bad && job !== "move") tip = null;
    if (!tip) return { hasMtip: false };
    const p = spot(over);
    const x = p.x + hexPx * 0.6;
    const wide = innerWidth / z;
    return { hasMtip: true, mtip: { when: "", ...tip, hasLv: !!tip.lv, hasTags: false, tags: [], hasNum: !!tip.num, hasBad: !!tip.bad, hasFx: !!tip.fx }, mtipX: Math.max(10, x + 310 < wide - this.rightGap() ? x : p.x - hexPx * 0.6 - 300), mtipY: Math.max(140, Math.min(p.y - 60, innerHeight / z - 260)) };
  }

  /** The shelf of districts that can go up now. */
  panel(lots, M) {
    const now = this.building;
    const name = (id) => M.factions.find((f) => f.id === id);
    const groups = [...M.factions.filter((f) => tierOf(f).id === "main").map((f) => f.id), ""];
    return {
      building: true,
      wards: groups
        .map((id) => ({
          key: id || "general",
          name: name(id)?.name ?? "General",
          has: !!crestOf(name(id)).src && !!id,
          src: crestOf(name(id)).src,
          lots: lots
            .filter((b) => (groups.includes(ownerOf(b, M.factions)) ? ownerOf(b, M.factions) : "") === id)
            .sort((a, b) => buildCost(M, a) - buildCost(M, b))
            .map((b) => {
              const c = buildCost(M, b);
              const on = b === now;
              const no = c > M.kw || !meetsFaction(b, M.factions);
              return { key: b.id, n: b.name, label: `${b.name}, ${c} KW`, cost: `${c} KW`, pc: c > M.kw ? "#8A1C1C" : "#1A1C1E", pic: bg(b.tileImage || b.icon), op: no && !on ? 0.62 : 1, ...look(on), pick: () => this.setState({ lot: b.id, fresh: "", freshType: "" }) };
            })
        }))
        .filter((w) => w.lots.length),
      lotOn: !!now,
      lot: now && { n: now.name, time: now.buildTime ? turns(now.buildTime) : "", hasReq: !!now.prerequisitesText, req: now.prerequisitesText, html: now.effect ?? "" }
    };
  }

  /** The GM's shelf of things to hide, and the one being changed. */
  hiddenPanel() {
    const S = this.state;
    const kinds = getHiddenKinds();
    const now = kinds.find((k) => k.id === S.kind) ?? kinds[0] ?? null;
    S.kind = now?.id ?? null;
    const all = getHiddenHexes().filter((h) => onThisScene(h, this.scene));
    const btn = (w, on, pick) => ({ key: w, w, on: String(on), bg: on ? "#F4EAC9" : "rgba(201,165,126,.6)", sh: on ? "inset 0 0 0 3px #1A1C1E" : "none", pick });
    const mains = getFactions().filter((f) => tierOf(f).id === "main");
    const put = (c) => this.put(now.id, c);
    const v = now && Number(now.amount);
    return {
      kinds: kinds.map((k) => ({ key: k.id, ...drawing(k), n: k.name || "Name", ...worth(k), num: k.does?.startsWith("faction:") ? `${sign(k.amount)} ${worth(k).f.name.replace(/^The /, "")}` : worth(k).num, count: all.filter((h) => h.kind === k.id).length, ...look(k === now), pick: () => this.setState({ kind: k.id }) })),
      newKind: async () => {
        const id = foundry.utils.randomID();
        await setHiddenKinds([...kinds, { id, name: "", does: "kw", amount: 1, eachTurn: false, land: "PFHMSWor", far: 0, text: "", mark: "stones" }]);
        this.setState({ kind: id });
      },
      share: `1 in ${S.share}`,
      fewer: () => this.setState({ share: Math.min(12, S.share + 1) }),
      more: () => this.setState({ share: Math.max(2, S.share - 1) }),
      fill: () => this.sow(),
      filled: all.some((h) => !h.byHand && !h.known),
      clear: async () => {
        await setHiddenHexes(getHiddenHexes().filter((h) => !onThisScene(h, this.scene) || h.byHand || h.known));
        this.redraw();
      },
      editing: !!now,
      ed: now && {
        ...drawing(now),
        n: now.name,
        say: now.text,
        setN: (e) => put({ name: e.target.value }),
        setSay: (e) => put({ text: e.target.value }),
        does: [["kw", "KW"], ["rp", "RP"], ...mains.map((f) => [`faction:${f.id}`, f.name.replace(/^The /, "")]), ["fight", "Combat"]].map(([id, w]) => btn(w, now.does === id, () => put({ does: id, amount: id === "fight" ? 0 : v || 1, eachTurn: id.startsWith("faction:") || id === "fight" ? false : now.eachTurn }))),
        hasV: now.does !== "fight",
        v: sign(v),
        col: tint(v),
        less: () => put({ amount: v - 1 || -1 }),
        more: () => put({ amount: v + 1 || 1 }),
        eachOn: String(!!now.eachTurn),
        eBg: now.eachTurn ? "#F4EAC9" : "rgba(201,165,126,.6)",
        eSh: now.eachTurn ? "inset 0 0 0 3px #1A1C1E" : "none",
        flip: () => put({ eachTurn: !now.eachTurn }),
        lands: [...Object.entries(LAND).map(([c, w]) => btn(w, (now.land ?? "").includes(c), () => put({ land: (now.land ?? "").includes(c) ? now.land.replace(c, "") : (now.land ?? "") + c }))), btn("Far off", !!now.far, () => put({ far: now.far ? 0 : 1 }))]
      }
    };
  }
}

/* ------------------------------------------------------------------ */
/* In and out                                                           */
/* ------------------------------------------------------------------ */
let live = null;
export const mapOpen = () => live;
export function refreshMap() {
  live?.redraw();
}

/** Puts the Kingdom window aside and asks for a hex. */
export async function startMapJob(job, entry = null, options = {}) {
  if (live) return live;
  if (!entry && !game.user.isGM) {
    ui.notifications.warn("Only the GM can change the kingdom map \u2014 ask them to do this one.");
    return null;
  }
  const scene = kingdomScene();
  if (!scene) {
    ui.notifications.error("Open a scene with a grid first.");
    return null;
  }
  if (scene !== canvas?.scene) {
    try {
      await scene.view();
    } catch (err) {
      console.warn("PF2e Revamped Kingdoms | Couldn't open the kingdom's scene", err);
    }
  }
  if (!canvas?.ready || canvas.scene !== scene) {
    ui.notifications.error("Open a scene with a grid first.");
    return null;
  }
  minimizeAllModuleWindows();
  pauseTooltips(true);
  const v = (live = new MapView(job, entry, options));
  const root = document.createElement("div");
  root.className = "rk-stage rk-map";
  document.body.append(root);
  document.body.classList.add("rk-choosing");
  v.mount(root);
  v.listen();
  v.fit();
  return v;
}

/** Back to the Kingdom window. A road is only finished now, because it can
 *  be changed until then. */
export async function leaveMap() {
  const v = live;
  if (!v) return;
  live = null;
  v.stopListening();
  v.root.remove();
  document.body.classList.remove("rk-choosing");
  pauseTooltips(false);
  const e = v.entry;
  if (v.job === "road" && e?.laid?.length && !e.resolved) await request("done", { entryId: e.id });
  restoreAllModuleWindows();
  Hooks.callAll("rkMapShut", v.job);
  if (v.entryId) openOrFocusKingdomApp();
  else kingdomWindow()?.view.redraw();
}
