/* Small pieces every Kingdom screen uses: colours, crests, pictures,
   action symbols, and the words that explain themselves. */
import { MODULE_ID, cssUrl } from "../data.js";
import { holderOf, shortRole } from "../decide.js";

export const IMG = `modules/${MODULE_ID}/images/`;
export const WAX = "M29 3 C36 1 41 7 46 9 C53 12 52 19 55 26 C58 34 52 39 50 45 C47 53 39 52 33 55 C26 58 20 53 14 50 C6 47 6 39 3 33 C0 25 6 20 8 14 C11 6 21 6 29 3 Z";

const GEMS = {
  "treasurer": "M16.71 .77l-8.2 11.96 .07 .05 1.5 1.05 8.21 -11.98L16.71 .77zm4.22 2.92c-.95 1.38 -2.07 1.08 -3.2 .42l-2.28 3.42c1 .78 1.71 1.67 .87 2.89l2.01 1.38 1.36 -1.98 -.69 -.43c-.15 .09 -.32 .14 -.51 .14 -.56 0 -1.01 -.45 -1.01 -1.01 0 -.56 .45 -1 1.01 -1s1 .45 1 1c0 .01 0 .02 0 .03l.75 .46 .84 -1.23 -1.77 -1.1 .52 -.83 .7 .44 .47 -.76 1.14 .71 .8 -1.17 -2.02 -1.38zM6.62 12.59c-.01 0 -.03 0 -.04 0 -.04 0 -.08 .01 -.12 .03 -.16 .05 -.35 .19 -.47 .37 -.13 .18 -.2 .4 -.19 .57 .01 .17 .06 .3 .25 .43l3.59 2.51c.15 .11 .27 .11 .43 .05 .16 -.06 .34 -.2 .47 -.39 .13 -.19 .2 -.41 .2 -.57 0 -.17 -.04 -.27 -.21 -.39L6.94 12.7c-.12 -.08 -.22 -.11 -.32 -.11zM3.95 14.66c-1.14 .02 -2.13 .45 -2.7 1.28 -.79 1.16 -.56 2.8 .45 4.23 -.09 .22 -.13 .46 -.13 .71 0 1.09 .89 1.98 1.98 1.98 .4 0 .78 -.12 1.1 -.33 2.03 .87 4.13 .6 5.08 -.79 .88 -1.28 .51 -3.14 -.77 -4.66l-2.96 -2.06c-.66 -.24 -1.32 -.36 -1.93 -.36 -.04 0 -.07 0 -.11 0zm-.4 5.12c.62 0 1.11 .49 1.11 1.11 0 .62 -.49 1.11 -1.11 1.11 -.62 0 -1.11 -.49 -1.11 -1.11s.49 -1.11 1.11 -1.11z",
  "general": "M23.06 1.06l-3.91 .7L9.21 11.68c.15 .23 .25 .5 .25 .79 0 .27 -.08 .53 -.22 .75 -.24 -.08 -.49 -.12 -.75 -.12 -.74 0 -1.4 .32 -1.86 .83l-.43 -.43 .81 -.81c-.21 -.27 -.42 -.55 -.62 -.83l-.91 .91 -.62 -.62 1.02 -1.02c-.21 -.31 -.41 -.62 -.6 -.94l-1.91 1.91 2.73 2.73c-.08 .24 -.12 .49 -.12 .75 0 .36 .08 .7 .22 1.01l-3.38 3.38 -.68 -.68L.98 20.48l.68 .68 -.4 .4 1.28 1.28 .4 -.4 .68 .68 1.16 -1.16 -.68 -.68 3.38 -3.38c.31 .14 .65 .21 1.01 .21 .26 0 .52 -.04 .75 -.12l2.74 2.74L13.9 18.82c-.32 -.19 -.63 -.39 -.94 -.6l-1.02 1.02L11.32 18.62l.91 -.91c-.28 -.2 -.55 -.41 -.83 -.62l-.81 .81 -.43 -.43c.51 -.46 .83 -1.12 .83 -1.86 0 -.25 -.04 -.49 -.11 -.72 .22 -.14 .48 -.23 .76 -.23 .29 0 .55 .08 .77 .23L22.36 4.97l.7 -3.91zm-3.1 2.48l.62 .62 -8.99 8.98 -.62 -.62L19.95 3.54zM8.5 13.99c.9 0 1.62 .72 1.62 1.62 0 .9 -.72 1.62 -1.62 1.62 -.9 0 -1.62 -.72 -1.62 -1.62s.72 -1.62 1.62 -1.62z",
  "warden": "M11.69 .9v.01c-.85 1.81 -2.11 3.39 -3.64 4.83l1.77 -.18 -2.41 3.05 1.16 -.37 -1.58 2.57 .77 .46 -3.06 4.32 1.69 .01 -2.42 3.92 2.98 -.38 .56 1.5 3.11 -1.19L10.1 23.12h2.48l-.31 -3.2 1.79 .77 .48 -1.16 2.08 .98 2.64 -.97 -1.74 -3 -.58 -.11 .32 .81 .37 .93 -.93 -.36 -2.39 -.93V18.55l-.66 -.4 -3.25 -1.97 -1.01 1 -.85 .83 .1 -1.18 .1 -1.16 .85 .07 .43 -.43 .24 -.24 .29 .18 2.88 1.74v-1.4l.6 .23 2.05 .8 -.24 -.6 -.29 -.73 .77 .14 2.13 .39 -1.62 -1.83 -1.11 .66 -.31 .19 -.24 -.28 -.67 -.77 .01 .06 -.86 .15 -.28 -1.61 -.27 -1.55 1.03 1.19 1.46 1.68 2.06 -1.22c-1.16 -.92 -1.85 -1.59 -2.33 -2.29l.04 .59 .09 1.45 -.88 -1.16 -1.62 -2.13 -1.04 2.19 -.65 1.37 -.18 -1.5 -.16 -1.35 .77 -.09 .78 -1.64 .31 -.65 .43 .57 1.17 1.54 -.04 -.54 -.04 -.67 .63 .23L16.02 8.81l-1.22 -1.65 -2.62 -1.35 -.42 .95 -.45 1.03 -.36 -1.06 -.35 -1.03 .8 -.27 .17 -.4 .19 -.43 .41 .22 2.31 1.2 .77 -.26c-2.04 -1.61 -3.03 -3.23 -3.57 -4.86z",
  "magister": "M7.02 4.01c-.06 0 -.12 0 -.17 0 -1.59 .04 -3.54 .5 -5.96 1.58V17.01c2.85 -1.35 5 -1.74 6.76 -1.55 1.57 .17 2.8 .78 3.92 1.46v-11.39c-1.09 -.83 -2.35 -1.41 -4.03 -1.5 -.17 -.01 -.33 -.01 -.51 -.01zm9.94 0c-.17 0 -.34 0 -.51 .01 -1.68 .09 -2.94 .67 -4.03 1.5v11.39c1.12 -.68 2.35 -1.3 3.92 -1.46 1.76 -.19 3.91 .2 6.76 1.55V5.6c-2.43 -1.08 -4.38 -1.54 -5.96 -1.58 -.06 0 -.12 0 -.17 0zm.27 12.27c-.05 0 -.1 0 -.15 0 -.23 0 -.44 .02 -.65 .04 -1.59 .17 -2.79 .84 -4.01 1.61v.01c-.31 -.09 -.61 -.11 -.91 -.05 -1.2 -.76 -2.39 -1.42 -3.96 -1.58 -.26 -.03 -.54 -.04 -.82 -.04 -1.5 .01 -3.37 .46 -5.84 1.68v1.99c2.85 -1.35 5 -1.74 6.76 -1.55 .87 .09 1.63 .32 2.33 .62 -.22 .28 -.44 .62 -.65 1.02h5.49c-.28 -.39 -.55 -.72 -.83 -1.01 .7 -.3 1.47 -.54 2.35 -.63 1.76 -.19 3.91 .2 6.76 1.55v-1.99c-2.49 -1.23 -4.36 -1.68 -5.87 -1.69z",
  "architect": "M21.97 1.01c-.19 0 -.42 .03 -.67 .11 -.04 .02 -3.44 1.59 -6.86 3.3 -1.72 .86 -3.44 1.75 -4.72 2.49 -.64 .37 -1.17 .7 -1.52 .96 -.18 .13 -.31 .24 -.38 .32 -.02 .02 -.02 .03 -.03 .05 .04 .85 .75 2.11 1.5 3.11 .2 .26 .39 .51 .58 .73l.75 -.75 .05 -.03s.36 -.21 .8 -.36c.22 -.08 .46 -.14 .71 -.16 .25 -.01 .55 .02 .78 .25 .23 .23 .27 .53 .25 .78 -.01 .25 -.08 .49 -.16 .71 -.15 .44 -.36 .8 -.36 .8l-.03 .05 -.75 .75c.22 .18 .47 .38 .73 .58 1 .75 2.26 1.46 3.11 1.5 .01 -.01 .02 -.01 .05 -.03 .07 -.07 .19 -.21 .32 -.38 .26 -.35 .59 -.88 .96 -1.52 .74 -1.28 1.63 -3 2.49 -4.72 1.71 -3.42 3.28 -6.81 3.3 -6.86 .22 -.68 .09 -1.14 -.17 -1.41 -.17 -.17 -.41 -.28 -.74 -.28zM12.27 11.62c-.01 0 -.03 0 -.04 0 -.12 .01 -.31 .05 -.48 .11 -.31 .11 -.56 .24 -.62 .27l-1.77 1.77 .86 .86 1.78 -1.78c.03 -.06 .16 -.31 .27 -.62 .06 -.17 .1 -.36 .11 -.48 0 -.08 -.01 -.12 -.01 -.13 -.01 0 -.04 -.01 -.09 -.01zm.09 .01c.01 0 .01 0 0 0 -.01 -.01 0 0 0 0zm-3.61 2.75l-.46 .46 .86 .86 .46 -.46 -.86 -.86zm-1.65 .47L2.18 19.34l2.49 2.49 4.48 -4.93 -2.04 -2.04zM1.55 19.9l-.45 .41c-.06 .06 -.08 .11 -.09 .21 -.01 .1 .02 .25 .08 .43 .13 .35 .43 .78 .8 1.15 .36 .36 .8 .66 1.15 .8 .17 .07 .33 .09 .43 .08 .1 -.01 .16 -.03 .21 -.09l.41 -.45 -2.54 -2.54z",
  "quartermaster": "M6.03 5.42v6.93h13.36v-6.93h-13.36zm-5.24 .96c.81 2.21 2.55 3.77 4.45 4.4v-4.4H.79zm19.42 .58v4.16c1.01 -.43 2.01 -1.18 3.02 -2.22 -1.01 -1.06 -2 -1.65 -3.02 -1.94zm-10.61 6.21c-.57 1.81 -1.59 3.35 -2.84 4.71l12.09 0c-1.35 -1.36 -2.34 -2.91 -2.88 -4.71H9.61zM4.77 18.75v2.05h15.82V18.75H4.77z",
  "inventor": "M11.01 .88c-1.22 .11 -2.42 .4 -3.51 .88 .72 1.54 .67 3.13 -.32 3.86 -.98 .73 -2.53 .37 -3.8 -.74 -.76 .91 -1.38 1.94 -1.82 3.08 1.59 .58 2.65 1.77 2.48 2.98 -.17 1.21 -1.53 2.05 -3.22 2.16 .11 1.21 .42 2.38 .89 3.46 .83 -.38 1.68 -.52 2.4 -.42 .61 .09 1.12 .33 1.46 .78 .74 .99 .36 2.56 -.79 3.84 .91 .77 1.98 1.38 3.12 1.83 .58 -1.59 1.77 -2.65 2.98 -2.48 1.21 .17 2.05 1.53 2.16 3.22 1.22 -.11 2.42 -.4 3.51 -.88 -.74 -1.55 -.67 -3.17 .32 -3.91 .45 -.34 1.06 -.42 1.67 -.33 .71 .1 1.46 .48 2.14 1.07 .75 -.91 1.38 -1.95 1.82 -3.07 -1.59 -.58 -2.65 -1.76 -2.48 -2.98 .17 -1.21 1.53 -2.05 3.22 -2.16 -.11 -1.22 -.41 -2.37 -.89 -3.46 -1.53 .71 -3.12 .62 -3.86 -.36 -.74 -.98 -.34 -2.52 .78 -3.8 -.92 -.77 -1.98 -1.38 -3.12 -1.83 -.58 1.59 -1.77 2.66 -2.98 2.48 -1.21 -.17 -2.05 -1.53 -2.16 -3.22zm1.02 4.46c3.73 0 6.77 3.04 6.77 6.77 0 3.73 -3.04 6.77 -6.77 6.77 -3.73 0 -6.77 -3.04 -6.77 -6.77 0 -3.73 3.04 -6.77 6.77 -6.77zm0 .88c-3.26 0 -5.89 2.63 -5.89 5.89 0 3.26 2.63 5.89 5.89 5.89 3.26 0 5.89 -2.63 5.89 -5.89 0 -3.26 -2.63 -5.89 -5.89 -5.89zm0 .71c2.86 0 5.19 2.32 5.19 5.19 0 2.86 -2.32 5.19 -5.19 5.19s-5.19 -2.32 -5.19 -5.19c0 -2.86 2.32 -5.19 5.19 -5.19z",
  "spymaster": "M11.97 .9C8.16 .89 4.45 2.86 2.41 6.41c-3.04 5.27 -1.24 12 4.03 15.04 5.27 3.04 12 1.24 15.04 -4.03 3.04 -5.27 1.24 -11.99 -4.03 -15.04 -1.73 -1 -3.62 -1.48 -5.48 -1.48zm3.39 4.9c1.12 0 2.23 .28 3.24 .87 3.4 1.96 4.39 6.64 2.2 10.43C18.6 20.88 14.05 22.37 10.65 20.41c-3.4 -1.96 -4.38 -6.64 -2.19 -10.44 1.54 -2.67 4.25 -4.19 6.9 -4.18zm3.27 1.99c.64 1.05 .89 2.42 .73 3.88 -.31 -.57 -.77 -1.05 -1.36 -1.39 -1.88 -1.08 -4.39 -.26 -5.6 1.83 -1.21 2.09 -.67 4.68 1.21 5.76 .49 .28 1.03 .44 1.58 .47 -1.71 1.06 -3.61 1.29 -5.11 .42 -.09 -.05 -.18 -.11 -.27 -.17 .38 .4 .81 .75 1.31 1.04 3.01 1.74 7.02 .42 8.96 -2.94 1.83 -3.17 1.16 -7.01 -1.44 -8.9zm-2.49 2.91c.48 .01 .96 .13 1.4 .38 1.49 .86 1.92 2.88 .96 4.54 -.96 1.66 -2.93 2.31 -4.42 1.45 -1.29 -.74 -1.78 -2.37 -1.26 -3.87 .2 .8 .92 1.39 1.78 1.39 1.01 0 1.83 -.83 1.83 -1.83 0 -.91 -.67 -1.67 -1.54 -1.81 .38 -.16 .77 -.24 1.16 -.25 .03 0 .06 0 .1 0z"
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

/* ---- the PF2e action symbols, from the system's own font: 1, 2 and 3 draw them ---- */
export const costMark = (costs) => (costs.length < 2 ? `${costs[0]}` : `${costs[0]}${costs.length > 2 ? "\u2013" : "/"}${costs.at(-1)}`);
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
const plain = new Map();
export function plainText(html) {
  const key = String(html ?? "");
  if (!plain.has(key)) {
    const d = document.createElement("template");
    d.innerHTML = key;
    if (plain.size > 600) plain.clear();
    plain.set(key, d.content.textContent.trim());
  }
  return plain.get(key);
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
