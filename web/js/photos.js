// Real photos used around the site (club covers, sports, page headers).
//
// They come straight from Unsplash (free to use under the Unsplash License)
// in the size the phone needs, so the project stays small. If one can't
// load, one of the photos in img/photos shows instead. To add a photo: open it on
// unsplash.com, copy its image address, and add a line here.
//   name: [address part, what it shows, photographer, focus point]
import { esc } from "./core.js";
import { publicUrl } from "./media.js";

const L = {
  football: ["1517927033932-b3d18e61fb3a", "Player kicking a football", "Jannes Glas", "50% 60%"],
  "football-ball": ["1543351611-58f69d7c1781", "Football on a field", "Markus Spiske"],
  "football-goal": ["1778175164609-da1605875224", "Goal on a grass field", "nika tchokhonelidze"],
  "football-sunset": ["1784310222826-f55fca231f0e", "Sunset over a football field", "Amina"],
  basketball: ["1546519638-68e109498ffc", "Basketball under the ring", "Markus Spiske"],
  "basketball-hoop": ["1577416412292-747c6607f055", "Basketball hoop", "LOGAN WEAVER"],
  "basketball-court": ["1600534220378-df36338afc40", "Basketball court from above", "Sayan Ghosh"],
  volleyball: ["1612872087720-bb876e2e67d1", "Volleyball players at sunset", "Jannes Glas"],
  "volleyball-ball": ["1666901356149-93f2eb3ba5a2", "Volleyball on an indoor court", "Çağlar Oskay"],
  athletics: ["1461896836934-ffe607ba8211", "Runner ready on the track", "Braden Collum"],
  "athletics-run": ["1502904550040-7534597429ae", "Runners in a stadium", "Steven Lelham"],
  "athletics-track": ["1549896869-ca27eeffe4fb", "Lanes of a red running track", "Lysander Yuen"],
  "table-tennis": ["1676827613262-5fba25cee5fd", "Two table tennis bats and a ball", "Inkiipow"],
  chess: ["1586165368502-1bad197a6461", "Two knights on a chess board", "Hassan Pasha"],
  "chess-board": ["1695480542225-bc22cac128d0", "Wooden chess board", "Daniel Stiel"],
  science: ["1532094349884-543bc11b234d", "Three beakers with coloured liquid", "Hans Reniers"],
  "science-tubes": ["1614935151651-0bea6508db6b", "Pipette and test tubes", "Julia Koblitz"],
  lab: ["1602052577122-f73b9710adba", "Lab bench with a microscope", "Trnava University"],
  microscope: ["1630959305606-3123a081dada", "Microscope", "National Cancer Institute"],
  circuit: ["1553406830-ef2513450d76", "Small circuit board", "Harrison Broadbent"],
  laptop: ["1758270705518-b61b40527e76", "Students around a laptop", "Vitaly Gariev"],
  art: ["1513364776144-60967b0f800f", "Paint brushes", "Anna Kolosyuk"],
  "art-palette": ["1658301720419-d1c963f7993b", "Brushes on a palette", "Jennie Razumnaya"],
  "art-brushes": ["1460661419201-fd4cecdf8a8b", "Paint brushes in a jar", "RhondaK"],
  microphone: ["1511671782779-c97d3d27a1d4", "Microphone", "israel palacio"],
  newspaper: ["1504711434969-e33886168f5c", "Newspaper page", "AbsolutVision"],
  debate: ["1475721027785-f74eccf877e2", "Microphone on a stage", "Kane Reinholdtsen"],
  vote: ["1540910419892-4a36d2c3266c", "Hand putting a vote into a box", "Element5 Digital"],
  books: ["1524995997946-a1c2e315a42f", "Books on a wooden shelf", "Susan Q Yin"],
  library: ["1564981797816-1043664bf78d", "Inside a library", "Drahomír Hugo Posteby-Mach"],
  "books-pile": ["1497633762265-9d179a990aa6", "Books", "Kimberly Farmer"],
  writing: ["1517971071642-34a2d3ecc9cd", "Hand writing on paper", "Hannah Olinger"],
  pen: ["1462642109801-4ac2971a3a51", "Pen on lined paper", "Aaron Burden"],
  planting: ["1777150895644-2ca253ee1c93", "Two pairs of hands planting", "Hammilton Ojijo"],
  seedling: ["1779085031158-a2519daf9747", "Hands planting a seedling", "Elly M"],
  tree: ["1502082553048-f009c37129b9", "Green tree under a blue sky", "niko photos"],
  handwash: ["1591610160225-861405867ba3", "Washing hands at a sink", "Sean Horsburgh"],
  classroom: ["1473649085228-583485e6e4d7", "Children in a classroom", "Doug Linstedt"],
  lecture: ["1758270705067-0d7edee57af0", "Students listening in a hall", "Vitaly Gariev"],
  graduation: ["1627556704302-624286467c65", "Hand holding a graduation cap", "RUT MIIT"],
  graduates: ["1541339907198-e08756dedf3f", "Graduates throwing their caps", "Pang Yuhao"],
  explorer: ["1519992599773-1e1d4029929d", "Compass on a map", "Hendrik Morkel"],
  compass: ["1570137493662-409569bb1c01", "Round compass", "Jen Theodore"],
  "old-map": ["1779293109030-f56d5b5dbe85", "Antique world map", "Smithsonian"],
  magnifier: ["1586769852836-bc069f19e1b6", "Magnifying glass", "Markus Winkler"],
  charity: ["1532629345422-7515f3d16bb6", "Hands holding coins and a note", "Katt Yukawa"],
  "food-baskets": ["1768875828551-2b7e7472be44", "Two people packing food baskets", "Cabri Caldwell"],
  mountains: ["1580320209809-a0c51e645872", "Green mountains in Ethiopia", "mulugeta wolde"],
  highlands: ["1572888195250-3037a59d3578", "Ethiopian mountains from the air", "Erik Hathaway"],
};
export const PHOTOS = Object.fromEntries(Object.entries(L).map(([k, [id, alt, by, focus]]) => [k, { id, alt, by, focus: focus ?? "50% 50%" }]));

// Real photos that are part of the site (img/photos). They stand in when an
// Unsplash photo can't load, so there is always a real picture, and admins can
// choose them too. Cropped and lightly graded. All are free to use; the ones
// marked CC BY must keep the photographer's name (the Help page shows it).
//   name: [what it shows, photographer, licence, title of the photo]
const OWN = {
  football: ["Two football players running for the ball", "Puskás Akadémia", "Public domain", "PAFC-Mezokovesd-108"],
  basketball: ["Player jumping to the basket", "Lorie Shaull", "CC BY 2.0", "Jasmine Powell goes up for a shot in a game against Jacksonville"],
  athletics: ["Runners on a red track", "R. Boed", "CC BY 2.0", "ISST 2014 Munich"],
  paint: ["Red and green paint on a canvas", "Linus Bohman", "CC BY 2.0", "On creativity"],
  newspaper: ["Hands holding a newspaper", "bestpicko.com", "CC BY 2.0", "Business Newspaper"],
  hands: ["Hands stacked together", "rawpixel", "CC0", "Achievement agreement arms business"],
  volunteers: ["Volunteers packing fruit into a box", "AFGE", "CC BY 2.0", "AFGE Volunteers at Mobile Food Pantry"],
  seedlings: ["Woman holding a seedling in a plant nursery", "Maren Barbee", "Public domain", "Blue Harvest El Salvador"],
  diploma: ["Graduate receiving her diploma", "Germanna Community College", "CC BY 2.0", "Spring 2023 commencement ceremony"],
  graduates: ["Graduates walking in a line", "COD Newsroom", "CC BY 2.0"],
  microscope: ["Scientist looking through a microscope", "NIH Image Gallery", "Public domain", "NIH Medical Research Scholars Program"],
  computers: ["Students working at computers", "Tulane Public Relations", "CC BY 2.0", "Howard Tilton Library Computers 2010"],
  vote: ["Woman voting on a screen", "Maryland GovPics", "CC BY 2.0", "Governor Votes Early"],
  debate: ["Panel speaker with a microphone", "Henry Söderlund", "CC BY 3.0", "Writing in a foreign language at Finncon 2013"],
  map: ["Explorer reading a map in the grass", "Sakeeb Sabakka", "CC BY 2.0", "Explorer"],
  mountains: ["Hiker in the mountains", "Pierce Martin, Zach Dischner", "CC BY 2.0", "Trekkin!"],
  library: ["Reading room of a large library", "Alex Proimos", "CC BY 2.0", "Grand Study Hall, New York Public Library"],
  books: ["Shelves full of books", "University Libraries", "CC BY 2.0", "Chemistry/Physics Library"],
  writing: ["Hand writing in a notebook", "Betsy Weber", "CC BY 2.0"],
  teamwork: ["Students working together at a table", "Lyncconf Games", "CC BY 2.0"],
  classroom: ["Pupil writing on a blackboard", "mattlucht", "CC BY 2.0", "Uganda_13"],
};
for (const [k, [alt, by, licence, title]] of Object.entries(OWN)) PHOTOS[`own-${k}`] = { local: `img/photos/${k}.webp`, alt, by, licence, title, focus: "50% 50%" };

// Our own school, in photos sent by Kallamino. They come first wherever an
// admin chooses a photo. Ask the people in a photo before you add one here.
const SCHOOL = { // name: [what it shows, focus point, focus point behind a heading]
  "kshs-campus": ["The campus from the air", "50% 72%"],
  "kshs-graduation": ["Graduates throwing their caps", "50% 60%"],
  "kshs-assembly": ["Morning assembly on the red field", "50% 78%"],
  "kshs-girls": ["Two students in the school uniform", "50% 4%"],
  "kshs-stem": ["The STEM Center", "40% 50%"],
  "kshs-green": ["The STEM Power building between green bushes", "50% 62%", "50% 100%"],
  "kshs-graduate": ["A KSHS graduate raising her cap", "78% 55%"],
  "kshs-graduate-wide": ["A KSHS graduate raising her cap", "50% 50%", "50% 88%", "headings only"],
  // Pictures the school chose for three clubs.
  "club-sport": ["Balls, rackets and shoes on the grass", "50% 30%", "50% 22%"],
  "club-charity": ["Two hands holding a card that says charity", "50% 45%", "50% 100%"],
  "club-english": ["The word English, written by a group", "66% 40%"],
};
const school = {};
for (const [k, [alt, focus, tab, only]] of Object.entries(SCHOOL)) (only ? {} : school)[k] = PHOTOS[k] = { local: `img/photos/${k}.webp`, alt, by: "Kallamino Special High School", school: true, focus, tab };

// Eight clubs started with a photo from Unsplash. Until their admin picks
// another one, they show the school's own picture instead.
//   club: [the photo it started with, the school's photo]
const SCHOOL_COVER = {
  girls: ["graduation", "kshs-girls"], "science-innovation": ["science", "kshs-stem"], "civics-ethics": ["vote", "kshs-assembly"],
  "young-explorer": ["explorer", "kshs-campus"], "health-campus": ["planting", "kshs-green"],
  sport: ["football", "club-sport"], "charity-adikha-flet": ["charity", "club-charity"], "english-learning": ["books", "club-english"],
};
export const coverOf = (slug, cover) => { const s = SCHOOL_COVER[slug]; return s && cover === `photo:${s[0]}` ? `photo:${s[1]}` : cover; };
export const coverChoices = (slug) => COVER_CHOICES.filter((k) => k !== SCHOOL_COVER[slug]?.[0]);
const STAND_IN = [
  [/^football/, "football"], [/^basketball/, "basketball"], [/^athletics/, "athletics"], [/^(volleyball|table-tennis|chess)/, ""],
  [/^(science|lab|microscope)/, "microscope"], [/^(circuit|laptop)/, "computers"], [/^art/, "paint"], [/^newspaper/, "newspaper"], [/^(microphone|debate)/, "debate"], [/^vote/, "vote"],
  [/^books/, "books"], [/^library/, "library"], [/^(writing|pen)/, "writing"], [/^(planting|seedling|tree|handwash)/, "seedlings"], [/^classroom/, "classroom"], [/^lecture/, "teamwork"],
  [/^graduation/, "diploma"], [/^graduates/, "graduates"], [/^(explorer|compass|old-map|magnifier)/, "map"], [/^charity/, "hands"], [/^food/, "volunteers"], [/^(mountains|highlands)/, "mountains"],
];
export const standIn = (name) => { const hit = STAND_IN.find(([re]) => re.test(name)); return hit?.[1] ? `img/photos/${hit[1]}.webp` : ""; };

// Phones set to save data get smaller, lighter photos.
const saver = navigator.connection?.saveData === true;
export const photoUrl = (name, w = 900) => {
  const p = PHOTOS[name];
  if (p?.local) return new URL(p.local, document.baseURI).href;
  return p ? `https://images.unsplash.com/photo-${p.id}?w=${saver ? Math.min(w, 480) : w}&q=${saver ? 45 : 68}&auto=format&fit=crop` : "";
};
// "photo:football" -> built-in photo; "club/3/..." -> the club's own upload.
export const refUrl = (ref, w = 900) => (!ref ? "" : ref.startsWith("photo:") ? photoUrl(ref.slice(6), w) : publicUrl(ref));
export const refName = (ref) => (ref?.startsWith("photo:") ? ref.slice(6) : "");

// An <img> that fades in, and quietly disappears if it can't load.
export function photoHTML(ref, { sizes = "100vw", max = 1400, eager = false, cls = "", alt = null } = {}) {
  if (!ref) return "";
  const p = PHOTOS[refName(ref)];
  if (!p && ref.startsWith("photo:")) return "";
  const widths = [360, 640, 960, 1400].filter((w) => w <= max);
  return `<img class="ph ${cls}" data-ph ${p && !p.local ? `data-fb="${standIn(refName(ref))}"` : ""} src="${esc(refUrl(ref, Math.min(max, 960)))}" ${p && !p.local ? `srcset="${widths.map((w) => `${esc(photoUrl(refName(ref), w))} ${w}w`).join(", ")}" sizes="${sizes}" style="object-position:${p.focus}"` : ""}
    alt="${esc(alt ?? p?.alt ?? "")}" ${p?.school ? `style="object-position:${p.focus}"` : ""} ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">`;
}
document.addEventListener("load", (e) => { if (e.target.matches?.("img[data-ph]")) e.target.classList.add("in"); }, true);
document.addEventListener("error", (e) => {
  const img = e.target; if (!img.matches?.("img[data-ph]")) return;
  const fb = img.dataset.fb; if (!fb) return img.remove();
  delete img.dataset.fb; img.removeAttribute("srcset"); img.src = fb;
}, true);

// Which part of a photo to show behind a heading.
export const tabFocus = (name) => PHOTOS[name]?.tab ?? (PHOTOS[name]?.school ? PHOTOS[name].focus : "50% 50%");

// Photo behind the heading of each club page.
export const TAB_PHOTO = {
  sports: "club-sport", matches: "club-sport", tables: "football-goal", teams: "football-ball", stats: "athletics-run", predict: "football-sunset", requests: "basketball-court",
  projects: "kshs-stem", challenges: "science-tubes", lab: "lab", opportunities: "laptop", scholarships: "kshs-graduation", rolemodels: "kshs-graduate-wide", support: "tree",
  words: "pen", story: "writing", guessing: "microphone", mistakes: "books-pile", library: "library",
  explore: "compass", discoveries: "magnifier", elections: "vote", debates: "debate", ideas: "kshs-assembly", ethics: "seedling", rights: "old-map",
  fixit: "kshs-campus", clean: "kshs-green", campaigns: "planting", showcase: "art-palette", contests: "art-brushes", collection: "football-sunset", donations: "club-charity", quiz: "mountains", announcements: "kshs-assembly", ask: "microscope", tips: "handwash", events: "kshs-graduation",
};
// Sets offered when an admin picks a cover or a sport photo.
export const COVER_CHOICES = [...Object.keys(school), ...Object.keys(PHOTOS).filter((k) => !PHOTOS[k].school)];
