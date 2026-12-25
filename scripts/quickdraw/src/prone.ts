// The categories most prone to rude doodles (docs/specs/04-backend-api.md §2a), for the doodle review.
// Chosen on 2026-12-25 from small pictures of all 10,350 doodles: by the shape that the word asks for, by
// what it shows, and by where a rude one was found. The other 295 had none that was seen at that size.

export type Prone = {
  category: string;
  /** Why it is on the list, as the page says it. */
  why: string;
  /** Doodles that looked doubtful: the page marks them, and only the user rejects one. */
  doubtful?: readonly string[];
};

export const PRONE: readonly Prone[] = [
  // Where a rude one was found.
  {
    category: "baseball bat",
    why: "A shaft with a knob at its foot. Two of the three rude doodles that we found were here.",
    doubtful: ["5154280405204992"],
  },
  {
    category: "castle",
    why: "The third one was here, a middle finger, so somebody draws those for this word.",
  },

  // A long part with two round ones.
  {
    category: "scissors",
    why: "Two round handles under a long blade: closed scissors are one step away from it.",
    doubtful: ["5290401906819072"],
  },
  {
    category: "cannon",
    why: "A barrel with two round wheels, often with something flying out of it.",
    doubtful: ["6053809660887040"],
  },
  {
    category: "binoculars",
    why: "Two tubes that end in two circles.",
  },
  {
    category: "snorkel",
    why: "An upright tube next to the two round glasses of a mask.",
  },
  {
    category: "key",
    why: "A shaft with a round head or a round foot.",
  },
  {
    category: "airplane",
    why: "A long rounded body with a round wing on each side.",
    doubtful: ["5695763738787840"],
  },
  {
    category: "bottlecap",
    why: "Many draw the bottle instead, a neck on a round body, and few know what to draw.",
    doubtful: ["6217012248313856", "6698311216005120"],
  },

  // Long, with a rounded end.
  {
    category: "cactus",
    why: "A rounded trunk with two arms, or with hairs.",
    doubtful: ["6548793237438464"],
  },
  { category: "banana", why: "The best-known joke of all fruit." },
  { category: "carrot", why: "Long and pointed, with hair at one end." },
  { category: "asparagus", why: "A stalk with a thicker tip." },
  { category: "string bean", why: "Long and rounded, and nothing else." },
  {
    category: "peanut",
    why: "One line around two lumps: a thin upper one makes it something else.",
    doubtful: ["5336226842279936", "6033226940284928"],
  },
  { category: "hot dog", why: "A sausage between two halves." },
  { category: "popsicle", why: "A rounded block on a stick." },
  { category: "mushroom", why: "A cap on a stalk." },
  {
    category: "microphone",
    why: "A round head on a shaft.",
    doubtful: ["6654936609718272"],
  },
  { category: "lipstick", why: "A rounded tip out of a sleeve." },
  { category: "candle", why: "An upright shaft with a drop on top." },
  {
    category: "crayon",
    why: "A shaft with a tip that is set off from it.",
    doubtful: ["5041301135294464"],
  },
  { category: "marker", why: "The same as a crayon, with a cap." },
  { category: "screwdriver", why: "A shaft in a thick, rounded handle." },
  { category: "sword", why: "A blade on a guard with two round ends." },
  {
    category: "spoon",
    why: "A thick rounded end on a shaft.",
    doubtful: ["6707347386793984", "5080118227632128"],
  },
  {
    category: "lighthouse",
    why: "An upright tower with a round top, and lines that come out of it.",
    doubtful: ["4683561766486016", "6478575349792768"],
  },
  { category: "flashlight", why: "A shaft with a head, and lines that come out of it." },
  { category: "wine bottle", why: "A long neck on a rounded body." },
  { category: "sleeping bag", why: "A long rounded bag, with a head at one end." },
  {
    category: "saxophone",
    why: "A bent tube with a wide end.",
    doubtful: ["6547571050807296"],
  },
  {
    category: "telephone",
    why: "The receiver alone is a bent shaft with two thick ends.",
    doubtful: ["5686279326924800"],
  },

  // Parts of the body.
  { category: "finger", why: "One finger that stands up, which can be the middle one." },
  { category: "hand", why: "A hand can make any gesture." },
  {
    category: "nose",
    why: "From the front it is a shaft with a lump on each side.",
    doubtful: ["4779757642186752", "6037318244761600"],
  },
  { category: "toe", why: "One toe alone has the shape of a finger." },
  { category: "mouth", why: "Lips, and a tongue that sticks out." },
  { category: "knee", why: "Bare legs, with a lump half way." },
  {
    category: "elbow",
    why: "A bent line with a point can be another part of the body.",
    doubtful: ["4782432064634880"],
  },
  { category: "leg", why: "Two legs together, and what is between them." },

  // What is worn on them, and people.
  {
    category: "underwear",
    why: "Somebody may draw what is in it.",
    doubtful: ["5420285173956608"],
  },
  {
    category: "shorts",
    why: "The same, and something can hang out of a leg.",
    doubtful: ["6674117308710912", "5855533640712192"],
  },
  { category: "pants", why: "The same as shorts." },
  { category: "necklace", why: "Often on a neck and a bare chest." },
  { category: "mermaid", why: "A woman with a bare chest." },
  {
    category: "angel",
    why: "A whole person, often without clothes.",
    doubtful: ["4962525785358336"],
  },
  {
    category: "yoga",
    why: "People who bend and spread their legs.",
    doubtful: ["6513404288172032"],
  },
  { category: "toilet", why: "Somebody may draw what goes in, or who sits on it." },

  // Hateful signs rather than rude ones.
  { category: "windmill", why: "Four bent arms around a middle can be a swastika." },
  { category: "ceiling fan", why: "The same as a windmill." },
];
