/* Other pictures for a district: the Forge of Empires wiki's buildings,
   then the ones that come with the module. A wiki picture is only looked at
   until the district is saved; then it's copied into the world's own files. */
import { MODULE_ID } from "../data.js";

const WIKI = "https://forgeofempires.fandom.com/api.php";
const isWiki = (src) => /^https:\/\/static\.wikia\.nocookie\.net\/forgeofempires\//.test(src ?? "");

/** What to look for when a district's own name isn't a Forge of Empires building. */
const LIKE = [
  [/hous|home|resid|settle|dwell|cottage/, ["house", "cottage", "villa", "chalet"]],
  [/farm|agrar|stead|crop|field|food|granar/, ["farm", "granary", "orchard", "stable"]],
  [/butcher|meat|tanner/, ["butcher", "tannery", "farm"]],
  [/brew|inn\b|tavern|beer|ale\b|wine/, ["tavern", "brewery", "vineyard"]],
  [/store|shop|market|merchant|trade|bazaar|depot|guild/, ["market", "bazaar", "trading post", "merchant"]],
  [/bank|treasur|mint|coin|vault/, ["bank", "treasury", "counting house"]],
  [/forge|smith|weapon|bulwark|armou?r|foundry/, ["blacksmith", "forge", "foundry"]],
  [/train|barrack|militia|guard|garrison|soldier|army/, ["barracks", "training camp", "archery range"]],
  [/fort|castle|keep|wall|citadel/, ["castle", "fortress", "citadel"]],
  [/ranger|waystation|scout|watch|tower|lookout/, ["watchtower", "tower", "hunter"]],
  [/hunt|lodge|trap/, ["hunter", "cabin", "lodge"]],
  [/menager|zoo|beast|animal|stable/, ["zoo", "stable", "menagerie"]],
  [/librar|school|academ|universit|archive|magist|arcan|study|research/, ["library", "school", "academy", "observatory"]],
  [/map|cartograph|explor|survey/, ["cartographer", "observatory", "explorer"]],
  [/temple|parish|church|shrine|chapel|monast|faith|holy/, ["church", "monastery", "temple", "chapel"]],
  [/mill|wood|lumber|timber|saw/, ["lumbermill", "sawmill", "mill", "carpenter"]],
  [/mine|quarr|stone|mason|ore\b/, ["quarry", "mine", "stone mason"]],
  [/dock|port|harbou?r|jetty|ship|fish/, ["harbor", "fishing", "lighthouse", "boathouse"]],
  [/obelisk|mileston|monument|statue|memorial/, ["obelisk", "monument", "statue"]],
  [/decor|garden|park|fountain/, ["garden", "fountain", "statue"]],
  [/theat|festiv|arena|entertain|circus/, ["theater", "amphitheater", "fair"]],
  [/hospital|heal|apothec|herb|alchem/, ["alchemist", "doctor", "herb"]],
  [/town hall|civic|court|council|palace/, ["town hall", "palace", "courthouse"]]
];
const DULL = new Set(["the", "a", "an", "of", "and", "build", "district", "network", "new", "copy", "tier", "grounds", "untitled", "name"]);
// a village has no use for a space dock
const LATER = /Progressive Era|Modern Era|Postmodern|Contemporary|Tomorrow Era|Future|Arctic|Oceanic|Virtual|Space Age/;

/** Searches for a district, best guess first. */
export function wordsFor({ name = "", traits = [] }) {
  const said = name.toLowerCase().replace(/[^a-z' ]+/g, " ").split(/\s+/).filter((w) => w.length > 2 && !DULL.has(w));
  const hits = (text) => LIKE.filter(([find]) => find.test(text)).flatMap(([, words]) => words);
  const list = [...(said.length ? [said.join(" ")] : []), ...hits(said.join(" "))];
  if (list.length < 3) list.push(...hits(traits.join(" ").toLowerCase()));
  if (list.length < 3) list.push(...said, "house", "shop", "villa");
  return [...new Set(list)].slice(0, 5);
}

const asked = new Map();
/** The wiki's buildings for one search: [{ name, src, late, hit }], where
 *  hit means the word is in the building's own name. */
function ask(text) {
  const key = text.trim().toLowerCase();
  if (!asked.has(key)) {
    const q = new URLSearchParams({ format: "json", origin: "*", action: "query", generator: "search", gsrnamespace: "0", gsrlimit: "40", gsrsearch: key, prop: "pageimages|categories", piprop: "original|name", pilimit: "40", cllimit: "500" });
    const stem = key.split(" ").pop().slice(0, 5);
    const run = fetch(`${WIKI}?${q}`, { credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout?.(12000) })
      .then((r) => r.json())
      .then((data) =>
        Object.values(data.query?.pages ?? {})
          .sort((a, b) => a.index - b.index)
          .map((p) => ({ name: p.title, src: p.original?.source, w: p.original?.width ?? 0, h: p.original?.height ?? 1, kinds: (p.categories ?? []).map((c) => c.title).join("|") }))
          .filter((p) => isWiki(p.src) && p.w >= 90 && p.w <= 760 && p.w / p.h > 0.35 && p.w / p.h < 2.8)
          .filter((p) => /Buildings|Decorations|Building Sets/.test(p.kinds) && !/\/|Event\b|Buildings$|Kit$|Fragments|Path$|Chains$|Festival$|^Version|^Changelog/.test(p.name))
          .map((p) => ({ name: p.name, src: p.src, late: LATER.test(p.kinds), hit: p.name.toLowerCase().includes(stem) }))
      );
    run.catch(() => asked.delete(key));
    asked.set(key, run);
  }
  return asked.get(key);
}

let ours = null;
/** The building pictures that come with the module. */
function own() {
  const Picker = foundry.applications.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
  ours ??= Promise.resolve()
    .then(() => Picker.browse("data", `modules/${MODULE_ID}/images/buildings`))
    .then((r) => r.files.map((src) => ({ src, name: decodeURIComponent(src.split("/").pop()).replace(/\.\w+$/, "").replace(/^Buildings - /, "").replace(/_/g, " ") })))
    .catch(() => []);
  return ours;
}

/** Everything worth showing. typed is what the GM searched for, if anything. */
export async function alternates(district, typed = "") {
  const words = typed.trim() ? [typed.trim()] : wordsFor(district);
  const [found, mine] = await Promise.all([Promise.allSettled(words.map(ask)), own()]);
  const lists = found.filter((f) => f.status === "fulfilled").map((f) => f.value);
  const seen = new Set();
  const fresh = (p) => p && !seen.has(p.src) && seen.add(p.src);
  // one from each search in turn, so no single word takes the whole shelf
  const mixed = [];
  for (let i = 0; i < 40; i++) for (const l of lists) if (fresh(l[i])) mixed.push(l[i]);
  const rank = (p) => (p.hit ? 0 : 1) + (p.late ? 2 : 0);
  const wiki = mixed.filter((p) => typed.trim() || !p.late).sort((a, b) => rank(a) - rank(b)).slice(0, 60);
  const like = new RegExp(words.join("|").replace(/[^\w| ]/g, "").split(/[| ]+/).filter((w) => w.length > 2).join("|") || "$^", "i");
  const near = mine.filter((p) => like.test(p.name));
  return [...wiki, ...(typed.trim() ? near : [...near, ...mine.filter((p) => !near.includes(p))])];
}

/* ---- looking at a wiki picture, and keeping it ---- */
const looked = new Map();
const blobs = new Map();
/** The address to draw a picture from while it isn't saved yet. */
export const seen = (src) => looked.get(src) ?? src;
/** The wiki only shows its pictures on other sites when it isn't told which. */
export async function fetchPicture(src) {
  if (!isWiki(src) || looked.has(src)) return seen(src);
  const r = await fetch(src, { credentials: "omit", referrerPolicy: "no-referrer" });
  if (!r.ok) throw new Error(`the wiki answered ${r.status}`);
  const blob = await r.blob();
  blobs.set(src, blob);
  looked.set(src, URL.createObjectURL(blob));
  return seen(src);
}

/** Copies a wiki picture into the world. Returns { path } or { why }. */
export async function keepPicture(src) {
  if (!isWiki(src)) return { path: src };
  try {
    await fetchPicture(src);
    const blob = blobs.get(src);
    const ext = { "image/webp": "webp", "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif" }[blob.type] ?? "png";
    const name = `${decodeURIComponent(src.match(/images\/\w\/\w+\/([^/]+?)\.\w+\//)?.[1] ?? "district").replace(/[^\w-]+/g, "_")}.${ext}`;
    const forge = globalThis.ForgeVTT?.usingTheForge;
    const source = forge ? "forgevtt" : "data";
    const folder = forge ? MODULE_ID : `worlds/${game.world.id}/districts`;
    const Picker = foundry.applications.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
    await Picker.createDirectory(source, folder).catch(() => {});
    const done = await Picker.upload(source, folder, new File([blob], name, { type: blob.type }), {}, { notify: false });
    return done?.path ? { path: done.path } : { why: "Foundry refused the upload" };
  } catch (err) {
    console.error("PF2e Revamped Kingdoms | Couldn't keep that picture", err);
    return { why: /failed to fetch/i.test(err?.message) ? "the wiki can't be reached" : err?.message || String(err) };
  }
}

/** How far to nudge a picture so the part you can see sits in the middle,
 *  as the district's offsetX and offsetY. */
export async function middleOf(src) {
  const none = { offsetX: 0, offsetY: 0 };
  try {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = await fetchPicture(src);
    await img.decode();
    const k = Math.min(1, 200 / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * k));
    const h = Math.max(1, Math.round(img.naturalHeight * k));
    const c = Object.assign(document.createElement("canvas"), { width: w, height: h });
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    const { data } = ctx.getImageData(0, 0, w, h);
    let [l, t, r, b] = [w, h, -1, -1];
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if (data[(y * w + x) * 4 + 3] > 40) {
          l = Math.min(l, x);
          r = Math.max(r, x);
          t = Math.min(t, y);
          b = Math.max(b, y);
        }
    if (r < 0) return none;
    const big = Math.max(w, h);
    const nudge = (v) => Math.round(v * 100) / 100 || 0;
    return { offsetX: nudge((w / 2 - (l + r + 1) / 2) / big), offsetY: nudge((h / 2 - (t + b + 1) / 2) / big) };
  } catch {
    return none;
  }
}
