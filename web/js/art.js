// The KCMS 3D objects (img/3d). Each has a small and a large ("-l") picture.
// They stand for a club, a part of a club, or what an empty box is about.
const at = (name, big) => new URL(`img/3d/${name}${big ? "-l" : ""}.webp`, document.baseURI).href;
export const artUrl = (name, big = false) => (name ? at(name, big) : "");
export const artCss = (name, big = false) => (name ? `url("${at(name, big)}")` : "none");
export const artHTML = (name, { big = false, cls = "", eager = false } = {}) => (name ? `<img class="art ${cls}" src="img/3d/${name}${big ? "-l" : ""}.webp" alt="" width="${big ? 520 : 256}" height="${big ? 520 : 256}" ${eager ? "" : 'loading="lazy"'} decoding="async" draggable="false">` : "");

const CLUB = { "mini-media-art": "art", "charity-adikha-flet": "charity", "health-campus": "health", girls: "girls", sport: "sport", "science-innovation": "science", "civics-ethics": "civics", "young-explorer": "explorer", "english-learning": "english" };
// Other clubs have no object of their own: one that fits the name, or the KCMS mark.
const LIKE = [[/chess/, "chess"], [/math|physic|chem|bio|stem/, "science"], [/philo|think|idea/, "bulb"], [/music|sing|drama|debate|radio/, "mic"], [/photo|film|video/, "camera"], [/code|robot|tech|\bict\b/, "gear"], [/read|book|language/, "english"], [/dance|draw|paint/, "art"], [/volley/, "volleyball"], [/basket/, "basketball"]];
export const clubArt = (slug) => CLUB[slug] ?? LIKE.find(([re]) => re.test(slug ?? ""))?.[1] ?? "mark";
// The object beside the heading of each part of a club.
export const TAB_ART = {
  events: "calendar", sports: "basketball", matches: "sport", tables: "list", teams: "sport", stats: "trophy", predict: "bulb", requests: "clock",
  projects: "gear", challenges: "science", lab: "science", opportunities: "girls", scholarships: "girls", rolemodels: "medal", support: "lock",
  words: "english", story: "pencil", guessing: "search", mistakes: "pencil", library: "english", explore: "explorer", discoveries: "camera",
  elections: "civics", debates: "mic", ideas: "bulb", ethics: "question", rights: "list", fixit: "gear", clean: "health", campaigns: "health", ask: "chat", tips: "heart", trace: "map",
  showcase: "art", contests: "medal", collection: "trophy", news: "news", heritage: "explorer", donations: "charity", quiz: "pin", announcements: "megaphone",
};
// What to do today, badges and sports.
export const DO_ART = { election: "civics", challenge: "science", poll: "chat", quiz: "pin", word: "english", debate: "mic", contest: "art", explore: "explorer" };
export const sportArt = (k) => { const t = `${k.name} ${k.photo}`.toLowerCase(); return /basket/.test(t) ? "basketball" : /volley|handball/.test(t) ? "volleyball" : /tennis/.test(t) ? "tabletennis" : /chess/.test(t) ? "chess" : /athlet|run|sprint|track/.test(t) ? "athletics" : /foot|soccer/.test(t) ? "sport" : "trophy"; };
