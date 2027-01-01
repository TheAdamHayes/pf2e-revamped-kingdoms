/* Bits every configuration desk shares. */
export const row = (on) => ({ cur: on ? "true" : "false", bg: on ? "#F1E6C8" : "#BFAD80", sh: on ? "inset 0 0 0 3px #E8B651" : "none" });
export const tog = (w, on, pick) => ({ key: w, w, on: String(!!on), bg: on ? "#F4EAC9" : "rgba(201,165,126,.75)", sh: on ? "inset 0 0 0 3px #1A1C1E" : "none", bd: on ? "#E8B651" : "#6a5a38", dk: on ? "#3b3124" : "transparent", ink: on ? "#F4E9C0" : "#b3ab92", pick });
export const clone = (v) => foundry.utils.deepClone(v);

/** Foundry's own picture chooser. */
export function pickImage(current, then) {
  const Picker = foundry.applications.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
  new Picker({ type: "image", current: current || "", callback: then }).render(true);
}
