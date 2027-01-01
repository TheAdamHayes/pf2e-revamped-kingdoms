/** "The Warden" without the "The". */
export const shortRole = (name) => String(name ?? "").replace(/^the\s+/i, "");
