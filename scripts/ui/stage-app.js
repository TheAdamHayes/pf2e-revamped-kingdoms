/* A Foundry window holding one 1440-wide stage that a View draws on. */
const { ApplicationV2 } = foundry.applications.api;
export const WIDE = 1440;
export const TALL = 1060;
const TITLE_BAR = 36;

export class StageApp extends ApplicationV2 {
  static DEFAULT_OPTIONS = { classes: ["rk-window"], window: { resizable: true }, position: { width: 1100, height: 846 } };

  /** However it gets opened, it's as big as the screen comfortably allows,
   *  in the shape of the stage, unless a size was asked for. */
  constructor(options = {}) {
    if (!options.position?.width && !options.position?.height) {
      const z = Math.min((window.innerWidth * 0.94) / WIDE, (window.innerHeight * 0.95 - TITLE_BAR) / TALL, 1.35);
      options = { ...options, position: { ...options.position, width: Math.round(WIDE * z), height: Math.round(TALL * z) + TITLE_BAR } };
    }
    super(options);
  }

  async _renderHTML() {
    return null;
  }

  /** The stage draws itself and keeps itself up to date, so Foundry only
   *  has to give it somewhere to stand. */
  _replaceHTML(result, content) {
    if (this.stage?.isConnected && content.contains(this.stage)) return this.view.redraw();
    this.stage = document.createElement("div");
    this.stage.className = "rk-stage";
    content.replaceChildren(this.stage);
    this.view.mount(this.stage);
    this.sizer?.disconnect();
    this.sizer = new ResizeObserver(() => this.#fit(content));
    this.sizer.observe(content);
    this.#fit(content);
  }

  /** Shrinks or grows the stage to fill the window without stretching it. */
  #fit(content) {
    const w = content.clientWidth;
    const h = content.clientHeight;
    if (!w || !h) return;
    const z = Math.min(w / WIDE, h / TALL);
    this.stage.style.transform = `translate(${Math.round((w - WIDE * z) / 2)}px, ${Math.round((h - TALL * z) / 2)}px) scale(${z})`;
  }

  _onClose(options) {
    super._onClose?.(options);
    this.sizer?.disconnect();
  }
}
