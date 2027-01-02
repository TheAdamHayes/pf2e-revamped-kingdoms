/* Kingdom Configuration: one desk for each thing the GM can change.
   What's typed is kept as a draft until Save, even if the window is shut,
   and saving only writes the parts that were changed. */
import { alternates, fetchPicture, keepPicture, middleOf, seen } from "./alternates.js";
import { MODULE_ID, DEFAULT_DOMAINS, DEFAULT_EVENTS, DEFAULT_UNIVERSAL_ACTIONS, getBuildings, getDomains, getEvents, getFactions, getIgnoreGmKwCosts, getKingdomName, getPlacedBuildings, getTransformations, setBuildings, setDomains, setEvents, setFactions, setIgnoreGmKwCosts, setKingdomName, setTransformations, setUniversalActions } from "../data.js";
import { FACTION_TIERS, clampHappiness, ladderSteps, tierOf } from "../factions.js";
import { BALANCE_CHANGES, applyBalance } from "../balance-update.js";
import { contentCheck, systemTest } from "../health.js";
import { hasPatchToUndo, parsePatch, planPatch, savePlan, undoLastPatch } from "../patches.js";
import { askFactionPack } from "../faction-pack.js";
import { everythingChanged, focusOrOpen, kingdomWindow, openOrFocusKingdomApp, registerModuleWindow, unregisterModuleWindow } from "../kingdom.js";
import { View } from "./view.js";
import { StageApp } from "./stage-app.js";
import { EMBLEMS, bg, crestOf, emblem, gemFor, plainText, readEmblems, sign, tint } from "./shared.js";
import { clone, pickImage, row, tog } from "./config-kit.js";
import { eventDeskVals, eventRecord } from "./config-event.js";
import { Tree } from "./config-tree.js";
import { moreRows } from "./config-more.js";
import { CHEAD, DESKS, DISTRICTS, DOMAINS, DROP, EVENTS, FACTIONS, MORE, QUICK, TOOLS, TRANSFORMS, TREE } from "./templates/config.js";

const TABS = [["domains", "Domains"], ["events", "Events"], ["districts", "Districts"], ["transformations", "Transformations"], ["factions", "Factions"], ["research", "Research"], ["hidden", "Hidden Things"], ["tools", "GM Tools"]];
const SHELVES = {
  domains: { get: getDomains, set: setDomains, name: "name", blank: () => ({ name: "", portrait: "", remote: false, tags: [], note: "", researchLocked: false, abilities: [{ title: "", costs: [1], description: "" }] }) },
  events: { get: getEvents, set: setEvents, name: "title", blank: () => ({ title: "", body: "", art: "", type: "single" }) },
  districts: { get: getBuildings, set: setBuildings, name: "name", blank: () => ({ name: "", category: "General", traits: [], flags: [], cost: 1, buildTime: 1, prerequisitesText: "", requiresFactionId: null, invitesFactionId: null, kwPerTurn: 0, escalationPerCopy: 0, researchLocked: false, placementMode: "single", offsetX: 0, offsetY: 0, scale: null, tileImage: "", effect: "", charterRule: "" }) },
  transformations: { get: getTransformations, set: setTransformations, name: "name", blank: () => { const b = getBuildings()[0]?.id ?? null; return { name: "", fromBuildingId: b, toBuildingId: b, icon: "", kwCost: 1, turnTimeout: 1, researchLocked: false }; } },
  factions: { get: getFactions, set: setFactions, name: "name", blank: () => ({ name: "", portrait: "", present: false, tier: "minor", happiness: 0, effectHigh: "", effectLow: "", ladder: {}, ladderRule: "", agenda: "", rivalId: null, favour: null, tradeKw: 0, tradeActive: false, storyHighEventId: null, storyLowEventId: null }) }
};
/** Unsaved changes, kept until they're saved or Foundry is reloaded:
 *  section, then id, then { made, change }. */
const drafts = Object.fromEntries(Object.keys(SHELVES).map((k) => [k, new Map()]));
let lastTab = "domains";

const plainly = (w) => String(w ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
/** A list gets a box to search it once it's longer than this. */
const LONG = 8;

const nudge = (v, col = "#1A1C1E") => ({ n: v, col });

export class ConfigView extends View {
  static markup = `<div data-screen onClick="{{closeTip}}" style="position:relative;width:1440px;height:1060px;box-sizing:border-box;background:#1A1C1E;font-weight:500;color:#1A1C1E;display:flex;flex-direction:column;overflow:hidden">${CHEAD}${DOMAINS}${EVENTS}${DISTRICTS}${TRANSFORMS}${FACTIONS}${TREE}${QUICK}${TOOLS}${DESKS}${MORE}${DROP}</div>`;
  tab = lastTab;
  state = { on: {}, open: 0, trait: "", step: 0, card: 0, sel: "", menu: "", dropping: null, said: "", extra: false, memory: "", patch: { step: 0, text: "" }, health: {}, balance: null };
  tree = new Tree(this);

  goTab(tab) {
    if (tab === "hidden") return game.modules.get(MODULE_ID)?.api?.hiddenThings?.();
    if (this.tab === "research") this.tree.save();
    this.quickDrop();
    this.tab = tab;
    if (TABS.some(([k]) => k === tab)) lastTab = tab;
    this.setState({ dropping: null, menu: "", sel: "", said: "" });
  }
  changed() {
    everythingChanged();
  }
  say(said) {
    clearTimeout(this.quiet);
    this.setState({ said });
    this.quiet = setTimeout(() => this.setState({ said: "" }), 2600);
  }

  /* ---------------- drafts ---------------- */

  shelf(section) {
    const mine = drafts[section];
    const saved = SHELVES[section].get();
    const list = [...saved.map((x) => (mine.has(x.id) ? { ...x, ...mine.get(x.id).change } : x)), ...[...mine].filter(([id, d]) => d.made && !saved.some((x) => x.id === id)).map(([id, d]) => ({ ...d.made, ...d.change, id }))];
    const now = list.find((x) => x.id === this.state.on[section]) ?? list[0] ?? null;
    return { list, saved, now, dirty: !!now && mine.has(now.id) };
  }
  put(section, change) {
    const { now } = this.shelf(section);
    if (!now) return;
    const d = drafts[section].get(now.id) ?? { change: {} };
    drafts[section].set(now.id, { ...d, change: { ...d.change, ...change } });
    this.redraw();
  }
  pickItem(section, id, ui = {}) {
    this.setState({ on: { ...this.state.on, [section]: id }, open: 0, trait: "", dropping: null, ...ui });
  }
  fresh(section, extra = {}, ui) {
    this.state.find = { ...this.state.find, [section]: "" };
    const id = foundry.utils.randomID();
    drafts[section].set(id, { made: { ...SHELVES[section].blank(), ...extra, id }, change: {} });
    this.pickItem(section, id, ui);
  }
  copy(section) {
    const { now } = this.shelf(section);
    if (!now) return;
    const made = clone(now);
    if (section === "events" && made.form) Object.assign(made, eventRecord(made, made.form), { form: undefined });
    const name = SHELVES[section].name;
    made[name] = `${made[name] || "Untitled"} (copy)`;
    if (section === "factions") Object.assign(made, { happiness: 0, present: false, tradeActive: false });
    const id = foundry.utils.randomID();
    drafts[section].set(id, { made: { ...made, id }, change: {} });
    this.pickItem(section, id, { step: 0, card: 0, sel: "", menu: "" });
  }
  async save(section) {
    const kit = SHELVES[section];
    const { now } = this.shelf(section);
    const d = now && drafts[section].get(now.id);
    if (!d) return;
    const list = kit.get();
    const i = list.findIndex((x) => x.id === now.id);
    let rec = { ...(i < 0 ? d.made : list[i]), ...d.change, id: now.id };
    if (section === "events") {
      const { form, ...plain } = rec;
      rec = form ? eventRecord(plain, form) : plain;
    }
    if (!String(rec[kit.name] ?? "").trim()) return void this.root.querySelector('input[aria-label="Name"], input[aria-label="Title"]')?.focus();
    if (section === "districts" && d.change.tileImage) {
      const kept = await keepPicture(rec.tileImage);
      if (!kept.path) return void ui.notifications.error(`Error: Couldn't save the picture! (${kept.why})`);
      rec.tileImage = kept.path;
    }
    if (section === "domains") rec.abilities = (rec.abilities ?? []).filter((a) => a.title?.trim());
    if (section === "factions") {
      const t = tierOf(rec);
      rec.happiness = clampHappiness(rec, rec.happiness ?? 0);
      if ("ladder" in d.change || "tier" in d.change) Object.assign(rec, { effectHigh: rec.ladder?.[t.max] ?? "", effectLow: rec.ladder?.[t.min] ?? "" });
      if (!rec.favour?.title?.trim()) rec.favour = null;
    }
    if (i < 0) list.push(rec);
    else list[i] = rec;
    drafts[section].delete(now.id);
    await kit.set(list);
    // tiles already on the map keep up with their district's picture
    if (section === "districts" && ["tileImage", "scale", "offsetX", "offsetY"].some((k) => k in d.change) && getPlacedBuildings().some((p) => p.buildingId === rec.id)) await game.modules.get(MODULE_ID)?.api?.recenterAllDistrictTiles?.();
    this.changed();
    this.redraw();
  }
  async drop(section) {
    const { list, now } = this.shelf(section);
    if (!now) return;
    const at = list.findIndex((x) => x.id === now.id);
    const draft = drafts[section].get(now.id);
    drafts[section].delete(now.id);
    const kit = SHELVES[section];
    const saved = kit.get();
    const was = saved.findIndex((x) => x.id === now.id);
    this.offerBack({ section, id: now.id, draft, rec: saved[was], was, name: this.nameOf(section, now) || "Untitled" });
    this.pickItem(section, list[at - 1]?.id ?? list[at + 1]?.id ?? "", { step: 0, card: 0 });
    if (!saved.some((x) => x.id === now.id)) return;
    await kit.set(saved.filter((x) => x.id !== now.id));
    this.changed();
  }
  nameOf(section, x) {
    return section === "events" ? x.form?.steps[0].title ?? x.title : x[SHELVES[section].name];
  }
  /** What's just been deleted can be put back for a few seconds. */
  offerBack(gone) {
    this.forget();
    this.onUndo = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== "z") return;
      // text boxes undo their own typing, and the research page its own changes
      if (this.tab === "research" || e.target.closest?.("input, textarea, [contenteditable='true']")) return;
      e.preventDefault();
      e.stopPropagation();
      this.putBack();
    };
    document.addEventListener("keydown", this.onUndo, true);
    this.goneTimer = setTimeout(() => this.forget(), 10000);
    this.setState({ gone });
  }
  forget() {
    clearTimeout(this.goneTimer);
    document.removeEventListener("keydown", this.onUndo, true);
    if (this.state.gone) this.setState({ gone: null });
  }
  async putBack() {
    const g = this.state.gone;
    if (!g) return;
    this.forget();
    const kit = SHELVES[g.section];
    const list = kit.get();
    if (g.draft) drafts[g.section].set(g.id, g.draft);
    if (this.tab !== g.section) this.goTab(g.section);
    this.pickItem(g.section, g.id, { step: 0, card: 0, sel: "", menu: "" });
    if (!g.rec || list.some((x) => x.id === g.id)) return;
    list.splice(g.was, 0, g.rec);
    await kit.set(list);
    this.changed();
    this.redraw();
  }
  confirm(dropTitle, dropWord, run, keepWord = "Keep") {
    this.setState({ dropping: { dropTitle, dropWord, keepWord, run } });
  }

  /* ---------------- drawing ---------------- */

  vals() {
    const S = this.state;
    const tab = this.tab;
    const v = {
      closeTip: () => S.menu && this.setState({ menu: "" }),
      kingdomName: this.nameDraft ?? getKingdomName(),
      setKingdom: (e) => {
        this.nameDraft = e.target.value;
        clearTimeout(this.naming);
        this.naming = setTimeout(async () => {
          const name = this.nameDraft?.trim();
          this.nameDraft = undefined;
          if (name && name !== getKingdomName()) await setKingdomName(name);
          this.changed();
        }, 700);
      },
      tabs: TABS.map(([k, w]) => {
        const on = k === tab || (k === "tools" && ["patch", "health", "balance"].includes(tab));
        return { key: k, w, cur: on ? "page" : "false", mark: !!drafts[k]?.size, col: on ? "#E8B651" : "#E4D5AE", line: on ? "#E8B651" : "transparent", go: () => this.goTab(k) };
      }),
      // back to whichever stage of the turn is showing
      backWord: { decide: "Decide", resolve: "Resolve", event: "Event" }[kingdomWindow()?.view?.tab] ?? "Decide",
      toGame: () => {
        openOrFocusKingdomApp();
        this.shut?.();
      },
      full: (e) => {
        e.stopPropagation();
        this.setState({ extra: !S.extra });
      },
      at: { [tab]: true },
      desk: ["patch", "health", "balance"].includes(tab),
      said: S.said,
      gone: S.gone ? `Deleted \u201c${S.gone.name}\u201d` : "",
      putBack: () => this.putBack(),
      dropping: !!S.dropping,
      dropTitle: S.dropping?.dropTitle,
      dropWord: S.dropping?.dropWord ?? "Delete",
      keepWord: S.dropping?.keepWord ?? "Keep",
      keepIt: () => this.setState({ dropping: null }),
      dropIt: () => {
        const run = S.dropping?.run;
        this.setState({ dropping: null });
        run?.();
      }
    };
    v.go = this.#goes();
    if (SHELVES[tab]) Object.assign(v, this.deskVals(tab));
    else if (tab === "research") Object.assign(v, this.tree.vals(), { maker: this.quickVals() });
    else Object.assign(v, this[`${tab}Vals`]());
    v.more_ = moreRows(this, tab, SHELVES[tab] && this.shelf(tab));
    v.hasMore = v.more_.length > 0;
    v.backR = v.hasMore ? 176 : 24;
    v.extra = v.hasMore && !!S.extra && !(tab === "research" && this.tree.state.trying);
    return v;
  }

  deskVals(tab) {
    const shelf = this.shelf(tab);
    const vals = tab === "events" ? eventDeskVals(this) : shelf.now || tab === "domains" ? this[`${tab}Vals`](shelf) : { list: [], wards: [], fresh: () => this.fresh(tab) };
    // the list on the left: what's unsaved is marked, and a search narrows it
    const typed = this.state.find?.[tab] ?? "";
    const want = plainly(typed);
    const finder = shelf.list.length > LONG;
    const fits = (x, also = "") => !finder || !want || plainly(`${x.n ?? x.name} ${also}`).includes(want);
    const rows = (l, also) => l?.filter((x) => fits(x, also)).map((x) => ({ ...x, mark: drafts[tab].has(x.key) }));
    if (vals.wards) vals.wards = vals.wards.map((w) => ({ ...w, lots: rows(w.lots, w.n) })).filter((w) => w.lots.length);
    else if (tab === "events") vals.events = rows(vals.events);
    else vals.list = rows(vals.list);
    return {
      finder,
      typed,
      find: (e) => this.setState({ find: { ...this.state.find, [tab]: e.target.value } }),
      findKey: (e) => {
        if (e.key !== "Escape" || !typed) return;
        e.preventDefault();
        e.stopPropagation();
        this.setState({ find: { ...this.state.find, [tab]: "" } });
      },
      noFind: finder && !!want && !(vals.wards ?? vals.events ?? vals.list).length,
      none: !shelf.now,
      some: !!shelf.now,
      saveOp: shelf.dirty ? 1 : 0.5,
      saveOff: String(!shelf.dirty),
      save: () => this.save(tab),
      copyIt: () => this.copy(tab),
      askDrop: () => this.confirm(`Delete ${this.nameOf(tab, shelf.now) || "this"}?`, "Delete", () => this.drop(tab)),
      ...vals
    };
  }

  /* ---- making something for a research page without leaving it ---- */
  quickMake(section, kind, node) {
    this.fresh(section, { name: node.n, researchLocked: true }, { alts: null });
    this.setState({ quick: { section, kind, node: node.k, id: this.state.on[section] } });
  }
  /** Changing what a page already unlocks, in the same place. */
  quickEdit(section, kind, node, id) {
    const was = drafts[section].get(id);
    this.pickItem(section, id, { alts: null, quick: { section, kind, node: node.k, id, was, old: true } });
  }
  /** Leaves it as it was before it was opened. */
  quickDrop() {
    const Q = this.state.quick;
    if (!Q) return;
    if (Q.was) drafts[Q.section].set(Q.id, Q.was);
    else drafts[Q.section].delete(Q.id);
    this.state.quick = null;
  }
  quickVals() {
    const Q = this.state.quick;
    if (!Q) return [];
    const shut = () => this.setState({ quick: null, alts: null });
    if (this.shelf(Q.section).now?.id !== Q.id) return [];
    return [{
      ...this.deskVals(Q.section),
      key: Q.id,
      isDistrict: Q.section === "districts",
      isTransformation: Q.section === "transformations",
      isDomain: Q.section === "domains",
      cancel: () => {
        this.quickDrop();
        shut();
      },
      save: async () => {
        await this.save(Q.section);
        // it stays open if it couldn't be saved yet
        if (drafts[Q.section].has(Q.id)) return;
        shut();
        this.tree.G = null;
        if (Q.old) this.redraw();
        else this.tree.linkTo(Q.node, `${Q.kind}:${Q.id}`);
      }
    }];
  }

  domainsVals({ list, now }) {
    const S = this.state;
    const shared = { list: list.map((d) => ({ key: d.id, n: d.name || "Name", gem: emblem(d.gem) || gemFor(d.name), ...row(d.id === now?.id), open: () => this.pickItem("domains", d.id) })), fresh: () => this.fresh("domains") };
    if (!now) return { ...shared, gems: [], acts: [], lock: {} };
    const put = (o) => this.put("domains", o);
    const A = now.abilities ?? [];
    const act = (k, o) => put({ abilities: A.map((x, i) => (i === k ? { ...x, ...o } : x)) });
    const own = EMBLEMS.find((k) => emblem(k) === (emblem(now.gem) || gemFor(now.name)));
    const cost = (k, n) => {
      const costs = A[k].costs?.length ? A[k].costs : [1];
      return tog(`${n} ${n > 1 ? "actions" : "action"}`, costs.includes(n), () => {
        const c = costs.includes(n) ? costs.filter((x) => x !== n) : [...costs, n].sort();
        if (c.length) act(k, { costs: c });
      });
    };
    return {
      ...shared,
      name: now.name,
      setName: (e) => put({ name: e.target.value }),
      foot: now.note ?? "",
      setFoot: (e) => put({ note: e.target.value }),
      portrait: now.portrait ? bg(now.portrait) : "",
      portraitNone: !now.portrait,
      pickPortrait: () => pickImage(now.portrait, (portrait) => put({ portrait })),
      gem: emblem(own) || gemFor(""),
      gems: EMBLEMS.map((k) => ({ ...tog(k[0].toUpperCase() + k.slice(1), k === own, () => put({ gem: k })), d: emblem(k) })),
      lock: tog("Unlocked by research", now.researchLocked, () => put({ researchLocked: !now.researchLocked })),
      acts: A.map((a, k) => ({
        key: k, n: a.title, t: a.description ?? "", first: plainText(a.description), open: S.open === k, shut: S.open !== k, pick: () => this.setState({ open: k }),
        ways: (a.costs?.length ? a.costs : [1]).map((c) => ({ key: c, a: c === 1, b: c === 2, c: c === 3 })), one: cost(k, 1), two: cost(k, 2), three: cost(k, 3),
        setN: (e) => act(k, { title: e.target.value }), setT: (html) => act(k, { description: html }), drop: () => put({ abilities: A.filter((_, i) => i !== k) })
      })),
      add: () => {
        put({ abilities: [...A, { title: "", costs: [1], description: "" }] });
        this.setState({ open: A.length });
      }
    };
  }

  #step(section, now, key, { min = 0, show = false } = {}) {
    const n = Number(now[key]) || 0;
    return { ...nudge(show ? sign(n) || "0" : String(n), show ? tint(n) : undefined), up: () => this.put(section, { [key]: n + 1 }), down: () => this.put(section, { [key]: Math.max(min, n - 1) }) };
  }

  districtsVals({ list, now }) {
    const S = this.state;
    const put = (o) => this.put("districts", o);
    const factions = getFactions();
    const wardOf = (b) => factions.find((f) => f.id === (b.requiresFactionId || b.invitesFactionId)) ?? factions.find((f) => (b.traits ?? []).some((t) => f.name.toLowerCase().includes(String(t).toLowerCase())));
    const wards = new Map([["", { key: "", n: "For Everyone", lots: [] }], ...factions.map((f) => [f.id, { key: f.id, n: f.name, lots: [] }])]);
    for (const b of list) wards.get(wardOf(b)?.id ?? "").lots.push({ key: b.id, n: b.name || "Name", art: b.tileImage ? bg(seen(b.tileImage)) : "none", ...row(b.id === now.id), open: () => this.pickItem("districts", b.id, { alts: null }) });
    const crests = (key) => factions.map((f) => { const c = crestOf(f); return { ...c, ...tog(f.name, now[key] === f.id, () => put({ [key]: now[key] === f.id ? null : f.id })), key: f.id, letter: c.letter, word: false }; });
    const z = now.scale ?? (Number(game.settings.get(MODULE_ID, "singleBuildingScale")) || 0.8);
    const tags = now.traits ?? [];
    const flags = now.flags ?? [];
    const size = (d) => put({ scale: Math.max(0.3, Math.min(2, Math.round((z + d) * 10) / 10)) });
    const charter = tags.some((t) => /^\[?charter\]?$/i.test(String(t).trim()));
    const wide = 292 * z;
    return {
      wards: [...wards.values()].filter((w) => w.lots.length),
      fresh: () => this.fresh("districts"),
      art: now.tileImage ? bg(seen(now.tileImage)) : "none",
      pickArt: () => (S.alts ? this.setState({ alts: null }) : this.lookForPictures(now)),
      fitted: async () => {
        const id = now.id;
        const at = now.tileImage ? await middleOf(now.tileImage) : { offsetX: 0, offsetY: 0 };
        if (this.shelf("districts").now?.id === id) this.put("districts", { scale: 1, ...at });
      },
      ...this.altsVals(now),
      name: now.name,
      setName: (e) => put({ name: e.target.value }),
      cost: this.#step("districts", now, "cost"),
      time: this.#step("districts", now, "buildTime"),
      each: this.#step("districts", now, "kwPerTurn", { min: -9, show: true }),
      more: this.#step("districts", now, "escalationPerCopy"),
      tags: tags.map((w, i) => ({ key: i, w, x: `Remove ${w}`, drop: () => put({ traits: tags.filter((_, j) => j !== i) }) })),
      trait: S.trait,
      setTrait: (e) => this.setState({ trait: e.target.value }),
      addTrait: (e) => {
        if (e.key !== "Enter" || !S.trait.trim()) return;
        put({ traits: [...tags, S.trait.trim()] });
        this.setState({ trait: "" });
      },
      fx: now.effect ?? "",
      setFx: (html) => put({ effect: html }),
      need: crests("requiresFactionId"),
      req: now.prerequisitesText ?? "",
      setReq: (e) => put({ prerequisitesText: e.target.value }),
      brings: crests("invitesFactionId"),
      dx: 150 + (Number(now.offsetX) || 0) * wide,
      dy: 172 + (Number(now.offsetY) || 0) * wide,
      size: (z * 292) / 192,
      pct: `${Math.round(z * 100)}%`,
      small: () => size(-0.1),
      large: () => size(0.1),
      lock: tog("Unlocked by research", now.researchLocked, () => put({ researchLocked: !now.researchLocked })),
      once: tog("One per settlement", charter, () => put({ traits: charter ? tags.filter((t) => !/^\[?charter\]?$/i.test(String(t).trim())) : [...tags, "Charter"] })),
      levels: tog("Can be levelled up", flags.includes("sub-shops"), () => put({ flags: flags.includes("sub-shops") ? flags.filter((f) => f !== "sub-shops") : [...flags, "sub-shops"] })),
      store: tog("Stores KW", (now.storageCapacity ?? 0) > 0, () => put(now.storageCapacity ? { storageCapacity: 0 } : { storageCapacity: 10, storageBonusKw: now.storageBonusKw ?? 1 })),
      grab: (e) => {
        const b = e.currentTarget.getBoundingClientRect();
        this.held = { z: b.width / 300, x: e.clientX, y: e.clientY, a: Number(now.offsetX) || 0, b: Number(now.offsetY) || 0 };
      },
      pull: (e) => {
        const g = this.held;
        if (!g || typeof g !== "object") return;
        const r = (v) => Math.max(-0.5, Math.min(0.5, Math.round(v * 100) / 100));
        put({ offsetX: r(g.a + (e.clientX - g.x) / g.z / wide), offsetY: r(g.b + (e.clientY - g.y) / g.z / wide) });
      },
      let: () => (this.held = null)
    };
  }

  /* ---- other pictures for a district ---- */
  async lookForPictures(district, typed = "") {
    const turn = (this.altTurn = (this.altTurn ?? 0) + 1);
    this.setState({ alts: { typed, list: this.state.alts?.list ?? [], busy: true } });
    const list = await alternates(district, typed);
    if (turn !== this.altTurn || !this.state.alts) return;
    this.setState({ alts: { ...this.state.alts, list, busy: false } });
  }
  altsVals(now) {
    const A = this.state.alts;
    if (!A) return { alts: false };
    const shut = () => this.setState({ alts: null });
    return {
      alts: true,
      altShut: shut,
      altTyped: A.typed,
      altNone: !A.busy && !A.list.length,
      altFade: A.busy ? 0.45 : 1,
      altSpin: A.busy ? "seek" : "",
      altType: (e) => {
        const typed = e.target.value;
        this.setState({ alts: { ...A, typed } });
        clearTimeout(this.altWait);
        this.altWait = setTimeout(() => this.state.alts && this.lookForPictures(now, typed), 450);
      },
      altKey: (e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        shut();
      },
      altOwn: () => pickImage(now.tileImage, (tileImage) => {
        this.put("districts", { tileImage });
        shut();
      }),
      altList: A.list.map((p) => ({
        key: p.src,
        n: p.name,
        src: p.src,
        on: String(p.src === now.tileImage),
        sh: p.src === now.tileImage ? "inset 0 0 0 3px #1A1C1E" : "none",
        bg: p.src === now.tileImage ? "#F4EAC9" : "#C9A57E",
        pick: async () => {
          const id = now.id;
          await fetchPicture(p.src).catch(() => {});
          if (this.shelf("districts").now?.id === id) this.put("districts", { tileImage: p.src });
        }
      }))
    };
  }

  transformationsVals({ list, now }) {
    const put = (o) => this.put("transformations", o);
    const b = getBuildings();
    const lot = (k) => ({ id: now[k] ?? "", art: bg(b.find((x) => x.id === now[k])?.tileImage), set: (e) => put({ [k]: e.target.value }) });
    return {
      list: list.map((t) => ({ key: t.id, n: t.name || "Name", ...row(t.id === now.id), open: () => this.pickItem("transformations", t.id) })),
      all: b.map((x) => ({ key: x.id, id: x.id, n: x.name })),
      fresh: () => this.fresh("transformations"),
      name: now.name,
      setName: (e) => put({ name: e.target.value }),
      from: lot("fromBuildingId"),
      to: lot("toBuildingId"),
      cost: this.#step("transformations", now, "kwCost"),
      time: this.#step("transformations", now, "turnTimeout"),
      lock: tog("Unlocked by research", now.researchLocked, () => put({ researchLocked: !now.researchLocked }))
    };
  }

  factionsVals({ list, now }) {
    const put = (o) => this.put("factions", o);
    const tier = tierOf(now);
    const ladder = { ...(now.ladder ?? {}) };
    if (!Object.values(ladder).some(Boolean)) {
      if (now.effectHigh) ladder[tier.max] = now.effectHigh;
      if (now.effectLow) ladder[tier.min] = now.effectLow;
    }
    const real = ladderSteps(now).sort((a, b) => b - a);
    const steps = real.flatMap((n) => [...(n === -1 ? [{ key: 0, zero: true, real: false }] : []), { key: n, zero: false, real: true, n: sign(n), col: tint(n), text: ladder[n] ?? "", set: (e) => put({ ladder: { ...ladder, [n]: e.target.value } }) }]);
    const fav = now.favour ?? {};
    const story = (key) => ({ v: now[key] ?? "", set: (e) => put({ [key]: e.target.value || null }) });
    return {
      list: list.map((f) => ({ ...crestOf(f), key: f.id, n: f.name || "Name", ...row(f.id === now.id), open: () => this.pickItem("factions", f.id) })),
      fresh: () => this.fresh("factions"),
      f: crestOf(now),
      pickArt: () => pickImage(now.portrait, (portrait) => put({ portrait })),
      name: now.name,
      setName: (e) => put({ name: e.target.value }),
      want: now.agenda ?? "",
      setWant: (e) => put({ agenda: e.target.value }),
      steps,
      fav: fav.title ?? "",
      setFav: (e) => put({ favour: { costs: [1], description: "", ...fav, title: e.target.value } }),
      favT: fav.description ?? "",
      setFavT: (html) => put({ favour: { title: "", costs: [1], ...fav, description: html } }),
      kinds: FACTION_TIERS.map((t) => tog({ main: "Main", minor: "Minor", patron: "Patron" }[t.id], tier.id === t.id, () => put({ tier: t.id }))),
      foes: list.filter((f) => f.id !== now.id).map((f) => ({ ...crestOf(f), ...tog(f.name, now.rivalId === f.id, () => put({ rivalId: now.rivalId === f.id ? null : f.id })), key: f.id })),
      trades: tier.id === "patron",
      kw: { n: sign(Number(now.tradeKw) || 0) || "0", up: () => put({ tradeKw: (Number(now.tradeKw) || 0) + 1 }), down: () => put({ tradeKw: (Number(now.tradeKw) || 0) - 1 }) },
      hi: sign(tier.max),
      lo: sign(tier.min),
      events: [{ key: "", v: "", w: "None" }, ...getEvents().map((e) => ({ key: e.id, v: e.id, w: e.title }))],
      up: story("storyHighEventId"),
      dn: story("storyLowEventId")
    };
  }

  /* ---------------- GM Tools ---------------- */

  #goes() {
    const api = game.modules.get(MODULE_ID)?.api ?? {};
    const free = getIgnoreGmKwCosts();
    const map = (job) => () => api.startMapJob?.(job, null, { free: free || ["destroy", "unclaim"].includes(job) });
    return {
      ...Object.fromEntries(["claim", "explore", "build", "expedite", "upgrade", "move", "store", "bank", "destroy", "unclaim"].map((k) => [k, map(k)])),
      tools: () => this.goTab("tools"),
      patch: () => {
        this.goTab("patch");
        this.setState({ patch: { step: 0, text: "" } });
      },
      health: () => {
        this.goTab("health");
        this.setState({ health: {} });
      },
      balance: () => {
        this.goTab("balance");
        this.setState({ balance: { on: BALANCE_CHANGES.filter((c) => c.defaultOn && (c.available?.() ?? true)).map((c) => c.id), kept: false, done: null } });
      },
      tutorial: () => api.startTutorial?.()
    };
  }

  async backup() {
    const snapshot = game.modules.get(MODULE_ID)?.api?.getSnapshot?.();
    if (!snapshot) return false;
    const name = (getKingdomName() || "kingdom").replace(/[^\w\- ]+/g, "").trim() || "kingdom";
    const save = foundry.utils?.saveDataToFile ?? globalThis.saveDataToFile;
    save(JSON.stringify(snapshot, null, 2), "application/json", `${name} - Backup - ${new Date().toISOString().slice(0, 10)}.json`);
    return true;
  }
  restore() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "application/json,.json";
    input.addEventListener("change", async () => {
      const file = input.files?.[0];
      if (!file) return;
      let data;
      try {
        data = JSON.parse(await file.text());
      } catch {
        return void ui.notifications.error("That file isn't valid JSON, so it couldn't be restored.");
      }
      this.confirm("Restore this backup?", "Restore", async () => {
        await game.modules.get(MODULE_ID)?.api?.restoreBackup?.(data);
        for (const m of Object.values(drafts)) m.clear();
        this.say("Backup restored");
      }, "Cancel");
    });
    input.click();
  }

  toolsVals() {
    const api = game.modules.get(MODULE_ID)?.api ?? {};
    const free = getIgnoreGmKwCosts();
    const then = (run, said) => async () => {
      await run?.();
      this.say(said);
    };
    const reset = (what, run, said) => () =>
      this.confirm(`${what}?`, "Reset", async () => {
        await run();
        this.changed();
        this.say(said);
      }, "Cancel");
    return {
      free: tog("Costs no KW", free, async () => {
        await setIgnoreGmKwCosts(!free);
        this.redraw();
      }),
      do: {
        t1: then(api.unlockAllTiles, "Tiles unlocked"),
        t2: then(api.recenterAllDistrictTiles, "District tiles refreshed"),
        t3: then(api.clearHexOverlays, "Hex overlays cleared"),
        t4: then(api.clearReconMarkers, "Scouted markers cleared"),
        t5: async () => (await this.backup()) && this.say("Backup downloaded"),
        t6: () => this.restore(),
        t7: async () => {
          if (!(await askFactionPack())) return;
          this.changed();
          this.say("Faction Pack added");
        },
        t8: reset("Reset domains", async () => { drafts.domains.clear(); await setDomains(clone(DEFAULT_DOMAINS)); }, "Domains reset"),
        t9: reset("Reset universal actions", () => setUniversalActions(clone(DEFAULT_UNIVERSAL_ACTIONS)), "Universal actions reset"),
        t10: reset("Reset events", async () => { drafts.events.clear(); await setEvents(clone(DEFAULT_EVENTS)); }, "Events reset"),
        t11: async () => (await undoLastPatch()) && this.say("Last patch undone")
      }
    };
  }

  patchVals() {
    const P = this.state.patch;
    const go = (o) => this.setState({ patch: { ...P, ...o } });
    const plan = P.plan;
    return {
      head: ["Apply a patch", "Balance changes", "Patch applied"][P.step],
      pasting: P.step === 0,
      checked: P.step === 1,
      done: P.step === 2,
      text: P.text,
      type: (e) => go({ text: e.target.value }),
      changes: plan ? `${plan.lines.length} ${plan.lines.length === 1 ? "change" : "changes"}` : "",
      rows: plan
        ? [
            ...plan.lines.map((l, i) => {
              const m = l.text.match(/^(.*?): (.*?)(?:: )?(?:([^:]*?) \u2192 (.*))?$/s);
              const moved = l.text.match(/^(.*): ([^:]*) \u2192 (.*)$/s);
              return moved ? { key: i, a: moved[1], f: "", was: moved[2], now: moved[3], col: Number(moved[3]) < Number(moved[2]) ? "#8A1C1C" : "#2f5222" } : { key: i, a: m?.[1] ?? l.text, f: m?.[2] ?? "", was: "", now: "", col: "#1A1C1E" };
            }),
            ...plan.problems.map((p, i) => ({ key: `p${i}`, a: "Skipped", f: p, was: "", now: "", col: "#8A1C1C" }))
          ]
        : [],
      check: () => {
        try {
          const patch = parsePatch(P.text);
          const next = planPatch(patch);
          if (!next.lines.length) return void ui.notifications.warn(next.problems[0] ?? "That patch doesn't change anything.");
          go({ step: 1, patch, plan: next });
        } catch (err) {
          ui.notifications.error(err.message);
        }
      },
      back: () => go({ step: 0 }),
      apply: async () => {
        try {
          await savePlan(P.patch, plan);
        } catch (err) {
          console.error("PF2e Revamped Kingdoms | Patch failed", err);
          return void ui.notifications.error(`The patch couldn't be applied: ${err.message}`);
        }
        this.changed();
        go({ step: 2 });
      },
      undo: async () => hasPatchToUndo() && (await undoLastPatch()) && go({ step: 0, text: "" })
    };
  }

  healthVals() {
    const H = this.state.health;
    const R = H.results;
    const others = game.users.filter((u) => u.active && !u.isGM).length;
    const order = { error: 0, warn: 1, ok: 2 };
    const sorted = R ? [...R].sort((a, b) => order[a.level] - order[b.level]) : [];
    const errors = sorted.filter((r) => r.level === "error").length;
    const warns = sorted.filter((r) => r.level === "warn").length;
    const run = (full) => async () => {
      if (H.busy) return;
      this.setState({ health: { busy: true } });
      const results = await contentCheck();
      if (full) results.push(...(await systemTest()));
      console.info(`PF2e Revamped Kingdoms | Health check results\n${results.map((r) => `[${r.level.toUpperCase()}] ${r.area}: ${r.text}`).join("\n")}`);
      // the full test closes the windows it opened, and puts this one back
      this.setState({ health: { results } });
    };
    return {
      head: !R ? "Health check" : errors ? `${errors} ${errors === 1 ? "problem" : "problems"} to fix` : warns ? "No errors" : "All clear",
      asking: !R,
      shown: !!R,
      quick: run(false),
      full: run(true),
      others: others ? `${others} ${others === 1 ? "player is" : "players are"} logged in. They'd see the test turn for a few seconds.` : "",
      errors: `${errors} ${errors === 1 ? "error" : "errors"}`,
      warns: `${warns} ${warns === 1 ? "warning" : "warnings"}`,
      fine: sorted.length - errors - warns,
      rows: sorted.map((r, i) => ({ key: i, a: r.area, t: r.text, col: { ok: "#2f5222", warn: "#1A1C1E", error: "#8A1C1C" }[r.level] })),
      copied: H.copied ? "Copied" : "Copy results",
      copy: async () => {
        await navigator.clipboard?.writeText(sorted.map((r) => `[${r.level.toUpperCase()}] ${r.area}: ${r.text}`).join("\n")).catch(() => {});
        this.setState({ health: { ...H, copied: true } });
      },
      again: () => this.setState({ health: {} })
    };
  }

  balanceVals() {
    const B = this.state.balance ?? { on: [], done: null };
    const set = (o) => this.setState({ balance: { ...B, ...o } });
    const n = B.on.length;
    return {
      head: B.done ? "Balance update applied" : "Apply the balance update",
      count: `${n} ${n === 1 ? "change" : "changes"}`,
      asking: !B.done,
      done: !!B.done,
      none: String(!n),
      goOp: n ? 1 : 0.5,
      backWord: B.kept ? "Backup downloaded" : "Download a backup",
      backup: async () => (await this.backup()) && set({ kept: true }),
      apply: async () => {
        if (!n || this.applying) return;
        this.applying = true;
        const log = await applyBalance(BALANCE_CHANGES.filter((c) => B.on.includes(c.id)).map((c) => c.id));
        this.applying = false;
        this.changed();
        set({ done: log ?? [] });
      },
      rows: BALANCE_CHANGES.map((c) => ({ c, off: !(c.available?.() ?? true), on: B.on.includes(c.id) }))
        .filter((r) => !B.done || r.on)
        .map(({ c, off, on }) => ({ key: c.id, a: c.label, d: off && !B.done ? c.unavailableText ?? c.detail : c.detail, hasD: !!c.detail, on: String(on), yes: on, no: String(off && !B.done), op: off && !B.done ? 0.55 : 1, bg: on ? "#F1E6C8" : off ? "transparent" : "#C9A57E", hov: off ? "transparent" : "#F1E6C8", rim: on ? "transparent" : "#5c4c2c", cur: off || B.done ? "default" : "pointer", pick: () => !off && !B.done && set({ on: on ? B.on.filter((x) => x !== c.id) : [...B.on, c.id] }) }))
    };
  }
}

export class ConfigApp extends StageApp {
  static DEFAULT_OPTIONS = { id: "rk-configuration", window: { title: "Kingdom Configuration" } };
  constructor(options = {}) {
    super(options);
    readEmblems(getDomains());
    this.view = new ConfigView();
    this.view.shut = () => this.close();
  }
  _onRender(context, options) {
    super._onRender?.(context, options);
    registerModuleWindow(this);
  }
  _onClose(options) {
    this.view.tree.save();
    this.view.quickDrop();
    this.view.forget();
    super._onClose?.(options);
    unregisterModuleWindow(this);
  }
}

/** Opens Kingdom Configuration, on one of its desks if it's named. */
export function openConfig(section) {
  if (!game.user.isGM) return null;
  const app = focusOrOpen(ConfigApp);
  if (section) app.view.goTab({ buildings: "districts" }[section] ?? section);
  return app;
}
