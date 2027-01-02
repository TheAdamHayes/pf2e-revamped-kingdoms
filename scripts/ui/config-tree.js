/* The Research desk: one page of hide with every node on it. Drag to move,
   pull the ring's handle to link, and paint coloured regions behind them. */
import { getBuildings, getDomains, getResearchNodes, getResearchRegions, getTransformations, setResearchNodes, setResearchRegions } from "../data.js";
import { bg, gemFor, picturesOf, wash } from "./shared.js";
import { runesFor } from "./runes.js";
import { tog } from "./config-kit.js";

/** The old tree's colours are kept in the same list as its regions. */
export const CONFIG = "__global_config__";
const BW = 1384, BH = 860, L0 = 84, R0 = 356;
const box = (l) => ({ a: Math.min(...l.map((n) => n.x)) - 70, b: Math.max(...l.map((n) => n.x)) + 74, c: Math.min(...l.map((n) => n.y)) - 112, d: Math.max(...l.map((n) => n.y)) + 128 });
const fitted = (l) => { if (!l.length) return { zoom: 1, px: BW / 2, py: BH / 2 }; const q = box(l), zoom = Math.max(.35, Math.min(1.12, (BW - L0 - R0) / (q.b - q.a), (BH - 20) / (q.d - q.c))); return { zoom, px: (BW + L0 - R0 - (q.a + q.b) * zoom) / 2, py: (BH - (q.c + q.d) * zoom) / 2 }; };
const near = (p, a, b) => { const dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy); };
const inside = (p, l) => { let on = false; for (let i = 0, j = l.length - 1; i < l.length; j = i++) if ((l[i].y > p.y) !== (l[j].y > p.y) && p.x < (l[j].x - l[i].x) * (p.y - l[i].y) / (l[j].y - l[i].y) + l[i].x) on = !on; return on; };
const INKS = ['#4f8a46', '#c79232', '#4a86a8', '#b23a30', '#8a5aa0', '#cdbb92'];
const snap = (list, rg) => Object.assign(list.slice(), { rg });
const TIER = { small: 1, medium: 1.14, large: 1.26, huge: 1.4, gargantuan: 1.55 };
const tierFor = (z) => Object.keys(TIER).find((k) => TIER[k] === z) ?? "medium";
const grantKey = (n) => (n.grantsBuildingId ? `d:${n.grantsBuildingId}` : n.grantsDomainId ? `j:${n.grantsDomainId}` : n.grantsTransformationId ? `t:${n.grantsTransformationId}` : "");
const runes = new Map();
function rune(n) {
  if (!runes.has(n.k)) {
    const r = runesFor(n.k);
    runes.set(n.k, { sig: r.sig, rd: r.rd, rb: `-3 -2 ${r.rw + 6} 18` });
  }
  return runes.get(n.k);
}

/** What the New tool can start: a plain page, or one waiting for something
 *  that hasn't been made yet. */
const MAKES = [
  { k: "d", w: "District", section: "districts", d: 'M10.3 3.36l-6.67 5.56h13.34l-6.67 -5.56zm27 3l-6.67 5.56h13.34l-6.67 -5.56zM21.44 7.91l-10.21 8.51h20.42l-10.21 -8.51zm-16.3 2.7v5.81h3.45l6.86 -5.72v-.09h-10.31zm2.16 1.31h1.5v1.69h-1.5v-1.69zm24.84 1.69v1.03l2.16 1.8v-1.51h1.5v1.69h-1.29l.01 .01 1.79 1.49h-4.17v1.31h7.31v-3.66h1.69v3.66h1.31v-5.81h-10.31zm-18.22 4.5v1.88l2.26 -1.88h-2.26zm2.64 0l9.85 8.21 2.54 -2.12v-6.09H16.57zm7 1.31h3.35v3.19h-3.35v-3.19zm-7.19 .73L2.85 31.42H29.91l-13.53 -11.27zm18.57 1.27l-7.21 6 3 2.5H45.15l-10.21 -8.51zm-2.18 10.2l.01 .01 1.79 1.49h-6.77v7.26h5.67v-5.95h4.69v5.95h4.31v-8.76H32.77zm-26.12 1.5V44.64h11.81v-7.22h4.69v7.22h2.96V33.11H6.65zm2.81 2.81h4.69v4.69h-4.69v-4.69z' },
  { k: "t", w: "Transformation", section: "transformations", d: 'M23.65 1.87c-6.75 .03 -13.41 3.14 -17.74 9 -6.55 8.85 -5.54 20.94 1.86 28.59l-3.49 4.72 14.18 -2.12L16.35 27.88l-4.04 5.47c-4.13 -5.1 -4.47 -12.53 -.39 -18.05 2.88 -3.89 7.3 -5.95 11.79 -5.98 1.53 -.01 3.07 .22 4.56 .7l-.65 -4.36c-2.24 -.46 -4.49 -.47 -6.66 -.09 -5.55 .69 -10.69 3.74 -13.89 8.55 3.34 -6.18 9.73 -9.93 16.5 -10.1 .16 0 .31 -.01 .47 -.01 1.39 0 2.79 .15 4.18 .46l4.56 -.68c-2.92 -1.3 -6.03 -1.93 -9.12 -1.92zm19.96 2.07l-14.18 2.12 2.12 14.18 3.86 -5.21c3.96 5.09 4.23 12.38 .21 17.82 -3.77 5.1 -10.2 7.06 -15.96 5.4l.61 4.09c2.69 .52 5.46 .41 8.08 -.29 3.51 -.56 6.88 -2.07 9.67 -4.47 -4.61 5.12 -11.5 7.27 -17.98 6.03l-5.23 .78c9.28 4.1 20.48 1.38 26.77 -7.12 6.48 -8.76 5.56 -20.69 -1.64 -28.36l3.67 -4.96z' },
  { k: "j", w: "Domain", section: "domains", d: 'M24 2.21l-1.51 4.58h3.02zM6.84 8.48v1.5h34.31V8.48zm4.5 3.18V44.91l12.66 -9.84 12.66 9.84V11.66zm8.16 3.47h9l-3 7.5 7.5 -3v9l-7.5 -3 3 7.5h-9l3 -7.5 -7.5 3v-9l7.5 3zm4.5 22.07l-2.16 1.68v6.91h4.31v-6.91z' }
];
const SIZES = Object.values(TIER);
/** What Ctrl+C picked up. It lasts until Foundry is reloaded. */
let clip = [];

/** The editor itself. Every change is kept straight away and can be undone. */
export class Tree {
  constructor(view) {
    this.view = view;
    this.n = 0;
    this.state = { rg: [], reg: "", list: [], sel: [], tool: "move", past: [], next: [], zoom: 1, px: 0, py: 0, at: null, hot: "", thread: null, loop: null, guide: "", naming: "", held: null, trying: null, said: "", more: false, open: false, draft: null, size: TIER.medium, want: "" };
    this.read();
    Object.assign(this.state, fitted(this.state.list));
  }
  setState(change) { Object.assign(this.state, change); this.view.redraw(); }
  get root() { return this.view.root; }
  set root(x) {}

  /** Takes in what's saved, unless it's what's already here. */
  read() {
    if (this.saving || this.g) return;
    const nodes = getResearchNodes(), regions = getResearchRegions(), seen = JSON.stringify([nodes, regions]);
    if (seen === this.seen) return;
    this.seen = seen;
    const list = nodes.map((n) => ({ k: n.id, n: n.name ?? "", c: Number(n.cost) || 0, z: TIER[n.tier] ?? 1.14, pre: [...(n.prerequisites ?? [])], any: n.prerequisiteMode === "any", known: !!n.unlocked, was: !!n.unlocked, d: n.description ?? "", own: grantKey(n), gb: n.grantsBuildingId ?? "", gt: n.grantsTransformationId ?? "", gd: n.grantsDomainId ?? "", label: n.grantsLabel ?? "", icon: n.icon ?? "", want: n.wants ?? "", x: Number(n.x) || 0, y: Number(n.y) || 0 }));
    const rg = regions.filter((r) => r.id !== CONFIG).map((r) => ({ k: r.id, t: r.title ?? "", col: r.color ?? "#8A1C1C", a: r.bgOpacity ?? 26, x: r.x ?? 0, y: r.y ?? 0, w: r.width ?? 400, h: r.height ?? 300, image: !!r.isImage, src: r.imagePath ?? "", fade: r.edgeFade ?? 0, z: r.zIndex ?? -1 }));
    Object.assign(this.state, { list, rg, past: [], next: [], sel: this.state.sel.filter((k) => list.some((n) => n.k === k)) });
  }
  /** Saves a moment after the last change. */
  keep() {
    this.saving ??= true;
    clearTimeout(this.wait);
    this.wait = setTimeout(() => this.save(), 350);
  }
  async save() {
    clearTimeout(this.wait);
    if (!this.saving) return;
    const old = new Map(getResearchNodes().map((n) => [n.id, n])), areas = new Map(getResearchRegions().map((r) => [r.id, r])), S = this.state;
    const nodes = S.list.map((n) => {
      const was = old.get(n.k) ?? {};
      const unlocked = n.known !== n.was ? n.known : was.unlocked ?? n.known;
      return { ...was, grantsLabel: n.label ?? "", icon: n.icon ?? "", id: n.k, name: n.n.trim() || was.name || "", description: n.d, cost: n.c, tier: tierFor(n.z), prerequisites: n.pre, prerequisiteMode: n.any ? "any" : "all", x: Math.round(n.x), y: Math.round(n.y), unlocked, grantsBuildingId: n.gb || null, grantsDomainId: n.gd || null, grantsTransformationId: n.gt || null, ...(n.want || was.wants ? { wants: n.want || null } : {}) };
    });
    const regions = S.rg.map((r) => (r.image ? { zIndex: -1, edgeFade: 0, title: "Image", ...areas.get(r.k), id: r.k, isImage: true, imagePath: r.src, bgOpacity: r.a, edgeFade: r.fade, zIndex: r.z, x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.w), height: Math.round(r.h) } : { isImage: false, ...areas.get(r.k), id: r.k, title: r.t, color: r.col, bgOpacity: r.a, x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.w), height: Math.round(r.h) })).concat(areas.has(CONFIG) ? [areas.get(CONFIG)] : []);
    this.saving = null;
    this.seen = JSON.stringify([nodes, regions]);
    for (const n of S.list) n.was = n.known;
    await setResearchNodes(nodes);
    if (JSON.stringify(regions) !== JSON.stringify([...areas.values()])) await setResearchRegions(regions);
    this.seen = JSON.stringify([getResearchNodes(), getResearchRegions()]);
    this.view.changed();
  }
  /** Everything a page can unlock. */
  grants() {
    // read once a second at most, and never in the middle of a drag
    if (this.G && (this.g || Date.now() - this.Gat < 1000)) return this.G;
    this.Gat = Date.now();
    return (this.G = this.allGrants());
  }
  allGrants() {
    const b = getBuildings(), art = (id) => b.find((x) => x.id === id)?.tileImage ?? "";
    return [
      ...b.map((x) => ({ v: `d:${x.id}`, kind: "d", n: x.name, src: x.tileImage, lock: x.researchLocked, fx: x.effect })),
      ...getDomains().map((x) => ({ v: `j:${x.id}`, kind: "j", n: x.name, job: x.name, src: "", lock: false, fx: "" })),
      ...getTransformations().map((x) => ({ v: `t:${x.id}`, kind: "t", n: x.name, src: x.icon || art(x.toBuildingId), lock: x.researchLocked, fx: "" }))
    ];
  }
  /** One reward and nothing else. */
  only(v) { return { own: v, gb: v[0] === "d" ? v.slice(2) : "", gt: v[0] === "t" ? v.slice(2) : "", gd: v[0] === "j" ? v.slice(2) : "" }; }
  /** Gives a page the thing that's just been made for it. */
  linkTo(k, v) {
    this.G = null;
    const d = this.grants().find((x) => x.v === v);
    if (!d || !this.by(k)) return;
    this.commit(this.state.list.map((n) => (n.k === k ? { ...n, ...this.only(v), want: "", n: n.n || d.n, d: n.d || d.fx || "" } : n)), { sel: [k], naming: "" });
  }
  /** Which reward a page is drawn as, when it has more than one. */
  main(n) { return { own: n.gb ? `d:${n.gb}` : n.gd ? `j:${n.gd}` : n.gt ? `t:${n.gt}` : "" }; }
  sizes() { return [["Small", 1], ["Medium", 1.14], ["Large", 1.26], ["Huge", 1.4], ["Gargantuan", 1.55]]; }
  /** A picture on the page, in the middle of what's showing. */
  picture(src) {
    const S = this.state, k = foundry.utils.randomID(), w = 400, h = 300;
    this.tint(S.rg.concat({ k, t: "Image", col: "#8A1C1C", a: 100, x: (BW / 2 - S.px) / S.zoom - w / 2, y: (BH / 2 - S.py) / S.zoom - h / 2, w, h, image: true, src, fade: 0, z: -1 }), { reg: k, sel: [], tool: "move" });
  }
  art(n, lot) { return n.icon || lot(n.own)?.src || ""; }
  by(k, l = this.state.list) { return l.find((n) => n.k === k); }
  // every change can be undone; typing in one box counts as one change
  commit(list, o = {}, tag = '') { const S = this.state; this.keep(); if (!tag || tag !== this.tag) this.setState({ past: S.past.concat([snap(S.list, S.rg)]).slice(-60), next: [], list, ...o }); else this.setState({ list, ...o }); this.tag = tag; }
  // the same, for a change to the coloured regions
  tint(rg, o = {}, tag = '') { this.commit(this.state.list, { rg, ...o }, tag); }
  within(p) { const l = this.state.rg; for (let i = l.length - 1; i >= 0; i--) if (p.x > l[i].x && p.x < l[i].x + l[i].w && p.y > l[i].y && p.y < l[i].y + l[i].h) return l[i].k; return ''; }
  tell(said) { clearTimeout(this.t); this.setState({ said }); this.t = setTimeout(() => this.setState({ said: '' }), 2200); }
  loops(from, to, l = this.state.list) { const seen = {}, go = (k) => k === to || (!seen[k] && (seen[k] = 1) && (this.by(k, l) || { pre: [] }).pre.some(go)); return go(from); }
  blank(o) { this.n += 1; return { k: foundry.utils.randomID(), n: '', c: 1, z: 1.14, pre: [], own: '', gb: '', gt: '', gd: '', label: '', icon: '', want: '', d: '', known: false, any: false, ...o }; }
  // the closest clear spot to where something was put
  clear(x, y, l = this.state.list) { const ok = (a, b) => !l.some((n) => Math.abs(n.x - a) < 104 && Math.abs(n.y - b) < 116); for (let r = 0; r < 900; r += 24) for (let i = 0; i < 16; i++) { const a = x + r * Math.cos(i * Math.PI / 8), b = y + r * Math.sin(i * Math.PI / 8); if (ok(a, b)) return { x: Math.round(a), y: Math.round(b) }; } return { x, y }; }
  spot(e) { const el = e.currentTarget, b = el.getBoundingClientRect(), z = b.width / BW, S = this.state; this.root = el.closest('[data-screen]'); const sx = (e.clientX - b.left) / z, sy = (e.clientY - b.top) / z; return { sx, sy, x: (sx - S.px) / S.zoom, y: (sy - S.py) / S.zoom }; }
  hit(p) { const l = this.state.list; for (let i = l.length - 1; i >= 0; i--) if (Math.hypot(l[i].x - p.x, l[i].y - p.y) < 44 * l[i].z) return l[i].k; return ''; }
  wire(p) { for (const n of this.state.list) for (const q of n.pre) { const a = this.by(q); if (a && near(p, a, n) < 10 / this.state.zoom) return q + '>' + n.k; } return ''; }
  handle(p) { const S = this.state, n = S.sel.length === 1 && this.by(S.sel[0]); return n && Math.hypot(n.x + 42 * n.z + 20 - p.x, n.y - p.y) < 20 ? n.k : ''; }
  name(k) { this.setState({ naming: k }); setTimeout(() => { const i = this.root && this.root.querySelector('[data-naming]'); if (i) i.focus(); }, 30); }
  remove(ks) { const S = this.state, list = S.list.filter((n) => !ks.includes(n.k)).map((n) => ({ ...n, pre: n.pre.filter((q) => !ks.includes(q)) })); if (list.length === S.list.length) return; const left = S.sel.filter((k) => list.some((n) => n.k === k)); this.commit(list, { sel: left, hot: '', naming: '' }); }
  join(a, b) { const S = this.state, n = this.by(b); if (a === b) return; if (n.pre.includes(a)) return this.commit(S.list.map((x) => x.k === b ? { ...x, pre: x.pre.filter((q) => q !== a) } : x)); if (this.loops(a, b)) return this.tell("They can't both need each other"); this.commit(S.list.map((x) => x.k === b ? { ...x, pre: x.pre.concat(a) } : x), { sel: [b] }); }
  copy() { const S = this.state, to = {}, made = S.list.filter((n) => S.sel.includes(n.k)).map((n) => { const c = this.blank({ ...n, k: foundry.utils.randomID(), was: undefined, known: false }); to[n.k] = c.k; return c; }); if (!made.length) return; const own = S.list.slice(); let step = 46; while (made.some((c) => own.some((n) => Math.hypot(n.x - c.x - step, n.y - c.y - step) < 80)) && step < 600) step += 30; const list = own.concat(made.map((c) => ({ ...c, x: c.x + step, y: c.y + step, pre: c.pre.map((q) => to[q] || q) }))); this.commit(list, { sel: made.map((c) => c.k), tool: 'move' }); }
  /** Puts down what was picked up: the same shape and the lines inside it,
   *  with its middle under the mouse. */
  paste() {
    const S = this.state;
    if (!clip.length) return;
    const q = box(clip), p = this.over ?? { x: (BW / 2 - S.px) / S.zoom, y: (BH / 2 - S.py) / S.zoom }, to = new Map(clip.map((n) => [n.k, foundry.utils.randomID()]));
    const dx = p.x - (q.a + q.b) / 2, dy = p.y - (q.c + q.d) / 2;
    let step = 0;
    while (step < 900 && clip.some((c) => S.list.some((n) => Math.hypot(n.x - c.x - dx - step, n.y - c.y - dy - step) < 80))) step += 30;
    const made = clip.map((c) => this.blank({ ...c, k: to.get(c.k), x: Math.round(c.x + dx + step), y: Math.round(c.y + dy + step), pre: c.pre.filter((k) => to.has(k)).map((k) => to.get(k)) }));
    this.commit(S.list.concat(made), { sel: made.map((n) => n.k), reg: "", tool: "move", at: null });
  }
  tidy() {
    const S = this.state, some = S.sel.length > 1 ? S.sel : S.list.map((n) => n.k), l = S.list.map((n) => ({ ...n })), pick = l.filter((n) => some.includes(n.k));
    for (let r = 0; r < 80; r++) for (const a of pick) for (const b of l) { if (a === b) continue; const ox = 108 - Math.abs(a.x - b.x), oy = 118 - Math.abs(a.y - b.y); if (ox <= 0 || oy <= 0) continue; if (ox < oy) a.x += (a.x >= b.x ? 1 : -1) * ox / 2; else a.y += (a.y >= b.y ? 1 : -1) * oy / 2; }
    for (const ax of ['x', 'y']) { const q = pick.slice().sort((a, b) => a[ax] - b[ax]); let g = []; const flush = () => { const m = Math.round(g.reduce((t, n) => t + n[ax], 0) / g.length); g.forEach((n) => (n[ax] = m)); g = []; }; q.forEach((n) => { if (g.length && n[ax] - g[0][ax] > 22) flush(); g.push(n); }); if (g.length) flush(); }
    if (l.every((n, i) => n.x === S.list[i].x && n.y === S.list[i].y)) return this.tell('Already tidy'); this.commit(l, S.sel.length > 1 ? {} : fitted(l));
  }
  step(back) { const S = this.state, from = back ? S.past : S.next; if (!from.length) return; this.keep(); const list = from[from.length - 1], sel = S.sel.filter((k) => list.some((n) => n.k === k)); this.tag = ''; this.setState({ list, rg: list.rg || S.rg, naming: '', sel, past: back ? S.past.slice(0, -1) : S.past.concat([snap(S.list, S.rg)]), next: back ? S.next.concat([snap(S.list, S.rg)]) : S.next.slice(0, -1) }); }
  zoomTo(z, x = BW / 2, y = BH / 2) { const S = this.state, zoom = Math.max(.3, Math.min(2.4, z)), k = zoom / S.zoom; return { zoom, px: x - (x - S.px) * k, py: y - (y - S.py) * k }; }
  /** Slides or zooms the page that's already drawn, and only draws it again
   *  once the hand stops. */
  slide(book, to) {
    const S = Object.assign(this.state, to), page = book.querySelector(".page");
    page.style.willChange = "transform";
    page.style.transform = `translate(${S.px}px,${S.py}px) scale(${S.zoom})`;
    clearTimeout(this.slid);
    this.slid = setTimeout(() => { page.style.willChange = ""; this.view.redraw(); }, 220);
  }
  place(item, p, on) { const S = this.state, a = on && this.by(on), q = a ? this.clear(a.x + 130, a.y) : this.clear(p.x, p.y), n = this.blank({ ...q, n: item.n, d: item.fx || '', ...this.only(item.v), pre: a ? [a.k] : [] }); this.commit(S.list.concat(n), { sel: [n.k], held: null, hot: '', tool: 'move', ...this.show(n) }); }
  // slide the page just enough to bring something into view
  show(n) { const S = this.state, x = n.x * S.zoom + S.px, y = n.y * S.zoom + S.py, m = 84 * S.zoom; return { px: S.px + Math.max(0, m - x) - Math.max(0, x - (BW - R0 - m)), py: S.py + Math.max(0, m - y) - Math.max(0, y - (BH - m - 44 * S.zoom)) }; }
  vals() {
    this.read();
    const S = this.state, l = S.list, one = S.sel.length === 1, g = this.by(S.sel[0]) || l[0] || this.blank({ x: 0, y: 0 }), T = S.trying, put = (o, tag = '') => S.sel.length && this.commit(l.map((n) => S.sel.includes(n.k) ? { ...n, ...(typeof o === 'function' ? o(n) : o) } : n), {}, tag && tag + S.sel.join());
    const has = (k) => T ? T.got.includes(k) : this.by(k).known, open = (n) => !n.pre.length || (n.any ? n.pre.some(has) : n.pre.every(has)), cut = (a, b) => { const d = Math.hypot(b.x - a.x, b.y - a.y) || 1, ux = (b.x - a.x) / d, uy = (b.y - a.y) / d, ra = 45 * a.z + (uy > .6 ? (a.n.length > 12 ? 62 : 42) : 0), rb = 45 * b.z + (uy < -.6 ? 42 : 0); return d < ra + rb ? '' : 'M' + (a.x + ux * ra).toFixed(1) + ' ' + (a.y + uy * ra).toFixed(1) + 'L' + (b.x - ux * rb).toFixed(1) + ' ' + (b.y - uy * rb).toFixed(1); };
    const wires = l.flatMap((n) => n.pre.map((q) => [this.by(q), n])).filter(([a]) => a), path = (w) => w.map(([a, b]) => cut(a, b)).join('') || 'M0 0', id = ([a, b]) => a.k + '>' + b.k, hot = S.tool === 'cut' && !T ? S.hot : '', mine = (w) => !T && (S.sel.includes(w[1].k) || S.sel.includes(w[0].k));
    const tool = (k) => { const on = S.tool === k && !T; return { on: String(on), bg: on ? '#8d7448' : 'transparent', sh: 'none', ink: on ? '#1A1C1E' : '#F4E9C0', pick: () => this.setState({ tool: k, hot: '', at: null, trying: null, naming: '' }) }; }, act = (ok, run) => ({ off: String(!ok), op: ok ? 1 : .4, pick: () => ok && run() });
    const p = S.at, G = this.grants(), lot = (v) => G.find((d) => d.v === v), unused = G.filter((d) => d.lock && !l.some((n) => n.own === d.v));
    const num = (n, up, down) => ({ n, col: '#1A1C1E', up, down }), th = S.thread && this.by(S.thread.from), end = S.thread && (S.thread.to ? this.by(S.thread.to) : S.thread);
    const R = !S.sel.length && !T ? S.rg.find((r) => r.k === S.reg) : null, ink = (o, tag) => this.tint(S.rg.map((r) => r.k === S.reg ? { ...r, ...o } : r), {}, tag ? tag + S.reg : '');
    const v = { t: { move: tool('move'), lasso: tool('lasso'), new: tool('new'), region: tool('region'), cut: tool('cut'), copy: act(!T && S.sel.length && true, () => this.copy()), tidy: act(!T, () => this.tidy()), undo: act(!T && S.past.length, () => this.step(true)), redo: act(!T && S.next.length, () => this.step(false)) },
      px: S.px, py: S.py, zoom: S.zoom, pct: Math.round(S.zoom * 100) + '%', in: () => this.setState(this.zoomTo(S.zoom * 1.2)), out: () => this.setState(this.zoomTo(S.zoom / 1.2)), wheel: (e) => { e.preventDefault();
        // Ctrl and the wheel change how big the next page will be
        if ((e.ctrlKey || e.metaKey) && S.tool === 'new' && !T) { this.turned = (this.turned ?? 0) + e.deltaY * (e.deltaMode === 1 ? 33 : 1); if (Math.abs(this.turned) < 40) return; const i = SIZES.indexOf(this.state.size) - Math.sign(this.turned); this.turned = 0; return this.setState({ size: SIZES[Math.max(0, Math.min(SIZES.length - 1, i))] }); } const q = this.spot(e); this.slide(e.currentTarget, this.zoomTo(this.state.zoom * Math.exp(-e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1) * .0016), q.sx, q.sy)); }, fit: () => this.setState(fitted(l)), cursor: this.g && this.g.pan ? 'grabbing' : T ? 'pointer' : { move: S.hot ? 'move' : 'grab', lasso: 'crosshair', new: 'copy', region: 'crosshair', cut: 'pointer' }[S.tool],
      lines: path(wires.filter((w) => !mine(w) && id(w) !== hot && (!T || (has(w[0].k) && (has(w[1].k) || open(w[1])))))), mine: path(wires.filter((w) => mine(w) && id(w) !== hot)), doomed: path(wires.filter((w) => id(w) === hot || (hot && (w[0].k === hot || w[1].k === hot)))), guides: S.guide || 'M0 0', thread: th && end ? 'M' + th.x + ' ' + th.y + 'L' + end.x + ' ' + end.y : 'M0 0', loop: S.loop && S.loop.length > 1 ? 'M' + S.loop.map((q) => q.x.toFixed(0) + ' ' + q.y.toFixed(0)).join('L') + 'Z' : 'M0 0',
      nodes: l.map((n) => { const on = !T && S.sel.includes(n.k), known = has(n.k), ready = open(n), dark = !!T && !known && !ready, bad = hot === n.k, aim = S.thread && S.thread.to === n.k, w = 84 * n.z; return { n: n.n || 'Name', label: n.n || 'Name', x: n.x, y: n.y, w, mg: '-' + w / 2 + 'px 0 0 -' + w / 2 + 'px', on: String(on), op: 1, ink: bad ? '#e08a7a' : on ? '#E8B651' : '#cdbb92', ring: bad ? '#c4483a' : on || aim ? '#E8B651' : dark ? '#a8382d' : '#cdbb92', lw: on || aim || bad ? 4 : 2, dash: known || dark ? 'none' : '9 6', bg: known ? '#cdbb8c' : '#1d1613', key: n.k, pic: !dark && !!this.art(n, lot), gem: !dark && !this.art(n, lot), d: n.want ? MAKES.find((m) => m.k === n.want).d : gemFor((lot(n.own) || {}).job || ''), vb: n.want ? '0 0 48 48' : '0 0 24 24', gc: known ? '#4a2f12' : '#cdbb92', art: bg(this.art(n, lot)), fil: known ? 'sepia(1) contrast(1.15)' : 'grayscale(1) invert(1) sepia(.45) brightness(.92)', cost: n.c && !(T && known) ? n.c + ' RP' : '', dark, named: !dark && S.naming !== n.k, ...rune(n), look: () => this.setState({ sel: [n.k] }) }; }),
      plus: one && !T && !S.thread && !S.naming && S.tool === 'move', plusX: g.x + 42 * g.z + 20, plusY: g.y, ghost: !!p && S.tool === 'new' && !T && !S.naming, gx: p ? p.x : 0, gy: p ? p.y : 0, gw: 84 * S.size, gm: -42 * S.size, gicon: !!S.want, gd: MAKES.find((m) => m.k === S.want)?.d ?? '',
      hotbar: S.tool === 'new' && !T, hots: MAKES.map((m, i) => ({ key: m.k, no: i + 1, w: m.w, d: m.d, on: String(S.want === m.k), bg: S.want === m.k ? '#E8B651' : '#D2BD8C', pick: () => this.setState({ want: S.want === m.k ? '' : m.k }) })),
      canEdit: one && !!lot(g.own), editIt: () => { const m = MAKES.find((x) => x.k === g.own[0]); this.view.quickEdit(m.section, m.k, g, g.own.slice(2)); },
      makes: one && !g.own ? MAKES.filter((m) => !g.want || m.k === g.want).map((m) => ({ key: m.k, d: m.d, way: g.want ? 'row' : 'column', w: g.want ? `New ${m.w.toLowerCase()}` : m.w, pick: () => this.view.quickMake(m.section, m.k, g) })) : [], face: one && !!this.art(g, lot), faceArt: bg(this.art(g, lot)), faceGem: one && !this.art(g, lot), faceD: g.want ? MAKES.find((m) => m.k === g.want).d : gemFor((lot(g.own) || {}).job || ''), faceBox: g.want ? '0 0 48 48' : '-2 -2 28 28',
      naming: !!S.naming, nameV: S.naming ? (this.by(S.naming) || g).n : '', nx: S.naming ? (this.by(S.naming) || g).x : 0, ny: S.naming ? (this.by(S.naming) || g).y + 46 : 0, nameSet: (e) => put({ n: e.target.value }, 'name'), nameKey: (e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') this.setState({ naming: '' }); }, nameDone: () => { if (this.state.naming) this.setState({ naming: '' }); }, still: (e) => e.stopPropagation(), said: S.said,
      trying: !!T, making: !T, spent: T ? T.spent : 0, startTry: () => this.setState({ trying: { got: l.filter((n) => !n.pre.length && !n.c).map((n) => n.k), spent: 0 }, hot: '', naming: '', at: null }), again: () => this.setState({ trying: { got: l.filter((n) => !n.pre.length && !n.c).map((n) => n.k), spent: 0 } }), stopTry: () => this.setState({ trying: null }),
      held: !!S.held, hx: S.held ? S.held.x : 0, hy: S.held ? S.held.y : 0, hart: S.held ? bg(S.held.src) : 'none', hasSpare: unused.length > 0 && !T, left: unused.length, open: S.open && unused.length > 0, fold: () => this.setState({ open: !S.open }), paper: (S.sel.length > 0 || (!!R && !R.image)) && !T, more: S.more, moreOn: String(!!S.more), moreR: S.more ? 180 : 0, unfold: () => this.setState({ more: !S.more }),
      spare: unused.map((d) => ({ key: d.v, n: d.n, art: bg(d.src), grab: (e) => { e.preventDefault(); const r = e.currentTarget.closest('[data-screen]'), b = r.getBoundingClientRect(), z = b.width / 1440, x0 = e.clientX, y0 = e.clientY; const c = r.querySelector('[data-book]').getBoundingClientRect(); this.root = r; let far = false;
          const pull = (m) => { if (!far && Math.hypot(m.clientX - x0, m.clientY - y0) < 6) return; far = true; this.setState({ trying: null, held: { src: d.src, x: (m.clientX - b.left) / z, y: (m.clientY - b.top) / z } }); };
          const drop = (m) => { document.removeEventListener('pointermove', pull); document.removeEventListener('pointerup', drop); document.removeEventListener('pointercancel', drop); if (!far) return; this.skip = true; setTimeout(() => (this.skip = false), 60); const N = this.state, w = c.width / BW, x = (m.clientX - c.left) / w, y = (m.clientY - c.top) / w; if (m.type !== 'pointerup' || x < 0 || y < 0 || x > BW || y > BH) return this.setState({ held: null }); const q = { x: (x - N.px) / N.zoom, y: (y - N.py) / N.zoom }; this.place(d, q, this.hit(q)); };
          document.addEventListener('pointermove', pull); document.addEventListener('pointerup', drop); document.addEventListener('pointercancel', drop); },
        key: () => { if (!this.skip) this.place(d, { x: (BW / 2 - S.px) / S.zoom, y: (BH * .9 - S.py) / S.zoom }); } })) };
    // the page on the right
    Object.assign(v, { single: one, group: !one && !R, region: !!R && !R.image, grip: !!R && S.tool === 'move', gripX: R ? R.x + R.w - 6 : 0, gripY: R ? R.y + R.h - 6 : 0,
      ...picturesOf(S.rg.filter((r) => r.image).map((r) => ({ ...r, ring: R && R.k === r.k }))),
      washes: S.rg.filter((r) => !r.image).concat(S.draft ? [S.draft] : []).map((r) => ({ d: wash(r), t: r.t, col: r.col, a: r.a / 100, e: Math.min(.85, r.a / 100 * 1.5), x: r.x + r.w * .64, y: r.y + 9, ring: R && R.k === r.k ? '#E8B651' : 'none' })),
      rT: R ? R.t : '', rSetT: (e) => ink({ t: e.target.value }, 'rt'), rA: R ? R.a + '%' : '', rLess: () => ink({ a: Math.max(8, R.a - 6) }, 'ra'), rMore: () => ink({ a: Math.min(80, R.a + 6) }, 'ra'), inks: INKS.map((col) => ({ col, on: String(!!R && R.col === col), sh: R && R.col === col ? 'inset 0 0 0 3px #1A1C1E' : 'none', pick: () => ink({ col }) })), rCol: R ? R.col : '#cdbb92', rSetCol: (e) => ink({ col: e.target.value }, 'rc'), rDrop: () => this.tint(S.rg.filter((r) => r.k !== S.reg), { reg: '' }), count: S.sel.length, names: l.filter((n) => S.sel.includes(n.k)).map((n) => n.n || 'Name').join(', '), cutAll: () => this.remove(S.sel), bump: num(new Set(l.filter((n) => S.sel.includes(n.k)).map((n) => n.c)).size === 1 ? String(g.c) : '\u2013', () => put((n) => ({ c: n.c + 1 })), () => put((n) => ({ c: Math.max(0, n.c - 1) }))),
      g: { name: g.n, text: g.d, }, setName: (e) => put({ n: e.target.value }, 'name'), setText: (html) => put({ d: html }, 'text'), cost: num(String(g.c), () => put({ c: g.c + 1 }, 'cost'), () => put({ c: Math.max(0, g.c - 1) }, 'cost')),
      sizes: [[1, 9], [1.14, 12], [1.26, 15]].map(([z, r]) => ({ ...tog(['Small', 'Medium', 'Large'][r / 3 - 3], l.filter((n) => S.sel.includes(n.k)).every((n) => n.z === z), () => put({ z })), r })),
      groups: [['d', 'Districts'], ['j', 'Domains'], ['t', 'Transformations']].map(([k, w]) => ({ key: k, w, l: G.filter((x) => x.kind === k).map((x) => ({ key: x.v, v: x.v, w: x.n })) })), pickV: g.own,
      setPick: (e) => { const q = e.target.value, d = lot(q); put(!d ? this.only('') : { ...this.only(q), want: '', n: g.n || d.n, d: g.d || d.fx || '' }); },
      many: g.pre.length > 1, needs: [tog('All of them', !g.any, () => put({ any: false })), tog('Any one', g.any, () => put({ any: true }))], done: tog('Already unlocked', g.known, () => put({ known: !g.known })), closeTip: () => {} });
    // working on the page
    Object.assign(v, {
      down: (e) => { const q = this.spot(e), k = this.hit(q); this.tag = ''; if (S.naming) this.setState({ naming: '' }); try { e.currentTarget.setPointerCapture(e.pointerId); } catch {} const pan = { pan: true, sx: q.sx, sy: q.sy, px: S.px, py: S.py, far: false };
        if (T) { const n = k && this.by(k); if (n && !has(k) && open(n)) this.setState({ trying: { got: T.got.concat(k), spent: T.spent + n.c } }); else if (!k) this.g = pan; return; }
        const from = S.tool === 'move' && this.handle(q); if (from) { this.g = { link: from, q }; return this.setState({ thread: { from, x: q.x, y: q.y, to: '' } }); }
        if (S.tool === 'move' && k) { const sel = e.shiftKey ? (S.sel.includes(k) && S.sel.length > 1 ? S.sel.filter((x) => x !== k) : S.sel.concat(S.sel.includes(k) ? [] : k)) : S.sel.includes(k) ? S.sel : [k], now = Date.now(); if (this.last && this.last.k === k && now - this.last.t < 380) { this.setState({ sel: [k] }); this.last = null; return this.name(k); } this.last = { k, t: now }; this.g = { drag: true, q, k, was: l, only: sel.length > 1 && !e.shiftKey, far: false }; return this.setState({ sel }); }
        if (S.tool === 'lasso' && !(k && S.sel.length > 1 && S.sel.includes(k))) { this.g = { loop: [q] }; return this.setState({ loop: [q] }); } if (S.tool === 'lasso') { this.g = { drag: true, q, k, was: l, far: false }; return; }
        if (S.tool === 'region') { this.g = { draft: q }; return this.setState({ sel: [], reg: '' }); }
        if (S.tool === 'move' && !k) { const r = S.rg.find((x) => x.k === S.reg); if (r && !S.sel.length && Math.hypot(r.x + r.w - 6 - q.x, r.y + r.h - 6 - q.y) < 24) { this.g = { size: r, q, was: snap(l, S.rg) }; return; } const w = this.within(q); if (w && w === S.reg && !S.sel.length) { this.g = { shift: r, q, was: snap(l, S.rg), px: S.px, py: S.py }; return; } this.g = { ...pan, wash: w }; return; }
        if (S.tool === 'new') { if (k) return this.setState({ sel: [k] }); const n = this.blank({ x: Math.round(q.x), y: Math.round(q.y), z: S.size, want: S.want }); this.commit(l.concat(n), { sel: [n.k], at: null }); return this.name(n.k); }
        if (S.tool === 'cut') { const w = !k && this.wire(q); if (k) return this.remove([k]); if (w) { const [a, b] = w.split('>'); return this.commit(l.map((n) => n.k === b ? { ...n, pre: n.pre.filter((x) => x !== a) } : n), { hot: '' }); } }
        this.g = pan; },
      move: (e) => { const q = this.spot(e), d = this.g; this.over = q; if (!d) { const k = T ? '' : this.hit(q) || (S.tool === 'cut' ? this.wire(q) : ''); if (S.tool === 'new' && !T) this.setState({ at: q, hot: k }); else if (k !== S.hot) this.setState({ hot: k }); return; }
        if (d.draft) { const a = d.draft; return this.setState({ draft: { k: 'draft', t: '', col: INKS[2], a: 26, x: Math.min(a.x, q.x), y: Math.min(a.y, q.y), w: Math.max(20, Math.abs(q.x - a.x)), h: Math.max(20, Math.abs(q.y - a.y)) } }); }
        if (d.size) { d.far = true; return this.setState({ rg: S.rg.map((r) => r.k === d.size.k ? { ...r, w: Math.max(110, d.size.w + q.x - d.q.x), h: Math.max(90, d.size.h + q.y - d.q.y) } : r) }); }
        if (d.shift) { const dx = q.x - d.q.x, dy = q.y - d.q.y; d.far = d.far || Math.hypot(dx, dy) > 4; if (d.far) this.setState({ rg: S.rg.map((r) => r.k === d.shift.k ? { ...r, x: d.shift.x + dx, y: d.shift.y + dy } : r) }); return; }
        if (d.pan) { d.far = d.far || Math.hypot(q.sx - d.sx, q.sy - d.sy) > 4; if (d.far) this.slide(e.currentTarget, { px: d.px + q.sx - d.sx, py: d.py + q.sy - d.sy }); return; }
        if (d.link) { const to = this.hit(q); return this.setState({ thread: { from: d.link, x: q.x, y: q.y, to: to && to !== d.link ? to : '' } }); } if (d.loop) { d.loop.push({ x: q.x, y: q.y }); return this.setState({ loop: d.loop.slice() }); }
        let dx = q.x - d.q.x, dy = q.y - d.q.y; if (!d.far && Math.hypot(dx, dy) < 4) return; d.far = true; let guide = ''; const me = d.was.find((n) => n.k === d.k), rest = d.was.filter((n) => !S.sel.includes(n.k)), ax = rest.find((n) => Math.abs(n.x - me.x - dx) < 7), ay = rest.find((n) => Math.abs(n.y - me.y - dy) < 7);
        if (ax) { dx = ax.x - me.x; guide += 'M' + ax.x + ' ' + Math.min(ax.y, me.y + dy) + 'V' + Math.max(ax.y, me.y + dy); } if (ay) { dy = ay.y - me.y; guide += 'M' + Math.min(ay.x, me.x + dx) + ' ' + ay.y + 'H' + Math.max(ay.x, me.x + dx); }
        this.setState({ guide, list: d.was.map((n) => S.sel.includes(n.k) ? { ...n, x: Math.round(n.x + dx), y: Math.round(n.y + dy) } : n) }); },
      up: () => { const d = this.g; this.g = null; if (!d) return; if (d.draft) { const r = S.draft; this.setState({ draft: null }); if (!r || r.w < 70 || r.h < 60) return; const k = foundry.utils.randomID(); this.tint(S.rg.concat({ ...r, k }), { reg: k, sel: [], tool: 'move', draft: null }); setTimeout(() => { const i = this.root && this.root.querySelector('[data-region]'); if (i) i.focus(); }, 40); return; } if (d.size || d.shift) { if (d.far) this.keep(); if (d.far) this.setState({ past: S.past.concat([d.was]).slice(-60), next: [] }); return; } if (d.drag) { if (d.far) this.keep(); if (d.far) this.setState({ guide: '', past: S.past.concat([snap(d.was, S.rg)]).slice(-60), next: [] }); else if (d.only) this.setState({ sel: [d.k] }); return; }
        if (d.link) { const t = S.thread; this.setState({ thread: null }); if (!t) return; if (t.to) return this.join(d.link, t.to); const a = this.by(d.link); if (Math.hypot(t.x - a.x, t.y - a.y) < 96) return; const n = this.blank({ ...this.clear(t.x, t.y), pre: [a.k] }); this.commit(l.concat(n), { sel: [n.k], thread: null, ...this.show(n) }); return this.name(n.k); }
        if (d.loop) { const sel = l.filter((n) => inside(n, d.loop)).map((n) => n.k); return this.setState({ loop: null, ...(sel.length ? { sel } : {}) }); } if (d.pan) this.setState(d.far || T ? {} : { sel: [], reg: d.wash || '' }); },
      leave: () => { this.over = null; if (!this.g && (S.at || S.hot)) this.setState({ at: null, hot: '' }); },
      keys: (e) => { if ((/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.target.isContentEditable) || T) return; const by = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }[e.key], cmd = e.ctrlKey || e.metaKey; if (e.key === 'Delete' || e.key === 'Backspace') { if (R) this.tint(S.rg.filter((r) => r.k !== S.reg), { reg: '' }); else this.remove(S.sel); } else if (by) put((n) => ({ x: n.x + by[0], y: n.y + by[1] }), 'nudge'); else if (cmd && e.key.toLowerCase() === 'z') this.step(!e.shiftKey); else if (cmd && e.key.toLowerCase() === 'y') this.step(false); else if (!cmd && S.tool === 'new' && MAKES[e.key - 1]) this.setState({ want: S.want === MAKES[e.key - 1].k ? '' : MAKES[e.key - 1].k }); else if (cmd && e.key.toLowerCase() === 'd') this.copy(); else if (cmd && e.key.toLowerCase() === 'c' && S.sel.length) clip = l.filter((n) => S.sel.includes(n.k)).map((n) => ({ ...n, was: undefined, known: false })); else if (cmd && e.key.toLowerCase() === 'v' && clip.length) this.paste(); else if (e.key === 'Escape') return this.setState({ tool: 'move', thread: null, loop: null }); else return; e.preventDefault(); e.stopPropagation(); } });
    return v;
  }
}
