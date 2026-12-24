// Kallamino campus: the named places on the 3D map (no 3D code here, so
// forms can use the list without loading the 3D engine).
// x = east on the map screenshots, z = down on them, in metres from the
// middle of the main school building.

export const C = {
  ground: 0xe7e0d1, board: 0xcdbd9c, wall: "#f3eee5", win: "#6c7581",
  roof: 0xc4705a, roofMain: 0xc86c67, roofPink: 0xcf9a97, roofRed: 0xb05450, roofMetal: 0xd0d4d7, roofGrey: 0xaba69f, roofBrown: 0xa97c61,
  pave: 0xc9bfae, asphalt: 0xaaa59d, road: 0xb9b2a6, track: 0xcbb78f, grass: 0xbfc795, garden: 0xa3bb86, lawn: 0x8db471,
  gravel: 0xd6c39a, redfield: 0xcf9c89, field: 0xcdb78d, water: 0x8eb7c3, canopy: 0x8ea77a, palm: 0x7b9866, wind: 0x6f8b5d,
  trunk: 0x86705e, thatch: 0xc8ad6e, tap: 0x2f7fd8, rust: 0x9c6b4a,
};

// ---------------------------------------------------------------------------
// Places: names and notes shown on labels and cards.
// ---------------------------------------------------------------------------
export const PLACES = [
  { id: "main", name: "Main school building", x: 0, z: 0, h: 9, dist: 120, major: true, sw: C.roofMain, photo: "kshs-campus",
    note: "Two long classroom wings around an open inner courtyard, joined at the north end and by a covered walkway in the middle.", size: "About 35 × 52 m" },
  { id: "parking", name: "Parking", x: -6, z: -67, h: 2, dist: 120, sw: C.asphalt,
    note: "Car park north of the main building, with planted tree islands.", size: "About 30 × 54 m" },
  { id: "hall", name: "Hall", x: 35, z: -80, h: 10, dist: 130, major: true, sw: C.roofRed,
    note: "The hall, with a square west block, a cross wing in the middle and a long east wing. A paved band and a lawn square lie between it and the stage.", size: "About 50 × 16 m" },
  { id: "alula", name: "Alula's cafe", x: 48, z: -91, h: 4, dist: 70, sw: C.thatch,
    note: "Paved corner on the north side of the hall: a very small lawn in the middle, small chairs and a grass-roofed shelter parallel to the hall.", size: "About 15 × 7 m" },
  { id: "stage", name: "Stage", x: 30.5, z: -40.5, h: 3, dist: 90, sw: 0xd9d4ca,
    note: "Raised stage with steps on its south side, facing the red field.", size: "About 29 × 13 m" },
  { id: "redfield", name: "Red field", x: 29.7, z: -23, h: 2, dist: 90, sw: C.redfield, photo: "kshs-assembly",
    note: "Paved red field between the stage and the main building's east wing. Morning assembly is here.", size: "About 27 × 20 m" },
  { id: "library", name: "Library", x: 66, z: -28, h: 8, dist: 100, major: true, sw: C.roofMetal,
    note: "The top bays of the long metal-roofed building east of the red field.", size: "About 27 × 20 m" },
  { id: "stem", name: "STEM", x: 69, z: 0, h: 8, dist: 110, major: true, sw: C.roofMetal, photo: "kshs-stem",
    note: "STEM rooms in the lower bays of the long metal-roofed building.", size: "About 28 × 31 m" },
  { id: "garden", name: "Garden building", x: 8.8, z: -119.4, h: 7, dist: 100, sw: C.garden,
    note: "Small two-part building inside its own walled garden, beside the north road.", size: "Garden about 24 × 32 m" },
  { id: "dorm1", name: "Girls dormitory", x: -33, z: -104.6, h: 17, dist: 110, major: true, sw: C.roofPink,
    note: "Four-storey building with a pink roof, beside the north road.", size: "About 22 × 26 m" },
  { id: "dorm2", name: "Girls dormitory", x: -48, z: -160.6, h: 8, dist: 110, sw: C.roofGrey,
    note: "Long grey-roofed building with a lower wing, north of the stores.", size: "About 28 × 12 m" },
  { id: "gym", name: "Gym", x: -58.5, z: -81.4, h: 8, dist: 90, major: true, sw: C.roof,
    note: "The first of the angled square blocks, nearest the road.", size: "About 16 × 16 m" },
  { id: "stores", name: "Stores", x: -88, z: -120, h: 8, dist: 160, sw: C.roof,
    note: "The other angled square blocks, used as stores.", size: "Each about 16 × 16 m" },
  { id: "court", name: "Sports court", x: -90, z: -64, h: 2, dist: 100, sw: 0xe5e1d8,
    note: "Concrete court among the west blocks.", size: "About 28 × 18 m" },
  { id: "reservoir", name: "Water reservoir", x: -118, z: -48, h: 3, dist: 90, sw: C.water,
    note: "Open concrete water tank at the west edge of the campus.", size: "About 12 × 18 m" },
  { id: "southwest", name: "South-west block", x: -58.9, z: -40.9, h: 17, dist: 110, sw: C.roofPink,
    note: "Four-storey building with a pink roof, just west of the west road.", size: "About 20 × 24 m" },
  { id: "roundgarden", name: "Round garden", x: 2, z: 62, h: 2, dist: 110, major: true, sw: C.garden,
    note: "Circular garden with eight paths meeting at a centre circle, ringed by palms, south of the main building.", size: "About 29 m across" },
  { id: "avenue", name: "South park strip", x: -14, z: 122, h: 2, dist: 190, sw: C.grass,
    note: "Palm-lined park between the two roads that run south from the main building, with a second, smaller circle.", size: "About 110 m long" },
  { id: "greenhouse", name: "Greenhouse", x: 60.2, z: 84, h: 6, dist: 100, sw: 0xf4f6f4,
    note: "Long greenhouse tunnel east of the park strip.", size: "About 42 × 8 m" },
  { id: "shadenet", name: "Shade-net nursery", x: 20, z: 128.5, h: 5, dist: 90, sw: 0x4f6550,
    note: "Dark shade-net structure beside the east road.", size: "About 11 × 21 m" },
  { id: "busruin", name: "Bus ruin", x: -31.5, z: 299, h: 5, dist: 80, sw: C.rust,
    note: "An old bus left in the tree-lined avenue that leads to the gate.", size: "About 10 m long" },
  { id: "gate", name: "Gate", x: -41, z: 388, h: 6, dist: 110, major: true, sw: 0xd9d4ca,
    note: "The school gate, where the avenue meets the main road.", size: "" },
  { id: "farms", name: "Farm plots", x: -95, z: 255, h: 2, dist: 330, major: true, sw: C.field,
    note: "Ploughed plots split by rows of trees, either side of the avenue to the gate.", size: "Each about 100 × 60 m" },
  { id: "park", name: "Park", x: 4, z: -205, h: 3, dist: 160, major: true, sw: C.grass,
    note: "Open park with crossing footpaths between the cafeteria and the row houses.", size: "About 80 × 100 m" },
  { id: "house", name: "House", x: 16.4, z: -225.6, h: 8, dist: 70, sw: C.roofPink, note: "", size: "" },
  { id: "rows", name: "Row houses", x: 54, z: -207.6, h: 7, dist: 120, major: true, sw: 0xc98a6c,
    note: "A row of small joined houses with garden beds beside it.", size: "About 63 m long" },
  { id: "clinic", name: "Clinic", x: 97.5, z: -192.9, h: 7, dist: 110, major: true, sw: 0xc98a6c,
    note: "The clinic: the east row of small joined buildings.", size: "About 54 m long" },
  { id: "greathall", name: "Cafeteria", x: -11.4, z: -300, h: 12, dist: 170, major: true, sw: C.roof,
    note: "Cafeteria in a walled yard. In front: horseshoe-shaped stepped seating and a round fountain.", size: "About 42 × 43 m, yard 49 × 49 m" },
  { id: "northlong", name: "North block", x: -18.4, z: -347, h: 7, dist: 100, sw: 0xb88c7a,
    note: "Long, narrow building just north of the cafeteria's yard.", size: "About 27 × 9 m" },
  { id: "pinkblock", name: "Pink-roof block", x: 68, z: -281, h: 8, dist: 110, sw: C.roofPink,
    note: "Building with a pink roof and a small east wing.", size: "About 26 × 21 m" },
  { id: "metal", name: "Metal-roof block", x: 100, z: -310, h: 9, dist: 110, sw: C.roofMetal,
    note: "Large building under a light metal roof, with two water tanks at its north end.", size: "About 23 × 30 m" },
  { id: "football", name: "Football field", x: 150, z: -410, h: 2, dist: 220, major: true, sw: 0xd9c7a1,
    note: "Dirt football pitch at the top of the campus.", size: "About 96 × 62 m" },
  { id: "tap1", name: "Water tap", x: -14.4, z: -87.6, h: 2.6, dist: 60, icon: "🚰", sw: C.tap,
    note: "Water tap at the north-west side of the parking, between the girls dormitory and the garden building.", size: "" },
  { id: "tap2", name: "Water taps (4)", x: 49, z: 3, h: 2.6, dist: 60, icon: "🚰", sw: C.tap,
    note: "A line of four taps on the paved yard between the main building and STEM, by the palms.", size: "" },
  { id: "tap3", name: "Water tap", x: 84, z: -236, h: 2.6, dist: 60, icon: "🚰", sw: C.tap,
    note: "Water tap among the trees between the pink-roof block and the clinic.", size: "" },
];

// Name of the closest place to a point, for "near ..." text.
export function nearestPlace(x, z) {
  let best = null, bd = Infinity;
  for (const p of PLACES) {
    const d = Math.hypot(p.x - x, p.z - z);
    if (d < bd) { bd = d; best = p; }
  }
  return { place: best, distance: bd };
}

// Place names for pickers (each name once, sorted).
export const PLACE_NAMES = [...new Set(PLACES.map((p) => p.name))].sort((a, b) => a.localeCompare(b));

// Which place a text such as "Main hall" or "STEM lab 2" means, if any.
const ALSO = [["football", /football|soccer|pitch|main field|sports? field|stadium/], ["court", /court|basketball|volleyball/], ["gym", /\bgym|table tennis|chess/], ["alula", /alula|caf[eé]\b/], ["greathall", /cafeteria|dining|canteen/], ["library", /librar/], ["stem", /\bstem\b|\blabs?\b|laborator|computer/], ["redfield", /red ?field/], ["stage", /\bstage\b|amphi/], ["hall", /\bhall\b|auditorium|assembly/], ["roundgarden", /round garden|\bcircle\b/], ["park", /\bpark\b/], ["clinic", /clinic|nurse/], ["gate", /\bgate\b/], ["parking", /parking/], ["avenue", /avenue|park strip/], ["farms", /\bfarm/], ["greenhouse", /greenhouse/], ["main", /main (school )?building|class ?room|\bclass\b|\broom\b/]];
export function placeFor(text) {
  const t = String(text ?? "").toLowerCase(); if (!t.trim()) return null;
  return PLACES.find((p) => t.includes(p.name.toLowerCase()) && p.name !== "Park" && p.name !== "Hall")?.id ?? ALSO.find(([, re]) => re.test(t))?.[0] ?? null;
}
