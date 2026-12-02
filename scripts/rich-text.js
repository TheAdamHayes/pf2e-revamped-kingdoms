/* ------------------------------------------------------------------ */
/* Rich text: a small formatting editor for the long text fields        */
/* (event text, ability descriptions, building effects, favours,        */
/* research node descriptions), plus the special text effects.          */
/*                                                                      */
/* The editor sits on top of the original <textarea>, which stays in    */
/* the page (hidden) and always holds the HTML. So every save function  */
/* that reads textarea.value keeps working, unchanged.                  */
/* ------------------------------------------------------------------ */

/** Every long, freeform field that gets the editor. */
export const RICH_TEXT_SELECTOR = [
  "#event-body",
  ".page-body",
  ".stage-body",
  ".ability-description",
  "#building-effect",
  "#faction-favour-desc",
  "#node-description"
].join(", ");

/** The special effects. `animated` ones are split into letters when shown. */
export const TEXT_EFFECTS = [
  { id: "wave", label: "Wavy", icon: "fa-water", hint: "Letters bob up and down", animated: true },
  { id: "shake", label: "Shaky", icon: "fa-person-falling-burst", hint: "Letters tremble, for fear or rage", animated: true },
  { id: "glow", label: "Glowing", icon: "fa-sun", hint: "A soft golden glow" },
  { id: "arcane", label: "Arcane", icon: "fa-hat-wizard", hint: "Shifting magical colours" },
  { id: "ominous", label: "Ominous", icon: "fa-skull", hint: "Dark red and pulsing" },
  { id: "whisper", label: "Whisper", icon: "fa-comment-dots", hint: "Faint, small and quiet" },
  { id: "shout", label: "Shout", icon: "fa-bullhorn", hint: "LOUD capitals" },
  { id: "mark", label: "Highlight", icon: "fa-highlighter", hint: "A highlighter stroke" }
];
const FX_CLASSES = new Set(TEXT_EFFECTS.map((f) => `rk-fx-${f.id}`));

const TOOLS = [
  { cmd: "bold", icon: "fa-bold", label: "Bold (Ctrl+B)" },
  { cmd: "italic", icon: "fa-italic", label: "Italic (Ctrl+I)" },
  { cmd: "underline", icon: "fa-underline", label: "Underline (Ctrl+U)" },
  { cmd: "strikeThrough", icon: "fa-strikethrough", label: "Strikethrough" },
  { sep: true },
  { block: "h3", icon: "fa-heading", label: "Heading" },
  { block: "blockquote", icon: "fa-quote-left", label: "Quote" },
  { cmd: "insertUnorderedList", icon: "fa-list-ul", label: "Bulleted list" },
  { cmd: "insertOrderedList", icon: "fa-list-ol", label: "Numbered list" },
  { sep: true },
  { action: "link", icon: "fa-link", label: "Add a link" },
  { action: "fx", icon: "fa-wand-magic-sparkles", label: "Special effects", text: "Effects" },
  { sep: true },
  { action: "clear", icon: "fa-eraser", label: "Clear formatting" },
  { action: "html", icon: "fa-code", label: "Edit the HTML directly" }
];

/* ------------------------------------------------------------------ */
/* Cleaning                                                             */
/* ------------------------------------------------------------------ */

const ALLOWED = new Set([
  "P", "BR", "B", "STRONG", "I", "EM", "U", "S", "STRIKE", "H3", "H4", "BLOCKQUOTE",
  "UL", "OL", "LI", "A", "SPAN", "MARK", "TABLE", "THEAD", "TBODY", "TR", "TH", "TD", "HR"
]);

const escapeText = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Old plain-text entries (with line breaks, no tags) become paragraphs. */
function toHTML(value) {
  const v = String(value ?? "");
  if (!v.trim()) return "";
  if (/<\/?[a-z][\s\S]*>/i.test(v)) return v;
  return v
    .split(/\n{2,}/)
    .map((para) => `<p>${escapeText(para).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

/** Keeps the tags the editor makes (and tables, which some building
 *  effects use); drops everything else but its text. */
export function cleanHTML(html) {
  const tpl = document.createElement("template");
  tpl.innerHTML = html ?? "";
  const walk = (node) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === Node.COMMENT_NODE) {
        child.remove();
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      walk(child);
      let el = child;
      if (el.tagName === "DIV") {
        const p = document.createElement("p");
        p.append(...el.childNodes);
        el.replaceWith(p);
        el = p;
      }
      if (!ALLOWED.has(el.tagName)) {
        el.replaceWith(...el.childNodes);
        continue;
      }
      for (const attr of [...el.attributes]) {
        const keep =
          (el.tagName === "A" && attr.name === "href" && /^(https?:|mailto:|#|\/)/i.test(attr.value.trim())) ||
          (attr.name === "class" && el.tagName === "SPAN") ||
          (attr.name === "colspan" || attr.name === "rowspan");
        if (!keep) el.removeAttribute(attr.name);
      }
      if (el.tagName === "SPAN") {
        const fx = [...el.classList].filter((c) => FX_CLASSES.has(c));
        if (!fx.length) {
          el.replaceWith(...el.childNodes);
          continue;
        }
        el.className = fx.join(" ");
      }
      if (el.tagName === "A") {
        el.setAttribute("target", "_blank");
        el.setAttribute("rel", "noopener");
      }
    }
  };
  walk(tpl.content);
  const out = tpl.innerHTML.trim();
  const text = tpl.content.textContent.trim();
  if (!text && !/<(hr|table|img)/i.test(out)) return "";
  return out;
}

/* ------------------------------------------------------------------ */
/* The editor                                                           */
/* ------------------------------------------------------------------ */

let selectionWired = false;

/** Wraps every matching textarea under `root` in an editor. Safe to call
 *  again: textareas that already have one are skipped. */
export function mountRichText(root, selector = RICH_TEXT_SELECTOR) {
  if (!root) return;
  const targets = root.matches?.(selector) ? [root] : [...root.querySelectorAll(selector)];
  for (const textarea of targets) {
    if (textarea.tagName !== "TEXTAREA" || textarea.dataset.rte) continue;
    buildEditor(textarea);
  }
  if (!selectionWired) {
    selectionWired = true;
    document.addEventListener("selectionchange", updateActiveStates);
  }
}

function buildEditor(textarea) {
  textarea.dataset.rte = "1";

  // A <label> wrapped round the editor would steal every click inside it
  // and throw it at the hidden textarea, so it becomes a plain group.
  let fieldLabelText = "Text";
  const label = textarea.closest("label");
  if (label && label.contains(textarea)) {
    const group = document.createElement("div");
    group.className = `${label.className} rk-rte-field`.trim();
    group.setAttribute("role", "group");
    for (const attr of label.attributes) if (attr.name.startsWith("data-")) group.setAttribute(attr.name, attr.value);
    fieldLabelText = [...label.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent.trim()).join(" ").trim() || fieldLabelText;
    const caption = document.createElement("span");
    caption.className = "rk-rte-field__label";
    caption.id = `rk-rte-label-${foundry.utils.randomID()}`;
    for (const node of [...label.childNodes]) {
      if (node === textarea) continue;
      caption.appendChild(node);
    }
    group.append(caption);
    label.replaceWith(group);
    group.append(textarea);
    group.setAttribute("aria-labelledby", caption.id);
  }

  const wrap = document.createElement("div");
  wrap.className = "rk-rte";
  textarea.before(wrap);

  const bar = document.createElement("div");
  bar.className = "rk-rte__bar";
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", `Formatting for ${fieldLabelText}`);

  const area = document.createElement("div");
  area.className = "rk-rte__area";
  area.contentEditable = "true";
  area.setAttribute("role", "textbox");
  area.setAttribute("aria-multiline", "true");
  area.setAttribute("aria-label", fieldLabelText);
  area.spellcheck = true;
  const rows = Number(textarea.getAttribute("rows")) || 4;
  area.style.minHeight = `${Math.max(3, rows) * 1.55 + 1}em`;
  area.innerHTML = cleanHTML(toHTML(textarea.value));

  textarea.classList.add("rk-rte__source");
  textarea.hidden = true;
  textarea.setAttribute("aria-label", `${fieldLabelText} (HTML)`);

  for (const tool of TOOLS) {
    if (tool.sep) {
      const sep = document.createElement("span");
      sep.className = "rk-rte__sep";
      sep.setAttribute("aria-hidden", "true");
      bar.append(sep);
      continue;
    }
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "rk-rte__btn";
    btn.title = tool.label;
    btn.setAttribute("aria-label", tool.label);
    btn.tabIndex = bar.querySelector(".rk-rte__btn") ? -1 : 0;
    btn.innerHTML = `<i class="fa-solid ${tool.icon}" aria-hidden="true"></i>${tool.text ? `<span>${tool.text}</span>` : ""}`;
    if (tool.cmd) {
      btn.dataset.cmd = tool.cmd;
      btn.setAttribute("aria-pressed", "false");
    }
    if (tool.block) btn.dataset.block = tool.block;
    if (tool.action) btn.dataset.rteAction = tool.action;
    if (tool.action === "fx") {
      btn.setAttribute("aria-haspopup", "menu");
      btn.setAttribute("aria-expanded", "false");
    }
    if (tool.action === "html") btn.setAttribute("aria-pressed", "false");
    // Keep the text selection where it is when a button is pressed.
    btn.addEventListener("mousedown", (ev) => ev.preventDefault());
    bar.append(btn);
  }

  const menu = document.createElement("div");
  menu.className = "rk-rte__menu";
  menu.setAttribute("role", "menu");
  menu.hidden = true;
  menu.innerHTML = TEXT_EFFECTS.map(
    (fx) => `<button type="button" role="menuitem" class="rk-rte__fx" data-fx="${fx.id}" title="${fx.hint}">
      <i class="fa-solid ${fx.icon}" aria-hidden="true"></i>
      <span class="rk-fx-${fx.id} rk-fx-preview">${fx.label}</span>
      <small>${fx.hint}</small>
    </button>`
  ).join("");
  for (const b of menu.querySelectorAll("button")) b.addEventListener("mousedown", (ev) => ev.preventDefault());

  wrap.append(bar, menu, area);
  wrap.append(textarea);

  const editor = { wrap, bar, area, menu, textarea, savedRange: null };
  wireEditor(editor);
  animateRichText(area, { preview: true });
}

function sync(editor) {
  editor.textarea.value = cleanHTML(editor.area.innerHTML);
}

function wireEditor(editor) {
  const { bar, area, menu, textarea, wrap } = editor;

  area.addEventListener("focus", () => {
    try {
      document.execCommand("defaultParagraphSeparator", false, "p");
      document.execCommand("styleWithCSS", false, false);
    } catch {
      // older engines: the defaults are fine
    }
  });
  area.addEventListener("input", () => sync(editor));
  area.addEventListener("blur", () => sync(editor));

  // Pasting brings in plain text only, so nobody pastes a web page's styling.
  area.addEventListener("paste", (ev) => {
    const text = ev.clipboardData?.getData("text/plain");
    if (text == null) return;
    ev.preventDefault();
    document.execCommand("insertText", false, text);
  });

  // Ctrl+K adds a link; Escape closes the effects menu.
  area.addEventListener("keydown", (ev) => {
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "k") {
      ev.preventDefault();
      addLink(editor);
    }
  });

  // HTML mode keeps the textarea in step the other way round.
  // Typing in HTML mode, or code filling the field (Roll for inspiration),
  // keeps the editor in step. sync() sets the value without an event, so
  // this never loops.
  textarea.addEventListener("input", () => {
    area.innerHTML = cleanHTML(toHTML(textarea.value));
  });

  // Arrow keys move along the toolbar; Tab leaves it.
  bar.addEventListener("keydown", (ev) => {
    const buttons = [...bar.querySelectorAll(".rk-rte__btn")];
    const i = buttons.indexOf(document.activeElement);
    if (i === -1) return;
    let next = null;
    if (ev.key === "ArrowRight") next = buttons[(i + 1) % buttons.length];
    if (ev.key === "ArrowLeft") next = buttons[(i - 1 + buttons.length) % buttons.length];
    if (ev.key === "Home") next = buttons[0];
    if (ev.key === "End") next = buttons.at(-1);
    if (next) {
      ev.preventDefault();
      for (const b of buttons) b.tabIndex = -1;
      next.tabIndex = 0;
      next.focus();
    }
  });

  bar.addEventListener("click", (ev) => {
    const btn = ev.target.closest(".rk-rte__btn");
    if (!btn) return;
    ev.preventDefault();
    ev.stopPropagation();
    const htmlMode = !textarea.hidden;
    if (htmlMode && btn.dataset.rteAction !== "html") return;
    if (btn.dataset.cmd) {
      area.focus();
      document.execCommand(btn.dataset.cmd, false, null);
    } else if (btn.dataset.block) {
      area.focus();
      const current = closestBlock(area)?.tagName?.toLowerCase();
      document.execCommand("formatBlock", false, current === btn.dataset.block ? "p" : btn.dataset.block);
    } else if (btn.dataset.rteAction === "link") {
      addLink(editor);
      return;
    } else if (btn.dataset.rteAction === "fx") {
      toggleMenu(editor, menu.hidden);
      return;
    } else if (btn.dataset.rteAction === "clear") {
      area.focus();
      document.execCommand("removeFormat", false, null);
      unwrapFxInSelection(area);
      document.execCommand("formatBlock", false, "p");
    } else if (btn.dataset.rteAction === "html") {
      const toHtml = textarea.hidden;
      if (toHtml) sync(editor);
      else area.innerHTML = cleanHTML(toHTML(textarea.value));
      textarea.hidden = !toHtml;
      area.hidden = toHtml;
      btn.setAttribute("aria-pressed", String(toHtml));
      wrap.classList.toggle("is-html", toHtml);
      (toHtml ? textarea : area).focus();
      if (!toHtml) sync(editor);
      return;
    }
    sync(editor);
    area.dispatchEvent(new Event("input", { bubbles: true }));
    updateActiveStates();
  });

  menu.addEventListener("click", (ev) => {
    const item = ev.target.closest("[data-fx]");
    if (!item) return;
    ev.preventDefault();
    ev.stopPropagation();
    applyFx(editor, item.dataset.fx);
    toggleMenu(editor, false);
  });
  menu.addEventListener("keydown", (ev) => {
    const items = [...menu.querySelectorAll("[data-fx]")];
    const i = items.indexOf(document.activeElement);
    if (ev.key === "Escape") {
      ev.preventDefault();
      toggleMenu(editor, false);
      bar.querySelector('[data-rte-action="fx"]')?.focus();
    } else if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      ev.preventDefault();
      const d = ev.key === "ArrowDown" ? 1 : -1;
      items[(i + d + items.length) % items.length]?.focus();
    }
  });
}

function toggleMenu(editor, open) {
  const { menu, bar, area } = editor;
  const btn = bar.querySelector('[data-rte-action="fx"]');
  if (open) {
    const sel = window.getSelection();
    editor.savedRange = sel.rangeCount && area.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
    menu.hidden = false;
    btn?.setAttribute("aria-expanded", "true");
    const left = btn ? btn.offsetLeft : 0;
    menu.style.left = `${Math.max(0, Math.min(left, editor.wrap.clientWidth - 260))}px`;
    const close = (ev) => {
      if (menu.contains(ev.target) || btn?.contains(ev.target)) return;
      toggleMenu(editor, false);
      document.removeEventListener("mousedown", close, true);
    };
    setTimeout(() => document.addEventListener("mousedown", close, true), 0);
    if (!editor.savedRange || editor.savedRange.collapsed) {
      menu.dataset.empty = "1";
    } else delete menu.dataset.empty;
    menu.querySelector("[data-fx]")?.focus({ preventScroll: true });
  } else {
    menu.hidden = true;
    btn?.setAttribute("aria-expanded", "false");
  }
}

function restoreRange(editor) {
  const { area, savedRange } = editor;
  area.focus();
  if (!savedRange) return window.getSelection().rangeCount ? window.getSelection().getRangeAt(0) : null;
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(savedRange);
  return savedRange;
}

/** Wraps the selection in an effect, or takes it off again if the
 *  selection is already inside that effect. */
function applyFx(editor, id) {
  const cls = `rk-fx-${id}`;
  const range = restoreRange(editor);
  if (!range) return;
  const existing = closestFx(range.commonAncestorContainer, editor.area, cls);
  if (existing) {
    existing.replaceWith(...existing.childNodes);
  } else {
    if (range.collapsed) {
      ui.notifications?.info("Select some text first, then pick an effect.");
      return;
    }
    const span = document.createElement("span");
    span.className = cls;
    span.appendChild(range.extractContents());
    // Don't nest the same effect inside itself.
    for (const inner of span.querySelectorAll(`.${cls}`)) inner.replaceWith(...inner.childNodes);
    range.insertNode(span);
    const sel = window.getSelection();
    sel.removeAllRanges();
    const r = document.createRange();
    r.selectNodeContents(span);
    sel.addRange(r);
  }
  editor.savedRange = null;
  sync(editor);
  editor.area.dispatchEvent(new Event("input", { bubbles: true }));
}

function closestFx(node, area, cls) {
  let el = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
  while (el && el !== area) {
    if (cls ? el.classList?.contains(cls) : [...(el.classList ?? [])].some((c) => FX_CLASSES.has(c))) return el;
    el = el.parentElement;
  }
  return null;
}

function unwrapFxInSelection(area) {
  const sel = window.getSelection();
  if (!sel.rangeCount) return;
  const range = sel.getRangeAt(0);
  const around = closestFx(range.commonAncestorContainer, area);
  if (around) around.replaceWith(...around.childNodes);
  for (const span of area.querySelectorAll("span")) {
    if (range.intersectsNode(span) && [...span.classList].some((c) => FX_CLASSES.has(c))) span.replaceWith(...span.childNodes);
  }
}

function closestBlock(area) {
  const sel = window.getSelection();
  let el = sel.rangeCount ? sel.getRangeAt(0).startContainer : null;
  el = el?.nodeType === Node.ELEMENT_NODE ? el : el?.parentElement;
  while (el && el !== area) {
    if (/^(P|H3|H4|BLOCKQUOTE|LI)$/.test(el.tagName)) return el;
    el = el.parentElement;
  }
  return null;
}

async function addLink(editor) {
  const sel = window.getSelection();
  editor.savedRange = sel.rangeCount && editor.area.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
  const existing = editor.savedRange && editor.savedRange.commonAncestorContainer.parentElement?.closest?.("a");
  const url = await foundry.applications.api.DialogV2.prompt({
    window: { title: "Add a link" },
    content: `<div class="form-group"><label>Web address</label><input type="url" name="url" value="${existing?.getAttribute("href") ?? "https://"}" autofocus></div><p class="hint">Leave it empty to remove a link.</p>`,
    ok: { label: "Save", callback: (event, button) => button.form.elements.url.value.trim() },
    rejectClose: false
  }).catch(() => null);
  if (url === null || url === undefined) return;
  restoreRange(editor);
  if (!url || url === "https://") document.execCommand("unlink", false, null);
  else if (/^(https?:|mailto:)/i.test(url)) document.execCommand("createLink", false, url);
  else {
    ui.notifications?.warn("Links need to start with https://");
    return;
  }
  sync(editor);
  editor.area.dispatchEvent(new Event("input", { bubbles: true }));
}

function updateActiveStates() {
  const area = document.activeElement?.closest?.(".rk-rte__area");
  if (!area) return;
  const bar = area.parentElement.querySelector(".rk-rte__bar");
  for (const btn of bar.querySelectorAll("[data-cmd]")) {
    let on = false;
    try {
      on = document.queryCommandState(btn.dataset.cmd);
    } catch {
      on = false;
    }
    btn.setAttribute("aria-pressed", String(on));
  }
  const block = closestBlock(area)?.tagName?.toLowerCase();
  for (const btn of bar.querySelectorAll("[data-block]")) btn.classList.toggle("is-on", block === btn.dataset.block);
}

/* ------------------------------------------------------------------ */
/* Showing the effects                                                  */
/* ------------------------------------------------------------------ */

/** Splits wavy and shaky text into letters so each one can move on its
 *  own. Screen readers get the plain words instead of the letters.
 *  Call on anything that displays saved text; calling it twice is safe. */
export function animateRichText(root, { preview = false } = {}) {
  if (!root || preview) return;
  const el = root.jquery ? root[0] : root;
  if (!el?.querySelectorAll) return;
  for (const span of el.querySelectorAll(".rk-fx-wave, .rk-fx-shake")) {
    if (span.dataset.fxReady || span.closest(".rk-rte__area")) continue;
    span.dataset.fxReady = "1";
    const text = span.textContent;
    const letters = document.createElement("span");
    letters.setAttribute("aria-hidden", "true");
    let i = 0;
    for (const ch of text) {
      if (/\s/.test(ch)) {
        letters.append(ch);
        continue;
      }
      const s = document.createElement("span");
      s.className = "rk-fx-ch";
      s.style.setProperty("--i", String(i++));
      s.textContent = ch;
      letters.append(s);
    }
    const sr = document.createElement("span");
    sr.className = "rk-fx-sr";
    sr.textContent = text;
    span.replaceChildren(sr, letters);
  }
}

/** Replaces the text in a field, whether or not it has the editor on it,
 *  and fires "input" so unsaved-change tracking notices. */
export function setRichTextValue(textarea, html) {
  if (!textarea) return;
  const clean = cleanHTML(toHTML(String(html ?? "")));
  textarea.value = clean;
  const area = textarea.previousElementSibling?.querySelector?.(".rk-rte__area");
  if (area) area.innerHTML = clean;
  textarea.dispatchEvent(new Event("input", { bubbles: true }));
}
