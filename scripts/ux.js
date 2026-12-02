/* ------------------------------------------------------------------ */
/* Small shared UX helpers: keeping scroll positions across re-renders, */
/* an undo toast, and keyboard shortcuts for searchable lists.          */
/* ------------------------------------------------------------------ */

/** Walks every element under root with a stable name for each, so the
 *  same scrolling box can be found again after Foundry redraws the window.
 *  Names come from the element's tag, classes and aria-label, plus a
 *  count for repeats. */
function eachKeyed(root, fn) {
  const counts = new Map();
  for (const el of root.querySelectorAll("*")) {
    const base = el.dataset.scrollKey ?? `${el.tagName}.${[...el.classList].filter((c) => !c.startsWith("is-")).sort().join(".")}|${el.getAttribute("aria-label") ?? ""}`;
    const n = counts.get(base) ?? 0;
    counts.set(base, n + 1);
    fn(el, `${base}#${n}`);
  }
}

/** Records the scroll position of everything scrolled inside root. */
export function captureScroll(root) {
  const saved = new Map();
  if (!root) return saved;
  eachKeyed(root, (el, key) => {
    if (el.scrollTop > 0 || el.scrollLeft > 0) saved.set(key, { top: el.scrollTop, left: el.scrollLeft });
  });
  return saved;
}

/** Puts scroll positions back. skip(el) can leave some boxes at the top. */
export function restoreScroll(root, saved, skip = () => false) {
  if (!root || !saved?.size) return;
  eachKeyed(root, (el, key) => {
    const pos = saved.get(key);
    if (!pos || skip(el)) return;
    el.scrollTop = pos.top;
    el.scrollLeft = pos.left;
  });
}

/* ------------------------------------------------------------------ */
/* Undo toast                                                           */
/* ------------------------------------------------------------------ */

let activeToast = null;

/**
 * Shows "Deleted X. Undo" at the bottom of a window for a few seconds.
 * Ctrl+Z also undoes while it's showing.
 */
export function showUndoToast(host, message, onUndo, { seconds = 8 } = {}) {
  activeToast?.dismiss();
  if (!host) return;
  const toast = document.createElement("div");
  toast.className = "rk-toast";
  toast.setAttribute("role", "status");
  toast.innerHTML = `<i class="fa-solid fa-trash-can" aria-hidden="true"></i><span class="rk-toast__msg"></span><button type="button" class="rk-toast__undo">Undo <kbd>Ctrl+Z</kbd></button><button type="button" class="rk-toast__close" aria-label="Dismiss"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button><span class="rk-toast__timer" style="animation-duration:${seconds}s" aria-hidden="true"></span>`;
  toast.querySelector(".rk-toast__msg").textContent = message;
  // On the window itself, not its content, so a redraw doesn't wipe it.
  host.append(toast);
  requestAnimationFrame(() => toast.classList.add("is-in"));

  let done = false;
  const dismiss = () => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    document.removeEventListener("keydown", onKey, true);
    toast.classList.remove("is-in");
    setTimeout(() => toast.remove(), 200);
    if (activeToast?.toast === toast) activeToast = null;
  };
  const undo = async () => {
    if (done) return;
    dismiss();
    await onUndo();
  };
  const onKey = (ev) => {
    if ((ev.ctrlKey || ev.metaKey) && !ev.shiftKey && ev.key.toLowerCase() === "z") {
      const t = ev.target;
      if (t?.closest?.("input, textarea, [contenteditable='true']")) return; // let text fields undo their own typing
      ev.preventDefault();
      ev.stopPropagation();
      undo();
    }
  };
  toast.querySelector(".rk-toast__undo").addEventListener("click", undo);
  toast.querySelector(".rk-toast__close").addEventListener("click", dismiss);
  document.addEventListener("keydown", onKey, true);
  const timer = setTimeout(dismiss, seconds * 1000);
  activeToast = { toast, dismiss };
}

/* ------------------------------------------------------------------ */
/* Searchable lists                                                     */
/* ------------------------------------------------------------------ */

/**
 * Keyboard for the side lists: "/" jumps to the search box, Escape clears
 * it, the arrow keys move between rows, Home/End jump to the ends.
 * Returns a cleanup function.
 */
export function wireListKeys(root) {
  const onKey = (ev) => {
    const t = ev.target;
    const typing = t?.closest?.("input, textarea, select, [contenteditable='true']");
    if (ev.key === "/" && !typing && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      const search = [...root.querySelectorAll(".kc-search__input")].find((s) => s.offsetParent !== null);
      if (search) {
        ev.preventDefault();
        search.focus();
        search.select();
      }
      return;
    }
    if (t?.classList?.contains("kc-search__input")) {
      if (ev.key === "Escape" && t.value) {
        ev.preventDefault();
        ev.stopPropagation();
        t.value = "";
        t.dispatchEvent(new Event("input", { bubbles: true }));
      } else if (ev.key === "ArrowDown") {
        const first = visibleRows(t.closest(".kc-list"))[0];
        if (first) {
          ev.preventDefault();
          first.focus();
        }
      }
      return;
    }
    if (!t?.classList?.contains("kc-item__main")) return;
    const rows = visibleRows(t.closest(".kc-list"));
    const i = rows.indexOf(t);
    let next = null;
    if (ev.key === "ArrowDown") next = rows[i + 1];
    else if (ev.key === "ArrowUp") next = rows[i - 1] ?? t.closest(".kc-list")?.querySelector(".kc-search__input");
    else if (ev.key === "Home") next = rows[0];
    else if (ev.key === "End") next = rows.at(-1);
    if (next) {
      ev.preventDefault();
      next.focus();
      next.scrollIntoView?.({ block: "nearest" });
    }
  };
  root.addEventListener("keydown", onKey);
  return () => root.removeEventListener("keydown", onKey);
}

function visibleRows(list) {
  if (!list) return [];
  return [...list.querySelectorAll(".kc-item:not([hidden]) > .kc-item__main")];
}

/** Number boxes select their contents on focus, so typing replaces the value. */
export function selectNumbersOnFocus(root) {
  for (const input of root.querySelectorAll('input[type="number"]')) {
    if (input.dataset.rkSelect) continue;
    input.dataset.rkSelect = "1";
    input.addEventListener("focus", () => requestAnimationFrame(() => input.select?.()));
  }
}

/**
 * Swaps browser title tooltips (slow, plain, easy to miss) for Foundry's
 * own tooltips, which show quickly and match the game. Buttons that only
 * have an icon keep the text as their accessible name.
 */
export function upgradeTooltips(root) {
  if (!root || !game?.tooltip) return;
  for (const el of root.querySelectorAll("[title]")) {
    if (el.tagName === "OPTION" || el.tagName === "IFRAME" || el.dataset.tooltip) continue;
    const text = el.getAttribute("title");
    if (!text) continue;
    if (!el.getAttribute("aria-label") && !el.textContent.trim()) el.setAttribute("aria-label", text);
    el.dataset.tooltip = text.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    if (!el.dataset.tooltipDirection) el.dataset.tooltipDirection = "UP";
    el.removeAttribute("title");
  }
}
