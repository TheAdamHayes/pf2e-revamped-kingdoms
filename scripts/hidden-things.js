/* Things waiting to be found on the map, and the drawings for them. The
   land letters: P plains, F forest, H hills, M mountains, S swamp,
   W water, o road, r river. */
export const DEFAULT_HIDDEN_KINDS = [
  {
    "id": "mine",
    "name": "Gold Mine",
    "does": "kw",
    "amount": 1,
    "eachTurn": true,
    "land": "HM",
    "far": 0,
    "text": "You found a gold mine!",
    "mark": "mine"
  },
  {
    "id": "ambush",
    "name": "Ambush!",
    "does": "fight",
    "amount": 0,
    "eachTurn": false,
    "land": "PFo",
    "far": 0,
    "text": "Something's lurking around here. Roll initiative...",
    "mark": "ambush"
  },
  {
    "id": "lair",
    "name": "Monster Lair",
    "does": "fight",
    "amount": 0,
    "eachTurn": false,
    "land": "MSF",
    "far": 1,
    "text": "You're cooked. Roll initiative.",
    "mark": "lair"
  },
  {
    "id": "hunt",
    "name": "Hunting Grounds",
    "does": "kw",
    "amount": 1,
    "eachTurn": true,
    "land": "FP",
    "far": 0,
    "text": "You find herds of animals grazing casually.",
    "mark": "hunt"
  },
  {
    "id": "fish",
    "name": "Good Fishing",
    "does": "kw",
    "amount": 1,
    "eachTurn": true,
    "land": "Wr",
    "far": 0,
    "text": "A prime day to fish.",
    "mark": "fish"
  },
  {
    "id": "wood",
    "name": "Old Growth",
    "does": "kw",
    "amount": 3,
    "eachTurn": false,
    "land": "F",
    "far": 0,
    "text": "You find a set of trees that show signs of age.",
    "mark": "wood"
  },
  {
    "id": "ruins",
    "name": "Ruins",
    "does": "rp",
    "amount": 2,
    "eachTurn": false,
    "land": "PHSF",
    "far": 1,
    "text": "Forgotten memories of an old civilisation.",
    "mark": "ruins"
  },
  {
    "id": "stones",
    "name": "Standing Stones",
    "does": "rp",
    "amount": 1,
    "eachTurn": true,
    "land": "PH",
    "far": 0,
    "text": "Remains of an old ritual grounds.",
    "mark": "stones"
  },
  {
    "id": "folk",
    "name": "Lost Travellers",
    "does": "faction:settlers",
    "amount": 1,
    "eachTurn": false,
    "land": "PHo",
    "far": 0,
    "text": "You find a friendly bunch of lost travellers.",
    "mark": "folk"
  },
  {
    "id": "bog",
    "name": "Sinking Ground",
    "does": "kw",
    "amount": -2,
    "eachTurn": false,
    "land": "S",
    "far": 0,
    "text": "The ground is sinking...",
    "mark": "bog"
  }
];

/** Line drawings, 48 by 48. */
export const MARKS = {
  "mine": "M9 41 L31 19 M12 44 L34 22 M9 41 L12 44 M19 8 C29 7 41 14 45 31 C38 22 30 16 19 14 Z M4 45 L9 36 L15 45 M32 45 L37 37 L45 45",
  "ambush": "M6 5 L33 32 L30 35 L5 8 Z M42 5 L15 32 L18 35 L43 8 Z M26 39 L37 28 M22 39 L11 28 M33 34 L42 43 M15 34 L6 43",
  "lair": "M9 5 C15 17 16 29 9 43 C20 32 22 17 9 5 Z M21 5 C27 17 28 29 21 43 C32 32 34 17 21 5 Z M33 5 C39 17 40 29 33 43 C44 32 46 17 33 5 Z",
  "hunt": "M24 45 V33 C13 33 8 25 8 8 M24 33 C35 33 40 25 40 8 M10 21 C5 19 3 14 4 9 M15 29 C14 21 16 14 20 10 M38 21 C43 19 45 14 44 9 M33 29 C34 21 32 14 28 10",
  "fish": "M4 24 C11 11 27 11 36 24 C27 37 11 37 4 24 Z M36 24 L45 14 C42 21 42 27 45 34 Z M12 21 V22 M19 17 C22 21 22 27 19 31 M26 18 C28 22 28 26 26 30",
  "ruins": "M3 44 H45 M9 44 V18 H19 V44 M6 18 H22 M6 13 L21 11 V18 M12 22 V40 M16 22 V40 M28 44 V28 L32 23 L35 29 L38 26 V44 M31 32 V40 M35 33 V40",
  "stones": "M7 44 L9 18 H18 L17 44 Z M31 44 L30 18 H39 L41 44 Z M5 9 L42 7 L44 16 L6 18 Z M2 44 H46",
  "wood": "M20 45 C22 37 22 32 21 27 M28 45 C26 37 26 32 27 27 M17 45 H31 M24 3 C33 3 39 9 37 15 C44 19 40 28 32 26 C28 30 20 30 16 26 C8 28 4 19 11 15 C9 9 15 3 24 3 Z M18 14 C20 11 24 11 26 13 M28 20 C31 18 33 19 34 21",
  "folk": "M24 8 L44 43 H4 Z M24 8 L17 43 M24 8 L31 43 M24 8 L29 2 M24 8 L19 2",
  "bog": "M3 38 C9 33 13 42 19 38 C25 33 29 42 35 38 C39 35 42 38 45 37 M13 32 V14 M13 14 C9.5 14 9.5 4 13 4 C16.5 4 16.5 14 13 14 M25 32 V18 M25 18 C21.5 18 21.5 8 25 8 C28.5 8 28.5 18 25 18 M34 32 C34 26 37 21 42 18"
};
export const COMBAT_MARK = "M20 1 C8.5 1 2 9 2 19 C2 25 4.5 28.5 8 30.5 L8.5 36 L12 37 L12.5 43 L16.5 43 L16.5 38.5 L18.5 38.5 L18.5 43 L21.5 43 L21.5 38.5 L23.5 38.5 L23.5 43 L27.5 43 L28 37 L31.5 36 L32 30.5 C35.5 28.5 38 25 38 19 C38 9 31.5 1 20 1 Z M7.5 19.5 L16.5 17 C18 21 16.5 26 12 26.5 C8.5 26.5 7 23 7.5 19.5 Z M32.5 19.5 L23.5 17 C22 21 23.5 26 28 26.5 C31.5 26.5 33 23 32.5 19.5 Z M20 25.5 L23 32 L20.5 31 L19.5 31 L17 32 Z";
