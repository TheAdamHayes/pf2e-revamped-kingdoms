/* ------------------------------------------------------------------ */
/* The writing nobody can read yet: every research page that hasn't     */
/* been reached shows its name in made-up letters, with a mark of its   */
/* own and a ring drawn round it by hand. The same page always gets the */
/* same letters, because they're worked out from its id.                */
/* ------------------------------------------------------------------ */
const ABC = ["M5 0V14M5 4L9 1", "M1 1V13M1 3C9 1 9 8 1 8", "M8 1C0 1 0 13 8 13M4 7H9", "M5 0V14M1 5L5 1L9 5", "M1 1H9M5 1V14M2 10H8", "M2 0V14M2 7L9 1M5 5L9 13", "M5 3A3.5 3.5 0 1 0 5.1 3M5 10V14", "M1 14L5 1L9 14M5 6V14", "M2 1C10 4 0 9 8 13M1 7H9", "M1 2L9 12M9 2L1 12M5 0V3", "M2 0V10C2 15 8 15 8 10V4", "M5 0V14M1 3H9M2 11L8 8", "M8 0V14M8 2C0 3 0 8 8 7", "M1 4C3 0 7 0 9 4M5 2V14M2 14H8", "M5 1L9 7L5 13L1 7Z", "M2 0V14M8 0V14M2 5L8 9", "M5 14V6M5 6L1 1M5 6L9 1M2 9H8", "M1 1C9 1 9 7 4 7C9 7 9 14 1 13", "M5 0V9M1 9H9M1 9V14M9 9V14", "M3 14C3 4 7 10 7 0M1 4H5M5 10H9", "M5 7A2 2 0 1 0 5.1 7M5 0V5M5 11V14M0 9H3M7 9H10", "M1 1V8H9V1M5 8V14"];
const TAIL = ["M20 30C16 36 24 36 20 42", "M12 31H28M20 31V39", "M20 29V41M15 37H25", "M14 32C17 38 23 38 26 32", "M20 31A3 3 0 1 0 20.1 31M20 37V42", "M13 31L20 40L27 31", "M10 34H30M14 38H26", "M20 29V36M16 40L20 36L24 40"];
const HEAD = ["M20 2V10", "M15 3L20 9L25 3", "M20 2A3 3 0 1 0 20.1 2", "M14 7C17 1 23 1 26 7", "M12 5H28", "M17 3V7M23 3V7", "M20 1L24 5L20 9L16 5Z"];

function seeded(text) {
  let h = 1779033703 ^ text.length;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 3432918353), (h = (h << 13) | (h >>> 19));
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const num = (n) => String(Math.round(n * 10) / 10);
/** Moves (and optionally mirrors) a letter. Every letter uses capitals only. */
function move(d, dx, dy, flip = false) {
  const X = (v) => num((flip ? 10 - v : v) + dx);
  return d.replace(/([MLHVCAZ])([^MLHVCAZ]*)/g, (_, c, rest) => {
    const v = (rest.match(/-?[\d.]+/g) ?? []).map(Number);
    if (c === "Z") return c;
    if (c === "H") return c + X(v[0]);
    if (c === "V") return c + num(v[0] + dy);
    if (c === "A") return `A${v.slice(0, 4).join(" ")} ${flip ? 1 - v[4] : v[4]} ${X(v[5])} ${num(v[6] + dy)}`;
    return c + v.map((n, i) => (i % 2 ? num(n + dy) : X(n))).join(" ");
  });
}

/** Lines of script: words as long as the real ones, wrapped to a width. */
function lines(rnd, words, wrap, lead = 22, step = 13) {
  let d = "";
  let x = 0;
  let y = 0;
  let wide = 0;
  for (const n of words) {
    if (x && x + n * step > wrap) {
      x = 0;
      y += lead;
    }
    for (let k = 0; k < n; k++) {
      d += move(ABC[Math.floor(rnd() * ABC.length)], x, y + rnd() * 2 - 1);
      x += step;
    }
    wide = Math.max(wide, x);
    x += step * 0.8;
  }
  return { d, w: Math.round(wide), h: y + 16 };
}

function ring(rnd) {
  let d = "";
  for (let turn = 0; turn < 2; turn++) {
    const from = rnd() * 360;
    const a = rnd() * 6.3;
    const b = rnd() * 6.3;
    for (let k = 0; k <= 346; k += 7) {
      const t = ((from + k) * Math.PI) / 180;
      const r = 38 + 2.6 * Math.sin(2 * t + a) + 1.7 * Math.sin(5 * t + b) + k * 0.008 * (turn ? 1 : -1);
      d += `${k ? "L" : "M"}${num(48 + r * Math.cos(t))} ${num(47 + r * Math.sin(t))}`;
    }
  }
  return d;
}

const made = new Map();
/** rd/rb: the name and its viewBox. rt/rv/rh: the description. */
export function runesFor(id, text = "") {
  const key = `${id}|${text}`;
  if (made.has(key)) return made.get(key);
  const rnd = seeded(String(id));
  const name = lines(rnd, [5 + Math.floor(rnd() * 3)], 1e6);
  const words = text.split(/\s+/).filter(Boolean).slice(0, 44).map((w) => Math.min(9, w.length));
  const body = lines(rnd, words.length ? words : [4, 6, 3], 262, 24, 11.5);
  const a = ABC[Math.floor(rnd() * ABC.length)];
  const sig = move(a, 8.5, 14) + move(a, 21.5, 14, true) + HEAD[Math.floor(rnd() * HEAD.length)] + TAIL[Math.floor(rnd() * TAIL.length)] + (rnd() < 0.5 ? "M20 10V29" : "M10 21H30");
  const out = { rd: name.d, rb: `-3 -2 ${name.w + 6} 18`, rw: name.w, sig, loop: ring(rnd), rt: body.d, rv: `0 -2 266 ${body.h + 4}`, rh: body.h * 0.94 };
  if (made.size > 400) made.clear();
  made.set(key, out);
  return out;
}
