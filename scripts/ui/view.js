/* ------------------------------------------------------------------ */
/* A very small drawing engine for the Kingdom screens.                 */
/*                                                                      */
/* A screen is a piece of markup with holes in it plus a class that      */
/* fills them in:                                                       */
/*   {{name}}               text or an attribute value                  */
/*   onClick="{{pick}}"     a function                                  */
/*   <sc-if value="{{x}}">  drawn only when x is truthy                 */
/*   <sc-for list="{{rows}}" as="r">  once per row (r.key keeps a row   */
/*                                    matched up with itself)           */
/*   html="{{x}}"           GM-written HTML (action and event text)     */
/*   rich="{{x}}" onRich="{{f}}"  the formatting editor for long text      */
/*   style-hover="..."      extra style while the mouse is over it      */
/* Redrawing only touches what changed, so nothing that's mid-animation */
/* or being typed in gets replaced.                                     */
/* ------------------------------------------------------------------ */
import { animateRichText, mountRichText } from "../rich-text.js";
import { markTerms } from "./shared.js";
import { DEFS } from "./templates/frame.js";

const HOLE = /\{\{\s*([^}]+?)\s*\}\}/g;
const SVG = "http://www.w3.org/2000/svg";
const PROPS = new Set(["value", "checked", "selected"]);
const BOOLS = new Set(["disabled", "hidden", "readonly", "inert", "multiple", "autofocus"]);

/* Event names are written onMouseEnter and so on; HTML lowercases them. */
const eventName = (attr) => (/^ondoubleclick$/i.test(attr) ? "dblclick" : attr.slice(2).toLowerCase());

/* Torn edges and cloth are shared drawings every screen refers to by name.
   They sit on the page once, because a browser can't use them while the
   window they're in is minimised. */
function shareDrawings() {
  if (document.getElementById("rk-drawings")) return;
  const box = document.createElement("div");
  box.id = "rk-drawings";
  box.style.cssText = "position:absolute;width:0;height:0;overflow:hidden";
  box.setAttribute("aria-hidden", "true");
  box.innerHTML = DEFS;
  document.body.append(box);
}

/* ---- hover styles: one shared rule per distinct piece of text ---- */
const hovers = new Map();
let hoverSheet = null;
function hoverClass(text) {
  if (hovers.has(text)) return hovers.get(text);
  const names = [];
  const body = text
    .split(";")
    .filter((x) => x.trim())
    .map((rule) => {
      const at = rule.indexOf(":");
      const value = rule.slice(at + 1).replace(HOLE, (_, path) => {
        names.push(path);
        return `var(--rkhov${names.length - 1})`;
      });
      return `${rule.slice(0, at)}:${value}!important`;
    })
    .join(";");
  const made = { cls: `rkhov-${hovers.size}`, names };
  hovers.set(text, made);
  if (!hoverSheet?.isConnected) {
    hoverSheet = document.createElement("style");
    hoverSheet.id = "rk-hover-styles";
    document.head.append(hoverSheet);
  }
  hoverSheet.append(`.${made.cls}:hover:not([disabled]):not([aria-disabled="true"]),.${made.cls}:focus-visible{${body}}\n`);
  return made;
}

/* ---- reading the markup once ---- */
function holesIn(text) {
  const parts = [];
  let last = 0;
  for (const m of text.matchAll(HOLE)) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    parts.push({ path: m[1].split(".") });
    last = m.index + m[0].length;
  }
  if (!parts.length) return text;
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

function compile(node) {
  if (node.nodeType === Node.TEXT_NODE) {
    if (!node.data.trim() && node.data.includes("\n")) return null;
    return { t: "#", v: holesIn(node.data.replace(/\s*\n\s*/g, " ")) };
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return null;
  const tag = node.localName;
  const kids = [...node.childNodes].map(compile).filter(Boolean);
  if (tag === "sc-if") return { t: "if", v: holesIn(node.getAttribute("value")), kids };
  if (tag === "sc-for") return { t: "for", v: holesIn(node.getAttribute("list")), as: node.getAttribute("as"), kids };
  const out = { t: tag, svg: node.namespaceURI === SVG, attrs: [], on: [], kids, html: null, hover: null };
  for (const a of node.attributes) {
    if (a.name.startsWith("hint-")) continue;
    if (a.name === "html") out.html = holesIn(a.value);
    else if (a.name === "style-hover") out.hover = hoverClass(a.value);
    else if (/^on[a-z]/i.test(a.name) && a.value.startsWith("{{")) out.on.push([eventName(a.name), holesIn(a.value)]);
    else out.attrs.push([a.name, holesIn(a.value)]);
  }
  return out;
}

const compiled = new Map();
export function markup(html) {
  if (compiled.has(html)) return compiled.get(html);
  const t = document.createElement("template");
  t.innerHTML = html;
  const ast = [...t.content.childNodes].map(compile).filter(Boolean);
  compiled.set(html, ast);
  return ast;
}

/* ---- filling in the holes ---- */
function look(path, scope) {
  let v = scope[path[0]];
  for (let i = 1; i < path.length && v != null; i++) v = v[path[i]];
  return v;
}
const fill = (v, scope) => (typeof v === "string" ? v : v.length === 1 && v[0].path ? look(v[0].path, scope) : v.map((p) => (typeof p === "string" ? p : look(p.path, scope) ?? "")).join(""));

function build(ast, scope, out, prefix = "") {
  ast.forEach((n, i) => {
    const id = `${prefix}${i}`;
    if (n.t === "#") {
      const s = fill(n.v, scope);
      if (s !== "" && s != null && s !== false) out.push({ k: id, text: String(s) });
    } else if (n.t === "if") {
      if (fill(n.v, scope)) build(n.kids, scope, out, `${id}?`);
    } else if (n.t === "for") {
      const list = fill(n.v, scope) ?? [];
      list.forEach((item, q) => build(n.kids, { ...scope, [n.as]: item }, out, `${id}[${item?.key ?? q}]`));
    } else {
      const v = { k: id, tag: n.t, svg: n.svg, attrs: {}, on: {}, kids: [], html: undefined };
      for (const [name, val] of n.attrs) v.attrs[name] = fill(val, scope);
      for (const [name, val] of n.on) v.on[name] = fill(val, scope);
      if (n.hover) {
        v.attrs.class = `${v.attrs.class ?? ""} ${n.hover.cls}`.trim();
        if (n.hover.names.length) v.attrs.style = `${v.attrs.style ?? ""};${n.hover.names.map((p, q) => `--rkhov${q}:${look(p.split("."), scope) ?? ""}`).join(";")}`;
      }
      if (n.html !== null) v.html = String(fill(n.html, scope) ?? "");
      else build(n.kids, scope, v.kids);
      out.push(v);
    }
  });
  return out;
}

/* ---- putting it on the page ---- */
const live = Symbol("kingdom");

function setAttr(el, name, value, was) {
  if (name === "value" && el.localName !== "button" && el.localName !== "option") {
    const v = value ?? "";
    if (String(was ?? "") !== String(v) || (document.activeElement !== el && el.value !== String(v))) el.value = v;
    return;
  }
  if (value === was || name === "rich") return;
  if (PROPS.has(name) && name !== "value") {
    el[name] = value === true || value === "true";
    return;
  }
  if (BOOLS.has(name)) {
    const on = value === "" || (!!value && value !== "false");
    el.toggleAttribute(name, on);
    return;
  }
  if (value == null || value === false) el.removeAttribute(name);
  else el.setAttribute(name, value === true ? "true" : value);
}

function setEvents(el, on) {
  const at = el[live];
  for (const name of Object.keys(on)) {
    if (at.heard.has(name)) continue;
    at.heard.add(name);
    el.addEventListener(name, (ev) => at.on[name]?.(ev), name === "wheel" ? { passive: false } : undefined);
  }
  at.on = on;
}

function create(v) {
  if (v.text !== undefined) {
    const t = document.createTextNode(v.text);
    t[live] = { k: v.k, text: v.text };
    return t;
  }
  const el = v.svg ? document.createElementNS(SVG, v.tag) : document.createElement(v.tag);
  el[live] = { k: v.k, attrs: {}, on: {}, heard: new Set(), html: undefined };
  for (const [name, val] of Object.entries(v.attrs)) if (name !== "value" || el.localName === "button" || el.localName === "option") setAttr(el, name, val, undefined);
  setEvents(el, v.on);
  if ("rich" in v.attrs) makeRich(el, v.attrs.rich);
  else if (v.html !== undefined) writeHTML(el, v.html);
  else for (const c of v.kids) el.append(create(c));
  // a select can only show its value once its options exist
  if ("value" in v.attrs) setAttr(el, "value", v.attrs.value, undefined);
  el[live].attrs = v.attrs;
  v.attrs.ref?.(el);
  return el;
}

function writeHTML(el, html) {
  el.innerHTML = html;
  el[live].html = html;
  if (el.classList.contains("terms")) markTerms(el);
  animateRichText(el);
}

/** The formatting editor, kept in step with what's saved without ever
 *  replacing it while someone is typing in it. */
function makeRich(el, value) {
  const at = el[live];
  const v = String(value ?? "");
  if (at.rich && at.said === v) return;
  at.said = v;
  if (!at.rich) {
    const box = document.createElement("textarea");
    box.rows = 2;
    box.value = v;
    box.setAttribute("aria-label", el.getAttribute("aria-label") ?? "");
    el.append(box);
    mountRichText(el, "textarea");
    at.rich = box;
    el.querySelector(".rk-rte__area")?.setAttribute("aria-label", el.getAttribute("aria-label") ?? "");
    at.seen = el.querySelector(".rk-rte__area")?.innerHTML;
    // after the editor's own listeners, so the box is already up to date
    const tell = () => {
      const now = el.querySelector(".rk-rte__area")?.innerHTML;
      if (now === at.seen) return;
      at.seen = now;
      if (box.value === at.said) return;
      at.said = box.value;
      at.on.rich?.(box.value);
    };
    for (const name of ["input", "click", "focusout", "keyup"]) el.addEventListener(name, () => queueMicrotask(tell));
  } else {
    at.rich.value = v;
    at.rich.dispatchEvent(new Event("input"));
    at.seen = el.querySelector(".rk-rte__area")?.innerHTML;
  }
}

function patch(parent, list) {
  const old = new Map();
  for (const n of [...parent.childNodes]) {
    if (n[live]) old.set(n[live].k, n);
    else if (!n.dataset?.keep) n.remove();
  }
  let before = null;
  const keep = new Set();
  for (const v of list) {
    let n = old.get(v.k);
    if (n && (v.text !== undefined) === (n.nodeType === Node.TEXT_NODE) && (v.text !== undefined || n.localName === v.tag)) {
      if (v.text !== undefined) {
        if (n[live].text !== v.text) n.data = n[live].text = v.text;
      } else {
        const was = n[live].attrs;
        for (const name of Object.keys(was)) if (!(name in v.attrs)) setAttr(n, name, null, was[name]);
        for (const [name, val] of Object.entries(v.attrs)) if (name !== "value") setAttr(n, name, val, was[name]);
        setEvents(n, v.on);
        if (v.html !== undefined) {
          if (n[live].html !== v.html) writeHTML(n, v.html);
        } else if ("rich" in v.attrs) makeRich(n, v.attrs.rich);
        else patch(n, v.kids);
        if ("value" in v.attrs) setAttr(n, "value", v.attrs.value, was.value);
        n[live].attrs = v.attrs;
      }
    } else n = create(v);
    keep.add(n);
    const next = before ? before.nextSibling : parent.firstChild;
    if (n !== next) parent.insertBefore(n, next);
    before = n;
  }
  for (const n of old.values()) if (!keep.has(n)) n.remove();
}

/** A screen or part of one. Subclasses provide `static markup` and vals(). */
export class View {
  state = {};
  root = null;
  #queued = false;

  setState(change) {
    Object.assign(this.state, typeof change === "function" ? change(this.state) : change);
    this.redraw();
  }

  /** Redraws soon; several changes in one go become a single redraw. */
  redraw() {
    if (this.#queued || !this.root) return;
    this.#queued = true;
    queueMicrotask(() => {
      this.#queued = false;
      this.draw();
    });
  }

  mount(root) {
    shareDrawings();
    this.root = root;
    this.draw();
    this.mounted?.();
  }

  draw() {
    if (!this.root) return;
    try {
      patch(this.root, build(markup(this.constructor.markup), this.vals(), []));
      this.drawn?.();
    } catch (err) {
      console.error("PF2e Revamped Kingdoms | Couldn't draw this screen", err);
    }
  }

  vals() {
    return this.state;
  }
}

/** Draws markup into an element straight away, for one-off pieces. */
export function drawInto(root, html, scope) {
  patch(root, build(markup(html), scope, []));
}

/** How much a 1440-wide stage has been shrunk or grown to fit. */
export function scaleOf(el) {
  const stage = el.closest("[data-screen]") ?? el;
  return stage.getBoundingClientRect().width / stage.offsetWidth || 1;
}
