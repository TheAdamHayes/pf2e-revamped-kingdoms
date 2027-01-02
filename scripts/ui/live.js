/* One reading of the kingdom for one drawing of the screen, so nothing
   has to be copied out of the saved settings more than once. */
import * as D from "../data.js";
import { visibleDomains, seatOf, slotsFor, generalActions } from "../decide.js";
import { computeDistrictIncome } from "../income.js";
import { tradeIncomeRows } from "../factions.js";
import { crestOf, readEmblems } from "./shared.js";
import { landIncome } from "../map-ops.js";

export function readKingdom(decide) {
  const domains = D.getDomains();
  readEmblems(domains);
  const L = {
    me: game.user.id,
    isGM: game.user.isGM,
    kingdom: D.getKingdomState(),
    factions: D.getFactions(),
    resolve: D.getResolveState(),
    decide: decide ?? D.getDecideState(),
    domains: visibleDomains(),
    allDomains: domains,
    general: generalActions(),
    slotsFor,
    turn: D.getKingdomTurn(),
    buildings: D.getBuildings(),
    placed: D.getPlacedBuildings(),
    nodes: D.getResearchNodes(),
    goal: D.getResearchGoal(),
    rp: D.getResearchPoints(),
    taxes: D.getFactionTaxes(),
    petitions: D.getPetitions(),
    keyId: game.settings.get(D.MODULE_ID, "eventKeyPerson"),
    atWar: D.getAtWar()
  };
  L.present = L.factions.filter((f) => f.present);
  L.crests = new Map(L.factions.map((f) => [f.id, crestOf(f)]));
  L.seat = (id) => seatOf(L.decide, id);
  L.mySeat = L.domains.find((d) => L.seat(d.id).user === L.me)?.id ?? null;
  const districts = computeDistrictIncome({ placed: L.placed, defs: L.buildings });
  const defs = new Map(L.buildings.map((b) => [b.id, b]));
  let storage = 0;
  for (const p of L.placed) {
    const def = defs.get(p.buildingId);
    if ((def?.storageCapacity ?? 0) > 0 && (p.storedKw ?? 0) >= def.storageCapacity) storage += def.storageBonusKw ?? 0;
  }
  const trade = tradeIncomeRows(L.factions);
  const land = landIncome();
  L.income = { base: Number(L.kingdom.kwDelta) || 0, districts: [...districts.rows, ...land], storage, trade };
  L.perTurn = L.income.base + districts.total + land.reduce((n, r) => n + r.total, 0) + storage + trade.reduce((n, r) => n + r.total, 0);
  return L;
}
