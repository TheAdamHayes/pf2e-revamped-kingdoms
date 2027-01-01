/* A faction has moved in: bunting, a banner unrolling, and a bit of
   confetti, over whatever anyone is looking at. Click to carry on. */
import { getFactions } from "../data.js";
import { View } from "./view.js";
import { crestOf, fitSize } from "./shared.js";
import { JOINED } from "./templates/joined.js";

const COLOURS = { settlers: ["#4FAE6E", "#F2F0E6", "#2F8A52"], woodsmen: ["#3F9A5B", "#F2F0E6", "#E3BF4A"], merchants: ["#E9C94F", "#5B3A68", "#F2F0E6"] };
/** The same number every time for the same scrap, so a redraw doesn't
 *  move the confetti about. */
const chance = (i, n) => Math.abs(Math.sin(i * 127.1 + n * 311.7) * 43758.5453) % 1;

class JoinedView extends View {
  static markup = `<div data-screen style="position:relative;width:1440px;height:1060px">${JOINED}</div>`;
  vals() {
    const f = this.faction;
    const key = Object.keys(COLOURS).find((k) => f.id === k || f.name.toLowerCase().includes(k));
    const c = COLOURS[key] ?? ["#8A1C1C", "#F2F0E6", "#c9a24e"];
    return {
      joinOpen: true,
      joinShut: () => this.close(),
      join: {
        ...crestOf(f),
        size: fitSize(f.name, 440, 62, 30),
        label: `${f.name} have joined your kingdom!`,
        c0: c[0],
        c1: c[1],
        c2: c[2],
        bits: Array.from({ length: 64 }, (_, i) => ({ key: i, l: Math.round(chance(i, 1) * 1440), w: 9 + Math.round(chance(i, 2) * 9), h: 14 + Math.round(chance(i, 3) * 12), c: c[i % 3], t: 3.4 + chance(i, 4) * 2.4, d: chance(i, 5) * 1.6, x: Math.round(chance(i, 6) * 220 - 110), r: Math.round(chance(i, 7) * 900 - 450) }))
      }
    };
  }
  close() {
    this.box.remove();
    removeEventListener("keydown", this.onKey, true);
    open = null;
    const next = waiting.shift();
    if (next) showJoined(next);
    else Hooks.callAll("rkJoinedShut", this.faction.id);
  }
}

let open = null;
const waiting = [];
export const joinedOpen = () => !!open;

export function showJoined(id) {
  if (open) return void waiting.push(id);
  const faction = getFactions().find((f) => f.id === id);
  if (!faction) return;
  const v = (open = new JoinedView());
  v.faction = faction;
  v.box = document.createElement("div");
  v.box.className = "rk-over";
  const stage = document.createElement("div");
  stage.className = "rk-stage";
  v.box.append(stage);
  document.body.append(v.box);
  const fit = () => {
    const z = Math.max(innerWidth / 1440, innerHeight / 1060);
    const s = Math.min(innerWidth / 1440, innerHeight / 1060);
    // cover the screen with the backdrop, but keep the banner itself whole
    const use = Math.min(z, s * 1.15);
    stage.style.transform = `translate(${(innerWidth - 1440 * use) / 2}px,0) scale(${use})`;
  };
  fit();
  v.onKey = (e) => {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    v.close();
  };
  addEventListener("keydown", v.onKey, true);
  v.mount(stage);
}
