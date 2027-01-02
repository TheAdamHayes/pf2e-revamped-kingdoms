/* The Kingdom window: one stage, 1440 wide, that the three stages of a
   turn take it in turns to fill. */
import { MODULE_ID, getActiveEventId, getDecideState, getEvents, getKingdomName, getLastTurnReport, getTransformations } from "../data.js";
import { holderOf, liveRules, reduceDecide, shortRole } from "../decide.js";
import { request } from "../ops.js";
import { tierOf } from "../factions.js";
import { reportWaiting } from "../turn-report.js";
import { View } from "./view.js";
import { readKingdom } from "./live.js";
import { bg, fitSize, gemFor, IMG, personOf, plainText, sign, termText, tint } from "./shared.js";
import { HEADER, RINGS, TIP } from "./templates/frame.js";
import { DECIDE, JOBS, TRAY } from "./templates/decide.js";
import { START } from "./templates/start.js";
import { kingdomTutorial } from "./tutorial-part.js";
import { DISTRICTS, FACTIONS, REPORT, RESEARCH, TREASURY } from "./templates/panes.js";
import { ORDER, RESOLVE } from "./templates/resolve.js";
import { EVENT, PICKER, WAIT } from "./templates/event.js";
import { POP } from "./templates/pop.js";
import { decideVals, petitionVals } from "./decide-part.js";
import { districtVals, factionVals, reportVals, researchVals, treasuryVals } from "./panes-part.js";
import { orderVals, resolveVals } from "./resolve-part.js";
import { eventVals, pickerVals } from "./event-part.js";

const lit = (on) => (on ? "2px solid #E8B651" : "2px solid rgba(156,124,56,0.45)");
const NOTHING = { sheets: [], cards: [], groups: [], others: [], rings: [] };

export class KingdomView extends View {
  static markup = `<div data-screen onClick="{{closeTip}}" style="position:relative;width:1440px;height:1060px;box-sizing:border-box;background:#1A1C1E;font-weight:500;color:#1A1C1E;display:flex;flex-direction:column;overflow:hidden">${HEADER}${START}${DECIDE}${JOBS}${TRAY}${ORDER}${RESOLVE}${EVENT}${PICKER}${WAIT}${FACTIONS}${DISTRICTS}${RESEARCH}${TREASURY}${REPORT}${RINGS}${POP}${TIP}</div>`;

  tab = "decide";
  pending = [];
  whispers = new Map();
  state = {
    pane: "", open: null, look: null, drag: 0, browsing: false,
    view: null, inviting: false, lot: null, node: null, holding: false, fresh: null, rpEdit: false,
    tray: false, pin: false, read: null, tip: null, pinned: false, written: false,
    heldCard: null, sel: [], spend: null, adj: null, fx: null, taxPick: {}, war: null, sent: [], peek: -1,
    evPick: null, evOver: null, evCard: null, rolling: false, whisper: "", pop: null, horn: "", called: false, starting: false, naming: false, kname: "", hands: null
  };

  /** @param hooks { decide(op), toMap(job, entry), config(section), endTurn(), turnClick(), pull(tab) } */
  constructor(hooks) {
    super();
    this.hooks = hooks;
  }

  /* ---------------- choosing jobs and actions ---------------- */

  /** The saved picks, with this person's own unsaved clicks on top, so
   *  the screen answers straight away. */
  decideNow() {
    const rules = liveRules();
    let state = getDecideState();
    this.pending = this.pending.filter((op) => !(state.ops ?? []).includes(op.id) && Date.now() - op.at < 8000);
    for (const op of this.pending) state = reduceDecide(state, op, rules) ?? state;
    return state;
  }

  async decideOp(op) {
    const full = { ...op, user: game.user.id, id: foundry.utils.randomID(), at: Date.now() };
    if (!reduceDecide(this.decideNow(), full, liveRules())) return false;
    this.pending.push(full);
    this.redraw();
    const sent = await this.hooks.decide(full);
    if (!sent) this.rejected(full.id);
    return sent;
  }
  rejected(id) {
    this.pending = this.pending.filter((op) => op.id !== id);
    this.redraw();
  }

  openRole(id) {
    this.setState({ open: id, look: null, tip: null, pinned: false });
  }
  takeJob(id) {
    this.openRole(id);
    if (game.user.isGM) this.setState({ browsing: true });
    else this.decideOp({ type: "take", domainId: id });
  }
  nextRole(L, from) {
    const next = L.domains.find((d) => d.id !== from && L.seat(d.id).user && !L.seat(d.id).sealed);
    if (next) this.openRole(next.id);
  }

  /* ---------------- getting about ---------------- */

  goTab(tab, everyone = false) {
    this.tab = tab;
    this.setState({ starting: false, pane: this.state.pane === "t" ? "t" : "", tip: null, pinned: false, peek: -1 });
    if (everyone && game.user.isGM) this.hooks.pull?.(tab, true);
  }
  toMap(job, entry) {
    this.hooks.toMap(job, entry);
  }
  openEditor(section) {
    this.hooks.config(section);
  }
  plain = plainText;
  transformations = getTransformations;

  sendWhisper({ text = "", typing = false }) {
    const now = this.whispers.get(game.user.id) ?? {};
    if (!text && !!now.typing === typing) return;
    const w = { from: game.user.id, text, typing: text ? false : typing, event: getActiveEventId() };
    this.hearWhisper(w);
    game.socket.emit(`module.${MODULE_ID}`, { action: "whisper", whisper: w });
  }
  hearWhisper(w) {
    if (w.event !== getActiveEventId()) return;
    const was = this.whispers.get(w.from);
    this.whispers.set(w.from, w.text ? w : { ...was, ...w, text: was?.text ?? "" });
    this.redraw();
  }

  /* ---------------- ending the turn ---------------- */

  /** Asks once if anyone hasn't finished picking. */
  startResolving(L) {
    const waiting = L.domains.filter((d) => L.seat(d.id).user && !L.seat(d.id).sealed && L.seat(d.id).picks.length);
    const run = () => request("resolve.start");
    if (!waiting.length) return run();
    this.setState({
      pop: {
        title: "Still choosing",
        people: L.domains
          .filter((d) => L.seat(d.id).user)
          .map((d) => ({ key: d.id, done: L.seat(d.id).sealed, todo: !L.seat(d.id).sealed, gem: gemFor(d.name), name: holderOf(L.seat(d.id))?.name ?? shortRole(d.name) })),
        lines: [],
        noWord: "Wait for them",
        yesWord: "Resolve anyway",
        run
      }
    });
  }
  endTurn() {
    this.hooks.endTurn();
  }

  /* ---------------- tooltips ---------------- */

  /** Above the word, or below it when it's too near the top. */
  #spot(el) {
    const w = el.getBoundingClientRect();
    const box = el.closest("[data-screen]").getBoundingClientRect();
    const z = box.width / 1440;
    const mid = (w.left + w.width / 2 - box.left) / z;
    const x = Math.min(1440 - 292, Math.max(12, mid - 140));
    const low = (w.top - box.top) / z < 150;
    return { tipX: Math.round(x), tipT: low ? `${Math.round((w.bottom - box.top) / z + 11)}px` : "auto", tipB: low ? "auto" : `${Math.round((box.bottom - w.top) / z + 11)}px`, tipP: Math.round(mid - x - 12), arT: low ? "-12px" : "auto", arB: low ? "auto" : "-12px", arR: low ? "rotate(180deg)" : "none" };
  }
  mounted() {
    const at = (e) => e.target.closest?.("[data-tip]");
    this.root.addEventListener("mouseover", (e) => {
      const el = at(e);
      if (el && !this.state.pinned && this.tipEl !== el) {
        this.tipEl = el;
        this.setState({ tip: el.dataset.tip, ...this.#spot(el) });
      }
    });
    this.root.addEventListener("mouseout", (e) => {
      if (!this.tipEl || this.state.pinned || this.tipEl.contains(e.relatedTarget)) return;
      this.tipEl = null;
      this.setState({ tip: null });
    });
    this.root.addEventListener("click", (e) => {
      const el = at(e);
      if (!el?.classList.contains("term")) return;
      e.stopPropagation();
      const shut = this.state.pinned && this.tipEl === el;
      this.tipEl = shut ? null : el;
      this.setState(shut ? { tip: null, pinned: false } : { tip: el.dataset.tip, pinned: true, ...this.#spot(el) });
    }, true);
  }

  blow() {
    if (this.state.called) return;
    this.hooks.pull(this.tab);
    this.setState({ horn: "toot", called: true });
    setTimeout(() => this.setState({ horn: "", called: false }), 2600);
  }

  /* ---------------- everything the markup asks for ---------------- */

  vals() {
    const S = this.state;
    const L = (this.L = readKingdom(this.decideNow()));
    const event = getEvents().find((e) => e.id === getActiveEventId());
    const evKey = event ? event.id : "";
    if (this.evKey !== evKey) {
      this.evKey = evKey;
      this.whispers.clear();
      Object.assign(S, { evPick: null, evOver: null, evCard: null, whisper: "" });
    }
    // the turn report takes down whatever else was hanging
    if (S.pane && S.pane !== "t" && reportWaiting(getLastTurnReport())) Object.assign(S, { pane: "", holding: false });
    const pane = (p) => () => this.setState({ pane: S.pane === p ? "" : p, tip: null, pinned: false, inviting: false, holding: false });
    const start = S.starting && L.isGM;
    const is = {
      start,
      decide: this.tab === "decide",
      order: this.tab === "resolve" && !L.resolve.resolving,
      resolve: this.tab === "resolve" && L.resolve.resolving && L.resolve.entries.length > 0,
      event: this.tab === "event" && !!event,
      picker: this.tab === "event" && !event && L.isGM,
      wait: this.tab === "event" && !event && !L.isGM
    };
    if (start) for (const k of Object.keys(is)) is[k] = k === "start";
    const v = { ...NOTHING, is, isGM: L.isGM, turn: L.turn };

    // the three stages, and what hangs over them
    if (is.decide) Object.assign(v, decideVals(this, L));
    Object.assign(v, petitionVals(this, L));
    if (is.order) Object.assign(v, orderVals(this, L), { startResolving: () => this.startResolving(L) });
    if (is.resolve) Object.assign(v, resolveVals(this, L));
    if (is.event) Object.assign(v, eventVals(this, L), { endTurn: () => this.endTurn() });
    if (is.picker) Object.assign(v, pickerVals(this, L));
    Object.assign(v, factionVals(this, L), districtVals(this, L), researchVals(this, L), treasuryVals(this, L), reportVals(this, L));

    // the scrap of parchment on the chest: what's planned while deciding,
    // and what the last thing did while resolving
    const kw = L.kingdom.kw;
    const where = `${this.tab}|${L.resolve.step}|${evKey}`;
    if (this.kwWas?.where !== where) this.kwWas = { where, kw };
    const mark = is.decide ? v.planTotal : this.tab === "decide" ? 0 : kw - this.kwWas.kw;
    const height = (f) => `${50 - (Math.max(-3, Math.min(3, f.happiness ?? 0)) / 3) * 36}%`;
    const mains = L.present.filter((f) => tierOf(f).id === "main");
    const tab = (k) => {
      const on = this.tab === k;
      return { cur: on ? "step" : "false", col: on ? "#F4E9C0" : "#a39f8c", bg: on ? "#5a5a4c" : "#2b2c27", go: () => this.goTab(k) };
    };
    const name = getKingdomName();
    const pop = S.pop;
    return {
      ...v,
      kingdomName: name,
      nameSize: fitSize(name, 620, 64, 30),
      headerArt: bg(`${IMG}v10_34.jpg`),
      crests: mains.map((f, i) => ({ ...L.crests.get(f.id), left: ((i + 0.5) / mains.length) * 100, top: height(f) })),
      kw: String(kw).replace("-", "\u2212"),
      kwSize: String(kw).length > 3 ? 36 : String(kw).length > 2 ? 46 : 56,
      perTurn: sign(L.perTurn),
      hasMark: !!mark && S.pane !== "t",
      mark: sign(mark || 0),
      markColor: tint(mark || 0),
      tab: { decide: tab("decide"), resolve: tab("resolve"), event: tab("event") },
      turnClick: () => this.hooks.turnClick(),
      toggleFac: pane("f"),
      toggleDist: pane("d"),
      toggleRes: pane("r"),
      toggleKw: (e) => {
        e.stopPropagation();
        pane("k")();
      },
      repBd: lit(S.pane === "f"),
      distBd: lit(S.pane === "d"),
      resBd: lit(S.pane === "r"),
      shut: () => this.setState({ pane: "", holding: false }),
      config: () => this.hooks.config(),
      blow: (e) => {
        e.stopPropagation();
        this.blow();
      },
      horn: S.horn,
      called: S.called,
      callers: game.users
        .filter((u) => u.active && !u.isGM)
        .map((u, i) => {
          const p = personOf(u.id);
          return { key: u.id, n: p.name, d: i * 70, art: bg(p.art) };
        }),
      tipOpen: !!S.tip,
      tipX: S.tipX,
      tipT: S.tipT,
      tipB: S.tipB,
      tipP: S.tipP,
      arT: S.arT,
      arB: S.arB,
      arR: S.arR,
      tipName: S.tip,
      tipText: termText(S.tip),
      keepTip: (e) => e.stopPropagation(),
      closeTip: () => {
        if (S.pinned) {
          this.tipEl = null;
          this.setState({ tip: null, pinned: false });
        }
        if (S.pin) this.setState({ pin: false, tray: false });
      },
      pop: pop && {
        ...pop,
        no: () => this.setState({ pop: null }),
        yes: () => {
          this.setState({ pop: null });
          pop.run();
        }
      },
      ...kingdomTutorial.vals(this, L, v)
    };
  }
}
