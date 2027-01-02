/* ------------------------------------------------------------------ */
/* Decide: who holds which role, what everyone has picked this turn,    */
/* and the banners that show it.                                        */
/*                                                                      */
/* The saved state looks like this:                                     */
/*   { seats: { [domainId]: { user, picks: [{ title, cost }], sealed } },*/
/*     ops: [ids of the last few changes] }                             */
/* ------------------------------------------------------------------ */
import {
  getDomains,
  getUniversalActions,
  getBonusActionSlots,
  getKingdomState,
  getClaimedHexes,
  getFestivalCost,
  isDomainResearchUnlocked
} from "./data.js";
import { favourActions } from "./factions.js";
import { firstAction, firstCost, lesson } from "./tutorial.js";
export { shortRole } from "./role-name.js";

/* ------------------------------------------------------------------ */
/* The rules, kept separate from the screen so they can be tested       */
/* ------------------------------------------------------------------ */

export const EMPTY_SEAT = Object.freeze({ user: null, picks: [], sealed: false });

export function seatOf(state, domainId) {
  return { ...EMPTY_SEAT, ...(state?.seats?.[domainId] ?? {}) };
}

export function actionsSpent(seat) {
  return (seat.picks ?? []).reduce((sum, p) => sum + p.cost, 0);
}

/** The role a user holds, or null. */
export function roleHeldBy(state, userId) {
  return Object.keys(state?.seats ?? {}).find((id) => state.seats[id]?.user === userId) ?? null;
}

/** Whether this user may change this role's picks. An empty role is open
 *  to anyone who hasn't already hung actions somewhere else. */
export function mayUseSeat(state, domainId, userId, rules) {
  if (rules.isGM(userId)) return true;
  const seat = seatOf(state, domainId);
  if (seat.user && rules.userExists(seat.user)) return seat.user === userId;
  const other = roleHeldBy(state, userId);
  return !other || other === domainId || !seatOf(state, other).picks.length;
}

/**
 * Applies one change and returns the new state, or null if it isn't
 * allowed. rules = { slotsFor(domainId), jobsFixed, costsFor(domainId, title), isGM(userId),
 * userExists(userId) }. Never touches the state it was given.
 */
export function reduceDecide(state, op, rules) {
  const seats = { ...(state?.seats ?? {}) };
  const id = op.domainId;
  const seat = seatOf(state, id);
  const done = (next) => {
    seats[id] = next;
    return { ...state, seats, ops: [...(state?.ops ?? []), op.id].slice(-40) };
  };

  if (op.type === "assign") {
    if (!rules.isGM(op.user)) return null;
    const holder = op.holder && rules.userExists(op.holder) ? op.holder : null;
    if (holder) {
      for (const other of Object.keys(seats)) {
        if (other !== id && seats[other]?.user === holder) seats[other] = { ...seatOf(state, other), user: null };
      }
    }
    return done({ ...seat, user: holder });
  }

  if (!mayUseSeat(state, id, op.user, rules)) return null;
  if (rules.jobsFixed && !rules.isGM(op.user) && seat.user !== op.user) return null;

  if (op.type === "take") {
    if (seat.user && rules.userExists(seat.user)) return null;
    for (const other of Object.keys(seats)) {
      if (other !== id && seats[other]?.user === op.user) seats[other] = { ...seatOf(state, other), user: null };
    }
    return done({ ...seat, user: op.user });
  }

  if (op.type === "add") {
    if (seat.sealed) return null;
    const costs = rules.costsFor(id, op.title);
    if (!costs?.length) return null;
    const cost = costs.includes(op.cost) ? op.cost : costs[0];
    // An action with a choice of cost is only taken once, so adding it
    // again swaps the amount.
    const kept = costs.length > 1 ? seat.picks.filter((p) => p.title !== op.title) : seat.picks;
    if (actionsSpent({ picks: kept }) + cost > rules.slotsFor(id)) return null;
    let user = seat.user && rules.userExists(seat.user) ? seat.user : null;
    if (!user && !rules.isGM(op.user)) {
      const other = roleHeldBy(state, op.user);
      if (other && other !== id) seats[other] = { ...seatOf(state, other), user: null };
      user = op.user;
    }
    return done({ ...seat, user, picks: [...kept, { title: op.title, cost }] });
  }

  if (op.type === "remove") {
    if (seat.sealed) return null;
    let at = Number(op.index);
    if (seat.picks[at]?.title !== op.title) at = seat.picks.map((p) => p.title).lastIndexOf(op.title);
    if (at < 0) return null;
    return done({ ...seat, picks: seat.picks.filter((_, i) => i !== at) });
  }

  if (op.type === "seal") {
    if (seat.sealed || !seat.picks.length) return null;
    return done({ ...seat, sealed: true });
  }

  if (op.type === "unseal") {
    if (!seat.sealed) return null;
    return done({ ...seat, sealed: false });
  }
  return null;
}

/** A fresh turn: everyone keeps their role, nobody has picked anything. */
export function clearPicks(state) {
  const seats = {};
  for (const [id, s] of Object.entries(state?.seats ?? {})) if (s?.user) seats[id] = { user: s.user, picks: [], sealed: false };
  return { seats, ops: [] };
}

/** Actions each role gets a turn: three, plus one per finished Obelisk,
 *  less any an unhappy faction cost them at the end of last turn. */
export function totalActions() {
  const n = lesson();
  return n === 1 || n === 2 ? 3 : Math.max(1, 3 + getBonusActionSlots() - (Number(getKingdomState().fewerActions) || 0));
}
/** The tutorial's first turn has room for a single action. */
export const slotsFor = (domainId) => (lesson() === 1 ? firstCost(domainId) : totalActions());

export function visibleDomains() {
  const list = getDomains().filter((d) => !d.researchLocked || isDomainResearchUnlocked(d.id));
  return lesson() === 1 ? list.map((d) => ({ ...d, abilities: [firstAction(d)].filter(Boolean) })) : list;
}

export function generalActions() {
  return lesson() === 1 ? [] : [...getUniversalActions(), ...favourActions()];
}

export function liveRules() {
  const domains = visibleDomains();
  const general = generalActions();
  return {
    slotsFor,
    // the GM hands the jobs out for the tutorial's first two turns
    jobsFixed: [1, 2].includes(lesson()),
    isGM: (id) => !!game.users?.get(id)?.isGM,
    userExists: (id) => !!game.users?.get(id),
    costsFor: (domainId, title) => {
      const a = domains.find((d) => d.id === domainId)?.abilities?.find((x) => x.title === title) ?? general.find((x) => x.title === title);
      return a ? (a.costs?.length ? a.costs : [1]) : null;
    }
  };
}

/* ------------------------------------------------------------------ */
/* Pictures                                                             */
/* ------------------------------------------------------------------ */
/* What an action does to the coffers                                   */
/* ------------------------------------------------------------------ */

/** KW an action is known to cost or earn. Some are worked out by their own
 *  buttons later in the turn, so they're read from the live rules here. */
export function knownKw(ability, claimsBefore = 0) {
  if (Number(ability?.kwEffect)) return Number(ability.kwEffect);
  if (ability?.title === "Claim a Hex") return -(1 + Math.floor((getClaimedHexes().length + claimsBefore) / 3));
  if (ability?.title === "Host a Festival") return -getFestivalCost();
  switch (ability?.interactionType) {
    case "expedite-labour":
      return -2;
    case "level-up-store":
      return -3;
    case "wartime-efforts":
      return 2;
    default:
      return 0;
  }
}

/** What taking the same action several times comes to. Claiming gets dearer
 *  as the kingdom grows, so each one is priced after the one before it. */
export function kwForTimes(ability, times) {
  let sum = 0;
  for (let i = 0; i < times; i++) sum += knownKw(ability, i);
  return sum;
}

/* ------------------------------------------------------------------ */
/* Who's who                                                            */
/* ------------------------------------------------------------------ */

export function holderOf(seat) {
  const user = seat.user ? game.users?.get(seat.user) : null;
  if (!user) return null;
  const actor = user.character ?? null;
  const token = actor?.prototypeToken?.texture?.src;
  const blank = (src) => !src || /mystery-man|default-icons/i.test(src) || /\.(webm|mp4|m4v)$/i.test(src);
  const art = [token, actor?.img, user.avatar].find((src) => !blank(src)) ?? "";
  return { id: user.id, name: actor?.name ?? user.name, art };
}
