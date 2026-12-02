/* Random event seeds for the "Roll for inspiration" button in the
   Events editor. Three tables: who's involved, what's going on, and a
   twist. Rolled together they give the GM a starting point, not a
   finished event. Written for the Stolen Lands but generic enough to
   reuse anywhere. */

export const WHO = [
  "A band of trappers from the Narlmarches",
  "A retired Aldori swordlord",
  "The miller's three grown daughters",
  "A bard from Pitax with a letter nobody trusts",
  "A clan of kobolds from the hills",
  "A young priest of Erastil",
  "A crew of dwarven stonemasons",
  "The kingdom's newest tax collector",
  "A hermit who says he owns the river",
  "A wagon train of families from Brevoy",
  "A centaur scout, far from home",
  "An over-eager young noble",
  "A gnome with a cart full of clockwork",
  "Two feuding innkeepers",
  "A mud-caked messenger from the border fort"
];

export const TROUBLE = [
  {
    title: "Blight in the Fields",
    text: "brings word that the eastern fields went grey overnight, and the rot is spreading.",
    choices: ["Open the granaries", "Burn the fields and start again"]
  },
  {
    title: "A Bridge Too Far",
    text: "wants the kingdom to build a bridge where the old ford keeps drowning travellers.",
    choices: ["Fund the bridge", "Post a ferryman instead"]
  },
  {
    title: "The Unpaid Debt",
    text: "turns up at court with a signed promise of payment from someone the kingdom has never heard of.",
    choices: ["Honour the debt", "Tear up the paper"]
  },
  {
    title: "Wolves at the Gate",
    text: "reports a pack of wolves, far too large and far too clever, circling the outer farms.",
    choices: ["Send hunters", "Ask the druids for help"]
  },
  {
    title: "A Festival Gone Wrong",
    text: "planned a harvest festival in the square. Now half the town is sick and the other half is angry.",
    choices: ["Pay for a healer", "Find out who did it"]
  },
  {
    title: "The Strange Stone",
    text: "dug up a carved stone in a new field, and every night since, the dogs won't stop howling.",
    choices: ["Bury it again", "Bring it to the scholars"]
  },
  {
    title: "Border Dispute",
    text: "claims a stretch of land the kingdom already counts as its own, and has brought armed friends.",
    choices: ["Talk it out", "Stand firm"]
  },
  {
    title: "Fire in the Lumber Yard",
    text: "was there when the lumber yard caught fire. Half a season's timber is gone.",
    choices: ["Rebuild quickly", "Look for the arsonist first"]
  },
  {
    title: "The Silver Vein",
    text: "found silver in the hills. Everyone wants a piece of it before the kingdom says who owns it.",
    choices: ["Claim it for the crown", "Let the finders keep a share"]
  },
  {
    title: "Petition for a Temple",
    text: "is asking for land and stone to raise a temple in the middle of town.",
    choices: ["Grant the land", "Offer a smaller shrine"]
  },
  {
    title: "Missing Children",
    text: "comes in pale and shaking. Two children went into the woods to pick berries and didn't come back.",
    choices: ["Search the woods tonight", "Wait for first light"]
  },
  {
    title: "The Rival Market",
    text: "has set up a market just outside the kingdom's border, and it's cheaper than anything in town.",
    choices: ["Lower the market tax", "Make the rival an offer"]
  },
  {
    title: "Flooded Roads",
    text: "says the spring rains have washed out the main road. Trade has stopped dead.",
    choices: ["Pay to repair it", "Reroute through the hills"]
  },
  {
    title: "A Duel of Honour",
    text: "has been challenged to a duel in the town square, and both sides want the ruler to watch.",
    choices: ["Let the duel go ahead", "Ban duelling in town"]
  }
];

export const TWIST = [
  "Someone in town is paying them to stir things up.",
  "This is the third time it's happened this season.",
  "One of the faction leaders knows more than they're saying.",
  "Whatever they want, they need it before the next full moon.",
  "They're telling the truth, just not all of it.",
  "A rival kingdom is watching to see how you handle it.",
  "It turns out a player character is partly to blame.",
  "The real problem is somewhere else entirely.",
  "Doing nothing will make it twice as bad next turn.",
  "There's an old law that covers this, and nobody likes it.",
  "A fey creature is quietly enjoying all of this.",
  "The people affected would rather you didn't help."
];

const pick = (list) => list[Math.floor(Math.random() * list.length)];

/** One random seed: { title, setup, twist, choices }. */
export function rollInspiration() {
  const who = pick(WHO);
  const trouble = pick(TROUBLE);
  return {
    title: trouble.title,
    setup: `${who} ${trouble.text}`,
    twist: pick(TWIST),
    choices: trouble.choices
  };
}
