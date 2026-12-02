/* ------------------------------------------------------------------ */
/* Merchants' credit: an automated mood ladder                          */
/*                                                                      */
/* A faction whose "Automated ladder" is set to Merchants' credit has   */
/* these steps run by the module (they stack, like every ladder):       */
/*   +3  once per turn, build one building at half price (rounded up),  */
/*       except Milestone Obelisks                                      */
/*   +2  end the turn up to 5 KW in debt with no debt mood penalty      */
/*   +1  +1 KW at the end of the turn                                   */
/*   -1  -1 KW at the end of the turn                                   */
/*   -2  end the turn in debt: lose 2 more KW                           */
/* The shop discount (+3) and the -3 step are still read at the table.  */
/* ------------------------------------------------------------------ */

import { getFactions, getKingdomState, getKingdomTurn, escapeHTML } from "./data.js";
import { clampHappiness } from "./factions.js";

export const CREDIT_LIMIT = 5;
export const LOAN_CALL = 2;

export const LADDER_RULES = [
  { id: "", label: "None: the ladder is read at the table", hint: "Nothing on this ladder is applied for you." },
  {
    id: "merchant-credit",
    label: "Merchants' credit (automated)",
    hint: "±1 KW at the end of the turn; +2 lets you end up to 5 KW in debt with no mood penalty; -2 loses 2 more KW when you end in debt; +3 gives one half-price building a turn."
  }
];

/** The ladder text that goes with the automated rule. */
export { MERCHANT_CREDIT_LADDER } from "./data.js";

/** The present faction running the credit rule, or null. */
export function creditFaction(factions = getFactions()) {
  return factions.find((f) => f.present && f.ladderRule === "merchant-credit") ?? null;
}

export function creditStep(faction) {
  return faction ? clampHappiness(faction, faction.happiness ?? 0) : 0;
}

/** Milestone Obelisks (anything granting a permanent action) never get the deal. */
export function halfPriceEligible(building) {
  return !!building && !building.grantsBonusActionSlot && !/obelisk/i.test(building.name ?? "");
}

/** Whether the +3 half-price build is on offer right now. */
export function halfPriceOffer(factions = getFactions()) {
  const f = creditFaction(factions);
  if (!f || creditStep(f) < 3) return null;
  const used = getKingdomState().merchantDeal;
  if (used?.turn === getKingdomTurn()) return null;
  return f;
}

export function halfPrice(cost) {
  return Math.ceil((Number(cost) || 0) / 2);
}

/** Marks the deal as used this turn. Returns the state to save. */
export function markDealUsed(state, { name, saved }) {
  state.merchantDeal = { turn: getKingdomTurn(), name, saved };
  return state;
}

/**
 * Runs the KW side of the ladder at End Turn. Mutates kingdomState.kw and
 * returns report rows plus whether the debt mood penalty is waived.
 * Call it after income and before the debt check.
 */
export function applyCreditAtEndTurn(kingdomState, factions = getFactions(), turn = getKingdomTurn()) {
  const rows = [];
  const f = creditFaction(factions);
  const result = { rows, waivePenalty: false, kwChange: 0, faction: f };

  // Report the half-price deal if it was used this turn.
  const deal = kingdomState.merchantDeal;
  if (deal?.turn === turn) {
    rows.push({ icon: "fa-tags", label: "Half-price deal from the Merchants", detail: `${deal.name}: saved ${deal.saved} KW`, tone: "good", section: "news" });
  }
  if (!f) return result;
  const h = creditStep(f);
  const name = f.name;
  const poss = /s$/i.test(name) ? `${name}'` : `${name}'s`;
  const midPoss = poss.replace(/^The /, "the ");

  if (h >= 1) {
    kingdomState.kw += 1;
    result.kwChange += 1;
    rows.push({ icon: "fa-coins", label: `${name} are pleased`, value: 1, unit: "KW", tone: "good", section: "income" });
  } else if (h <= -1) {
    kingdomState.kw -= 1;
    result.kwChange -= 1;
    rows.push({ icon: "fa-coins", label: `${name} are unhappy`, value: -1, unit: "KW", tone: "bad", section: "income" });
  }

  if (h <= -2 && kingdomState.kw < 0) {
    kingdomState.kw -= LOAN_CALL;
    result.kwChange -= LOAN_CALL;
    rows.push({ icon: "fa-file-invoice-dollar", label: `${name} called in a loan`, value: -LOAN_CALL, unit: "KW", tone: "bad", section: "income" });
  }

  if (h >= 2 && kingdomState.kw < 0) {
    if (kingdomState.kw >= -CREDIT_LIMIT) {
      result.waivePenalty = true;
      rows.push({
        icon: "fa-handshake",
        label: `${poss} line of credit`,
        detail: `${-kingdomState.kw} of ${CREDIT_LIMIT} KW used: no mood penalty for debt`,
        tone: "good",
        section: "news"
      });
    } else {
      rows.push({
        icon: "fa-handshake-slash",
        label: `Past ${midPoss} credit limit`,
        detail: `${-kingdomState.kw} KW in debt; the line of credit only covers ${CREDIT_LIMIT}`,
        tone: "bad",
        section: "news"
      });
    }
  }
  return result;
}

/** Short HTML line for the build picker. */
export function dealBadgeHTML(faction) {
  return `<div class="pf2e-rk-bpicker__deal"><i class="fa-solid fa-tags" aria-hidden="true"></i> ${escapeHTML(faction.name)} are delighted: your first building this turn can be half price (not Milestone Obelisks).</div>`;
}
