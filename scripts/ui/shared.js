/* Small pieces every Kingdom screen uses: colours, crests, pictures,
   action symbols, and the words that explain themselves. */
import { MODULE_ID, cssUrl } from "../data.js";
import { holderOf, shortRole } from "../decide.js";

export const IMG = `modules/${MODULE_ID}/images/`;
export const WAX = "M29 3 C36 1 41 7 46 9 C53 12 52 19 55 26 C58 34 52 39 50 45 C47 53 39 52 33 55 C26 58 20 53 14 50 C6 47 6 39 3 33 C0 25 6 20 8 14 C11 6 21 6 29 3 Z";

const GEMS = {
  treasurer: "M12 0 A6 6 0 1 0 12.01 0 Z M12 3.2 A2.8 2.8 0 1 1 11.99 3.2 Z M10.5 11.9 H13.5 V15.5 H18 V18.2 H13.5 V20 H17 V22.7 H13.5 V24 H10.5 Z",
  general: "M12 0 L14.4 3 V14 H19.5 V17 H13.7 V21 H15.2 V24 H8.8 V21 H10.3 V17 H4.5 V14 H9.6 V3 Z",
  warden: "M12 0 L18 8.5 H15.4 L20.5 17 H13.8 V24 H10.2 V17 H3.5 L8.6 8.5 H6 Z",
  magister: "M11.2 5.5 C8 3.4 4 3.2 0.5 4 V19.5 C4 18.7 8 18.9 11.2 21 Z M12.8 5.5 C16 3.4 20 3.2 23.5 4 V19.5 C20 18.7 16 18.9 12.8 21 Z",
  architect: "M10.6 0 H13.4 V2.6 A3.3 3.3 0 0 1 14.6 7.6 L21 23 L17.8 22 L15.6 16.6 H8.4 L6.2 22 L3 23 L9.4 7.6 A3.3 3.3 0 0 1 10.6 2.6 Z M12 8.6 L9.7 13.8 H14.3 Z",
  quartermaster: "M0.5 5 H6.5 V3.5 H23.5 V8 C19.5 8 16.7 10 16.2 13 C16.2 15 17.2 16.6 19.5 17 V21 H6 V17 C8.3 16.6 9.6 15 9.6 13 C5.5 12.6 1.5 10 0.5 5 Z",
  inventor: "M10 0 H14 L14.6 3.2 L17.4 4.4 L20 2.5 L21.9 4.4 L20.1 7 L21.2 9.8 L24 10 V14 L21.2 14.4 L20.1 17.1 L21.9 19.7 L20 21.6 L17.3 19.8 L14.6 20.9 L14 24 H10 L9.4 20.9 L6.7 19.8 L4 21.6 L2.1 19.7 L3.9 17.1 L2.8 14.4 L0 14 V10 L2.8 9.8 L3.9 7 L2.1 4.4 L4 2.5 L6.6 4.4 L9.4 3.2 Z M12 7.6 A4.4 4.4 0 1 0 12.01 7.6 Z",
  spymaster: "M12 4.5 C18 4.5 22 9 24 12 C22 15 18 19.5 12 19.5 C6 19.5 2 15 0 12 C2 9 6 4.5 12 4.5 Z M12 7.3 A4.7 4.7 0 1 0 12.01 7.3 Z M12 9.9 A2.1 2.1 0 1 1 11.99 9.9 Z"
};
/** The emblems on offer, and the ones the GM has chosen for a job by name. */
export const EMBLEMS = Object.keys(GEMS);
export const emblem = (key) => GEMS[key] ?? "";
const chosen = new Map();
export function readEmblems(domains) {
  chosen.clear();
  for (const d of domains) if (GEMS[d.gem]) chosen.set(d.name, d.gem);
}

/** Each job's emblem, matched on its name so renamed ids still work. */
export function gemFor(name) {
  if (chosen.has(name)) return GEMS[chosen.get(name)];
  const key = Object.keys(GEMS).find((k) => String(name ?? "").toLowerCase().includes(k));
  return key ? GEMS[key] : "M12 1 L23 12 L12 23 L1 12 Z";
}

/* ---- numbers ---- */
export const sign = (n) => (n > 0 ? "+" : n < 0 ? "\u2212" : "") + Math.abs(n);
export const tint = (n) => (n > 0 ? "#2f5222" : n < 0 ? "#8A1C1C" : "#1A1C1E");
/** The largest size that keeps a line of text inside a width. */
export const fitSize = (text, width, most, least = 14, em = 0.53) => Math.max(least, Math.min(most, Math.floor(width / Math.max(1, String(text ?? "").length * em))));

/* ---- the PF2e action symbol, once per action ---- */
const glyphs = (n, x = 0) =>
  Array.from({ length: n }, (_, k) => {
    const o = x + k * 30;
    return `M${o + 16} 2 L${o + 31} 20 L${o + 16} 38 L${o + 6} 27 L${o + 12} 20 L${o + 6} 13 Z`;
  }).join(" ");
export const costPath = (costs) => {
  const o = costs[0] * 30 + 6;
  if (costs.length < 2) return glyphs(costs[0]);
  const mid = costs.length > 2 ? `M${o} 18 H${o + 10} V22 H${o} Z` : `M${o + 9} 4 L${o + 13} 4 L${o + 3} 36 L${o - 1} 36 Z`;
  return `${glyphs(costs[0])} ${mid} ${glyphs(costs.at(-1), o + 8)}`;
};
export const costWidth = (costs) => (costs.length < 2 ? costs[0] * 30 + 4 : costs[0] * 30 + 14 + costs.at(-1) * 30 + 4);
export const costBox = (costs) => `4 0 ${costWidth(costs)} 40`;
export const plural = (n) => `${n}${n === 1 ? " action" : " actions"}`;

/* ---- crests ---- */
const DRAWN = { settlers: "v19_94.png", woodsmen: "v19_98.png", merchants: "v19_95.png" };
export function crestOf(f) {
  const key = Object.keys(DRAWN).find((k) => f?.id === k || String(f?.name ?? "").toLowerCase().includes(k));
  const src = f?.portrait || (key ? IMG + DRAWN[key] : "");
  return { id: f?.id, key: f?.id, name: f?.name ?? "", pic: !!src, plain: !src, src, letter: String(f?.name ?? "?").replace(/^The /i, "")[0] ?? "?" };
}

/* ---- people and job pictures ---- */
const ROLE_TONE = "sepia(.85) opacity(.85)";
/** A held job shows its player's token, lined up from the top of the head. */
export function artFor(domain, holder, size = 230) {
  const src = holder?.art || domain?.portrait || "";
  const token = !!holder?.art;
  return { art: src ? cssUrl(src) : "", noArt: !src, artAt: token && !/\.jpe?g(\?|$)/i.test(src) ? `top center/${size}px auto` : "center 22%/cover", artTone: token ? "sepia(.35)" : ROLE_TONE };
}
export function personOf(userId) {
  return holderOf({ user: userId });
}
export const titleOf = (domain, holder) => (holder ? `${shortRole(domain?.name)} ${holder.name}` : domain?.name ?? "");

/* ---- words that explain themselves ---- */
export const TERMS = [
  { name: "[Reconnoitered]", find: /\[?Reconnoitered\]?/i, text: "Makes a hex cost 0 KW when it is cleared of any hazards." },
  { name: "KW", find: /\bKW\b/, text: "Kingdom Wealth" },
  { name: "RP", find: /\bRP\b/, text: "Research Points" },
  { name: "Happiness", find: /\bhappiness\b/i, text: "Faction happiness. It can go from -3 to +3 and has effects at each level." },
  { name: "Hostile", find: /\bhostile\b/i, text: "-3 happiness" },
  { name: "Tier Levels", find: /\bTier Levels\b/, text: "Tier 1: Levels 1-5\nTier 2: Levels 6-10\nTier 3: Levels 11-15\nTier 4: Levels 16-20" }
];
export const termText = (name) => TERMS.find((t) => t.name === name)?.text ?? "";

/** Marks the first use of each word above, and leaves the rest plain. */
export function markTerms(root) {
  for (const term of TERMS) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (node.parentElement.closest("a, button, [data-tip], .rk-fx-wave, .rk-fx-shake")) continue;
      const m = node.data.match(term.find);
      if (!m) continue;
      const rest = node.splitText(m.index);
      rest.splitText(m[0].length);
      const b = document.createElement("button");
      b.type = "button";
      b.className = "term";
      b.dataset.tip = term.name;
      b.textContent = m[0];
      rest.replaceWith(b);
      break;
    }
  }
}

/** Plain words out of GM-written HTML. */
export function plainText(html) {
  const d = document.createElement("template");
  d.innerHTML = html ?? "";
  return d.content.textContent.trim();
}

/** Any picture path, ready to sit in a style. */
export const bg = (src) => (src ? cssUrl(src) : "none");

/** The GM's pictures on the research tree, sorted under and over its pages. */
export function picturesOf(list) {
  const all = list.map((r) => ({ key: r.k, x: r.x, y: r.y, w: r.w, h: r.h, art: bg(r.src), op: (r.a ?? 100) / 100, mask: r.fade ? `radial-gradient(ellipse closest-side, #000 ${100 - r.fade}%, transparent 100%)` : "none", ring: r.ring ? "3px dashed #E8B651" : "none", z: Number(r.z) || 0 })).sort((a, b) => a.z - b.z);
  return { pics: all.filter((r) => r.z < 1), picsUp: all.filter((r) => r.z >= 1) };
}

/** An uneven wash of colour over a rectangle, the same every time for the
 *  same region. */
export function wash(r) {
  const n = 40;
  const s = [...r.k].reduce((t, c) => (t * 31 + c.charCodeAt(0)) | 0, 7);
  const wobble = (a) => Math.sin(a * 3 + (s % 7)) * 0.035 + Math.sin(a * 5 + (s % 11)) * 0.025 + Math.sin(a * 9 + (s % 5)) * 0.012;
  const P = Array.from({ length: n }, (_, i) => {
    const a = (i / n) * 2 * Math.PI;
    const q = (c) => Math.sign(c) * Math.abs(c) ** 0.62;
    const k = 1 + wobble(a);
    return [r.x + r.w / 2 + ((q(Math.cos(a)) * r.w) / 2) * k, r.y + r.h / 2 + ((q(Math.sin(a)) * r.h) / 2) * k];
  });
  const m = (a, b) => `${((a[0] + b[0]) / 2).toFixed(1)} ${((a[1] + b[1]) / 2).toFixed(1)}`;
  return `M${m(P[n - 1], P[0])}${P.map((p, i) => `Q${p[0].toFixed(1)} ${p[1].toFixed(1)} ${m(p, P[(i + 1) % n])}`).join("")}Z`;
}
