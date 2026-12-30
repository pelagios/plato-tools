// Chronos on the page: a date as a source writes it, read into the days it can mean. Mounted into #chronos-root the first
// time it is opened (src/page/chronos-panel.js). It holds no facts about dates: every date, reign, feast and source comes
// from chronos/js/chronos.mjs, which reads the tables of chronos/data. Nothing typed here is sent anywhere.
//
// Its address keeps the question: #chronos=one&q=…, and =choose, =calendar, =list and =table for the other views. Every id
// and class here begins with "chronos-", since the main page around it has a "files", a "reading" and a "month" of its own.
import { sayToday } from "./today.js";
import "./chronos.css";
import view from "./view.html?raw";
import { setUpTable } from "./table.js";

const REQUEST = "https://github.com/pelagios/plato-tools/issues/new?template=chronos-date.yml";
const MONTHS = ["January", "February", "March", "April", "May", "June", "July",
  "August", "September", "October", "November", "December"];
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const STYLES = { julian: "Old Style (Julian calendar)", gregorian: "New Style (Gregorian calendar)",
  swedish: "Sweden’s own calendar of 1700 to 1712" };
const STATUS = {
  verified: ["Checked", "The facts used here were checked against a source."],
  unverified: ["Not yet checked", "At least one fact used here still has to be checked against a source. Check it yourself before you rely on it."],
  approximate: ["Approximate", "The exact day is not known. The answer is the nearest that can be given."],
  disputed: ["Disputed", "Authorities do not agree about a fact used here."],
};
const EXAMPLES = [
  "the eve of St Bartholomew, 12 Edward III",
  "Easter Tuesday, 7 Henry VI",
  "Sunday after the Feast of St Andrew, 12 Edward III",
  "Feast of St Thomas, 20 Edward IV",
  "10 February 1688",
  "3 September 1752",
];
const LIST_SHOWN = 200;      // the CSV file always holds every line
const LINK_LIMIT = 4000;     // longer lists make links that some programs cut short

const $ = id => document.getElementById(`chronos-${id}`);
let root = null, shown = false, pageTitle = "";
const all = selector => root.querySelectorAll(selector);
const setTitle = text => { if (shown) document.title = text ? `${text} | Chronos` : "Chronos: read a historical date"; };

// Build an element. Text is always set as text, never as HTML.
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
    else el.setAttribute(key, value === true ? "" : value);
  }
  el.append(...children.flat(Infinity).filter(c => c !== null && c !== undefined && c !== false));
  return el;
}

/* ---------- what the reader likes to see, kept in this browser ---------- */

const KEEP = "plato-chronos";
const likes = { calendars: ["julian", "gregorian"], week: "Monday", home: "england" };
try {
  const kept = JSON.parse(localStorage.getItem(KEEP) ?? "{}");
  if (Array.isArray(kept.calendars)) likes.calendars = kept.calendars.filter(id => typeof id === "string");
  if (kept.week === "Sunday") likes.week = "Sunday";
  if (typeof kept.home === "string") likes.home = kept.home;
} catch (error) { console.info("The saved choices could not be read:", error); }
function keepLikes() {
  try { localStorage.setItem(KEEP, JSON.stringify(likes)); } catch { /* a private window may refuse: the choice lasts for this visit */ }
}
// The calendars of this visit alone, where a link asks for every one of them (calendars=all): what the reader has kept is not touched.
let visit = null;
const showing = () => visit ?? likes.calendars;
const week = () => (likes.week === "Sunday" ? [DAYS[6], ...DAYS.slice(0, 6)] : DAYS);

/* ---------- the converter ---------- */

let api = {};
const has = name => typeof api[name] === "function";

async function loadConverter() {
  try {
    const module = await import("../../chronos/js/chronos.mjs");
    await module.load(new URL("./chronos/tables.json", document.baseURI).href);   // written there by scripts/vite-chronos.mjs
    api = module;
  } catch (error) {
    console.warn("The converter did not load:", error);
  }
}

/* ---------- writing dates ---------- */

function parts(date) {
  const found = /^(-?)(\d+)-(\d\d)-(\d\d)$/.exec(date);
  if (!found) return null;
  return { year: Number(found[2]) * (found[1] ? -1 : 1), month: Number(found[3]), day: Number(found[4]) };
}
const yearName = year => (year > 0 ? String(year) : `${1 - year} BC`);
function longDate(date, jdn) {
  const p = parts(date);
  if (!p) return date;
  const weekday = Number.isInteger(jdn) ? DAYS[((jdn % 7) + 7) % 7] + " " : "";
  return `${weekday}${p.day} ${MONTHS[p.month - 1]} ${yearName(p.year)}`;
}
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/* ---------- one answer ---------- */

const years = new Map();
async function yearDays(calendar, year) {
  const key = `${calendar} ${year}`;
  if (!years.has(key)) years.set(key, await api.yearCalendar(calendar, year));
  return years.get(key);
}

// The week or weeks around a day, with feasts marked. Left out if it cannot be shown.
async function weekStrip(reading) {
  const length = reading.jdn_to - reading.jdn_from + 1;
  const from = parts(reading.date_from), to = parts(reading.date_to);
  if (!has("yearCalendar") || !(length >= 1 && length <= 14) || !from || !to) return null;
  if (!["julian", "gregorian"].includes(reading.calendar)) return null;
  const names = week();
  try {
    const days = [];
    const add = async year => {
      const { months } = await yearDays(reading.calendar, year);
      months.forEach((month, m) => month.days.forEach(day => days.push({ ...day, year, month: m + 1, name: month.name })));
    };
    const at = p => days.findIndex(d => d.year === p.year && d.month === p.month && d.day === p.day);
    if (from.month === 1 && from.day < 7) await add(from.year - 1);
    await add(from.year);
    if (to.month === 12 && to.day > 25) await add(to.year + 1);
    else if (to.year !== from.year) await add(to.year);
    const first = at(from), last = at(to);
    if (first < 0 || last < 0) return null;
    let start = first, end = last;
    while (start > 0 && days[start].weekday !== names[0]) start--;
    while (end < days.length - 1 && days[end].weekday !== names[6]) end++;
    const shown = days.slice(start, end + 1);
    const column = names.indexOf(shown[0].weekday);
    if (column !== 0 || shown.length % 7) return null;
    const isFound = i => start + i >= first && start + i <= last;
    const feasts = shown.filter(d => d.feasts.length);
    return h("div", {},
      h("ol", { class: "chronos-week", "aria-label": length === 1 ? "The day in its week" : "The days in their weeks" },
        shown.map((d, i) => h("li", { class: [isFound(i) && "chronos-found", d.feasts.length && "chronos-feast"].filter(Boolean).join(" ") },
          h("small", {}, d.weekday.slice(0, 3)), h("b", {}, String(d.day)),
          h("span", { class: "chronos-hidden" }, ` ${d.name}${isFound(i) ? ", the day found" : ""}`)))),
      feasts.length > 0 && h("p", { class: "chronos-week-feasts" },
        "Feasts: " + feasts.map(d => `${d.day} ${d.name}, ${d.feasts.join(" and ")}`).join("; ") + "."));
  } catch (error) {
    console.warn("The week could not be shown:", error);
    return null;
  }
}

// The same day, or the first and last days, in each calendar that was asked for.
function inOthers(reading) {
  if (!has("writeIn") || !showing().length) return null;
  const chosen = api.formats().filter(f => showing().includes(f.id)), missing = [];
  const single = reading.jdn_from === reading.jdn_to;
  const rows = chosen.flatMap(({ id, name }) => {
    if (id === "regnal") return [h("dt", {}, name.replace(/ \(.*/, "")), h("dd", {}, inReigns(reading, single))];
    const [first, last] = [reading.jdn_from, reading.jdn_to].map(jdn => api.writeIn(id, jdn));
    const said = single || first === last ? first : `${first ?? "before it began"} to ${last ?? "after it ended"}`;
    if (visit && !first && !last) { missing.push(name.replace(/,.*/, "")); return []; }     // with every calendar shown, those without this day are said together
    return [h("dt", {}, name), h("dd", {}, first || last ? said : "Not offered for this time")];
  });
  return h("div", { class: "chronos-others" },
    h("h4", {}, `The same ${single ? "day" : "days"} in ${visit ? "other calendars" : "the calendars you chose"}`),
    h("dl", { class: "chronos-also" }, rows),
    missing.length > 0 && h("p", {}, `Not offered for this time: ${missing.join("; ")}.`),
    chosen.some(f => f.sunset) && h("p", {}, "In the Hebrew, Islamic, Coptic and Ethiopian calendars the day begins at sunset. The date given is the one for the hours of daylight."),
    visit && h("p", {}, h("button", { type: "button", class: "chronos-quiet", onclick: async () => {
      visit = null; showLikes();
      if (location.hash.includes("calendars=all")) history.replaceState(history.state, "", withoutAll(location.hash));
      keepPlace(); await askOne(false);
      $("answer-body").querySelector(".chronos-reading")?.focus({ preventScroll: true });
    } }, "Show only the calendars in my settings")));
}
const withoutAll = hash => { const q = new URLSearchParams(hash.slice(1)); q.delete("calendars"); return `#${q}`; };

// The day in the years of each ruler, a line for each. A reign with no end in the tables may not last until a day to come.
function inReigns(reading, single) {
  const today = Math.floor(Date.now() / 86400000) + 2440588;
  const on = jdn => new Map(api.reignsOn(jdn).map(r => [r.ruler, r.open && jdn > today + 1 ? `${r.said}, if the reign lasts until then` : r.said]));
  const first = on(reading.jdn_from), last = single ? first : on(reading.jdn_to);
  const lines = [...new Set([...first.keys(), ...last.keys()])].map(id => {
    const [a, b] = [first.get(id), last.get(id)];
    return a === b ? a : a && b ? `${a} to ${b}` : a ? `${a} (the first day)` : `${b} (the last day)`;
  });
  return lines.length ? h("ul", { class: "chronos-reigns" }, lines.map(line => h("li", {}, line))) : "Not offered for this time";
}

async function copy(text, button) {
  const before = button.dataset.label ??= button.textContent;
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = "Copied";
  } catch {
    button.textContent = "Could not copy";
  }
  clearTimeout(button.timer);
  button.timer = setTimeout(() => { button.textContent = before; }, 2500);
}
const copyButton = (label, text) =>
  h("button", { type: "button", class: "chronos-quiet", "aria-live": "polite", onclick: e => copy(typeof text === "function" ? text() : text, e.currentTarget) }, label);

async function readingCard(reading, number, total) {
  const range = reading.jdn_to > reading.jdn_from;
  const [mark, meaning] = STATUS[reading.status] ?? [reading.status, ""];
  const year = parts(reading.date_from)?.year;
  const same = (a, b) => (a === b ? a : `${a} to ${b}`);
  return h("article", { class: "chronos-reading", tabindex: "-1", "aria-label": total > 1 ? `Reading ${number} of ${total}` : "Reading", "data-status": reading.status },
    h("div", {},
      total > 1 && h("p", { class: "chronos-rubric" }, `Reading ${number} of ${total}`),
      h("h3", { class: "chronos-written" }, reading.written),
      h("p", { class: "chronos-style" }, STYLES[reading.calendar] ?? reading.calendar)),
    range && h("dl", { class: "chronos-span" },
      h("dt", {}, "First day"), h("dd", {}, longDate(reading.date_from, reading.jdn_from)),
      h("dt", {}, "Last day"), h("dd", {}, longDate(reading.date_to, reading.jdn_to)),
      h("dt", {}, "Length"), h("dd", {}, plural(reading.jdn_to - reading.jdn_from + 1, "day", "days"))),
    reading.explanation && h("p", { class: "chronos-reason" }, reading.explanation),
    reading.assumptions?.length > 0 && h("div", { class: "chronos-assumes" },
      h("h4", {}, "This answer assumes"),
      h("ul", {}, reading.assumptions.map(a => h("li", {}, a)))),
    h("p", { class: "chronos-sure" }, h("strong", {}, mark + ". "), meaning),
    await weekStrip(reading),
    inOthers(reading),
    h("div", { class: "chronos-machine" },
      h("h4", {}, "Values for computers"),
      h("dl", {},
        h("dt", {}, "Julian Day Number"), h("dd", {}, same(String(reading.jdn_from), String(reading.jdn_to))),
        h("dt", {}, "ISO date (Gregorian)"), h("dd", {}, same(reading.iso_from, reading.iso_to)))),
    h("div", { class: "chronos-row" },
      copyButton("Copy date", reading.written),
      copyButton("Copy link", () => location.href),
      has("yearHolding") && year > 0 && ["julian", "gregorian"].includes(reading.calendar) && seeYear(reading)));
}

// With several readings, a short list first, so that none is hidden further down.
function allReadings(readings, cards) {
  return h("ol", { class: "chronos-all", "aria-label": "All the readings" }, readings.map((r, i) =>
    h("li", {}, h("button", { type: "button", onclick: () => {
      cards[i].scrollIntoView({ block: "start" });
      cards[i].focus({ preventScroll: true });
    } }, r.written))));
}

function refusalCard(reason) {
  return h("div", { class: "chronos-refusal" },
    h("h3", {}, "This date could not be converted"),
    h("p", { class: "chronos-reason" }, reason),
    h("p", {}, "You can also ", h("a", { href: "#chronos=choose" }, "choose from lists"),
      ". If your source really has these words, ", h("a", { href: REQUEST }, "tell us about them on GitHub"), "."));
}

function notReady(what = "The converter") {
  return h("p", { class: "chronos-notice" }, `${what} is not ready yet, so this cannot be answered.`);
}

// Say it in the live region, even when the words are the same as last time.
function say(id, visible, hidden = "") {
  const el = $(id);
  el.replaceChildren();
  clearTimeout(el.timer);
  el.timer = setTimeout(() => el.replaceChildren(visible, h("span", { class: "chronos-hidden" }, " " + hidden)), 60);
}

let lastYear = 1338;      // the year the calendar opens on, until a date has been answered
let asked = 0;
async function answer(text, options, statusId, bodyId) {
  const turn = ++asked;
  const body = $(bodyId);
  let result, cards;
  if (!has("read")) {
    body.replaceChildren(notReady());
    say(statusId, "", "The converter is not ready yet.");
    return false;
  }
  try {
    result = await api.read(text, options);
    const readings = result.readings ?? [];
    cards = result.refusal ? [refusalCard(result.refusal)] : [];
    for (const [i, reading] of readings.entries()) cards.push(await readingCard(reading, i + 1, readings.length));
    if (readings.length > 1) cards.unshift(allReadings(readings, cards.slice(-readings.length)));
    if (!cards.length) cards.push(refusalCard("No meaning was found for these words."));
  } catch (error) {
    console.error(error);
    if (turn !== asked) return false;
    body.replaceChildren(h("div", { class: "chronos-refusal" },
      h("h3", {}, "Something went wrong"),
      h("p", {}, "The fault is in this page, not in your date. Please ", h("a", { href: REQUEST }, "tell us on GitHub"), " what you typed.")));
    say(statusId, "", "Something went wrong.");
    return false;
  }
  if (turn !== asked) return false;       // a later question has overtaken this one
  body.replaceChildren(...cards);
  const readings = result.readings ?? [];
  const found = readings.length && parts(readings[0].date_from)?.year;
  if (found > 0) lastYear = found;
  const spoken = readings.map(r => r.written).join("; ");
  if (!readings.length) say(statusId, "", `This date could not be converted. ${result.refusal ?? ""}`);
  else if (readings.length === 1) say(statusId, "", `One reading: ${spoken}`);
  else say(statusId, `These words fit ${readings.length} readings. Your source may show which is meant.`, spoken);
  return true;
}

function showOnPhone(id) {
  if (!matchMedia("(max-width: 59.99rem)").matches) return;
  $(id).scrollIntoView({ block: "start" });
}

/* ---------- One date ---------- */

function yearField(input, error, required) {
  const text = input.value.trim();
  const good = text === "" ? !required : /^\d{1,4}$/.test(text) && Number(text) > 0;
  input.toggleAttribute("aria-invalid", false);
  if (!good) input.setAttribute("aria-invalid", "true");
  error.textContent = good ? "" : "Type the year in figures, such as 1465.";
  return good;
}

function settings(begins, place, year) {
  const options = {};
  if (begins) options.year_begins = begins;
  if (place) options.place = place;
  options.home = home;
  if (year) options.year_given = Number(year);
  return options;
}

/** The day it is where the reader is, in words that Chronos reads. */
const today = () => sayToday(new Date());
function hashFor(view, values) {
  const kept = Object.entries(values).filter(([, v]) => v !== "" && v !== undefined && v !== null);
  return `#${new URLSearchParams([["chronos", view], ...kept, ...(visit && $("format-list").querySelector("input:not(:checked)") === null ? [["calendars", "all"]] : [])])}`;
}
function remember(hash) {
  if (hash !== location.hash) history.pushState(null, "", hash);
  keepPlace();
}

// Each link at the top goes back to the last question asked in that part.
function keepPlace() {
  const link = root.querySelector(`.chronos-views [data-view="${current}"]`);
  if (link && location.hash) link.href = location.hash;
}

function tellSettings() {
  const set = [["begins", 1], ["place", 1], ["year-given", 0]].map(([id, list]) =>
    $(id).value && (list ? $(id).selectedOptions[0].textContent : $(id).value));
  const chosen = set.filter(Boolean);
  $("more-set").textContent = chosen.length ? `: ${chosen.join(", ")}` : "";
}

async function askOne(push = true) {
  const text = $("question").value.trim().replace(/\s+/g, " ");
  $("clear").hidden = !text;
  tellSettings();
  if (!text) { if (push) $("question").focus(); return; }
  if (!yearField($("year-given"), $("year-given-error"), false)) {
    $("more").open = true;
    $("year-given").focus();
    return;
  }
  const year = $("year-given").value.trim();
  if (push) remember(hashFor("one", { q: text, begins: $("begins").value, place: $("place").value, year, home: homeInLink() }));
  setTitle(text);
  await answer(text, settings($("begins").value, $("place").value, year), "answer-status", "answer-body");
  if (push) {
    if (matchMedia("(pointer: coarse)").matches) document.activeElement?.blur();   // puts the phone's keyboard away
    showOnPhone("answer");
  }
}

const sentence = text => text[0].toUpperCase() + text.slice(1);
function fillLists() {
  const fill = (ids, list) => ids.forEach(id => $(id).append(...list.map(({ id: value, name }) => h("option", { value }, name))));
  // The two halves of an Easter year are for a day, not for a whole year.
  if (has("yearStyles")) fill(["year-from"], api.yearStyles().filter(s => !/^easter-/.test(s.id)).map(s => ({ ...s, name: sentence(s.name.replace(/^on (the )?/, "")) })));
  if (has("yearStyles")) fill(["begins", "list-begins", "table-begins"], api.yearStyles().map(s => ({ ...s, name: sentence(s.name.replace(/^on (the )?/, "")) })));
  if (has("places")) fill(["place", "list-place", "table-place"], api.places());
}

// The place meant when a date names none. A link may bring its own, which is used but not kept.
let home = "england";
function setHome(place) {
  home = has("places") && api.places().some(p => p.id === place) ? place : "england";
  for (const select of all(".chronos-home")) select.value = home;
  const name = $("home-one").selectedOptions[0]?.textContent ?? "England";
  for (const id of ["place", "list-place", "table-place"]) $(id).options[0].textContent = `Not stated (${name}, unless a ruler is named)`;
}
const homeInLink = () => (home === "england" ? "" : home);

function askAgain(push = false) {
  if (current === "one" && $("answer-body").querySelector(".chronos-reading, .chronos-refusal")) askOne(push);
  else if (current === "calendar" && $("calendar-body").querySelector(".chronos-month")) showYear(push);
}

// Which calendars to show, and the first day of the week.
let showLikes = () => {}, everyCalendar = [];
function setUpLikes() {
  // The two values for computers are given with every answer.
  const offered = has("formats") ? api.formats().filter(f => !["iso", "jdn"].includes(f.id)) : [];
  const tell = () => {
    const place = $("home-one").selectedOptions[0]?.textContent ?? "England";
    const names = visit ? ["every calendar, on this visit"] : offered.filter(f => showing().includes(f.id)).map(f => f.name.replace(/[ ,]*[(,].*$/, ""));
    if (visit?.length < offered.length) names[0] = `${plural(visit.length, "calendar", "calendars")}, on this visit`;
    $("formats-set").textContent = names.length ? `: ${place}; ${names.length > 3 ? plural(names.length, "calendar", "calendars") : names.join(", ")}` : `: ${place}`;
  };
  $("format-list").append(...offered.map(f => h("label", {},
    h("input", { type: "checkbox", value: f.id, checked: likes.calendars.includes(f.id), onchange: () => {
      const ticked = [...$("format-list").querySelectorAll("input:checked")].map(box => box.value);
      if (visit) visit = ticked; else { likes.calendars = ticked; keepLikes(); }
      tell(); askAgain();
    } }), " ", h("span", {}, f.name))));
  everyCalendar = offered.map(f => f.id);
  showLikes = () => {
    for (const box of $("format-list").querySelectorAll("input")) box.checked = showing().includes(box.value);
    $("visit-note").hidden = !visit;
    tell();
  };
  for (const select of all(".chronos-home")) {
    select.append(...(has("places") ? api.places() : [{ id: "england", name: "England" }]).map(p => h("option", { value: p.id }, sentence(p.name))));
    select.addEventListener("change", () => { likes.home = select.value; keepLikes(); setHome(likes.home); tell(); askAgain(true); });
  }
  if (has("places") && !api.places().some(p => p.id === likes.home)) likes.home = "england";
  setHome(likes.home);
  const weeks = [...all('[name="chronos-week-one"], [name="chronos-week-calendar"]')];
  const show = () => weeks.forEach(radio => { radio.checked = radio.value === likes.week; });
  weeks.forEach(radio => radio.addEventListener("change", () => { likes.week = radio.value; keepLikes(); show(); askAgain(); }));
  show();
  tell();
}

function setUpOne() {
  const emptyAnswer = [...$("answer-body").childNodes];
  $("one-form").addEventListener("submit", e => { e.preventDefault(); askOne(); });
  $("question").addEventListener("keydown", e => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); askOne(); }
  });
  $("question").addEventListener("input", () => { $("clear").hidden = !$("question").value; });
  for (const id of ["begins", "place", "year-given"])
    $(id).addEventListener("change", () => { tellSettings(); if ($("answer-body").querySelector(".chronos-reading, .chronos-refusal")) askOne(); });
  const clear = () => {
    asked++;
    for (const id of ["question", "begins", "place", "year-given"]) $(id).value = "";
    $("clear").hidden = true;
    yearField($("year-given"), $("year-given-error"), false);
    tellSettings();
    $("answer-status").replaceChildren();
    $("answer-body").replaceChildren(...emptyAnswer);
  };
  $("today").addEventListener("click", () => { clear(); $("question").value = today(); askOne(); });
  $("clear").addEventListener("click", () => { clear(); remember("#chronos=one"); setTitle(""); $("question").focus(); });
  $("examples").append(...EXAMPLES.map(text => h("li", {}, h("a", { href: hashFor("one", { q: text }) }, text))));
  return clear;
}
let clearOne;

/* ---------- Choose from lists ---------- */

let rulerList = [];
function fillYears() {
  const ruler = rulerList.find(r => String(r.id) === $("ruler").value);
  const select = $("regnal-year");
  select.disabled = !ruler;
  select.replaceChildren(h("option", { value: "" }, ruler ? "Choose a year" : "Choose a ruler first"),
    ...(ruler?.years ?? []).map(y => h("option", { value: y.value }, y.label)));
}
function setUpChoose() {
  try { rulerList = has("rulers") ? api.rulers() : []; } catch (error) { console.error(error); }
  let feastList = [];
  try { feastList = has("feasts") ? api.feasts() : []; } catch (error) { console.error(error); }
  root.querySelector('[data-needs="rulers"]').hidden = rulerList.length > 0;
  root.querySelector('[data-needs="feasts"]').hidden = feastList.length > 0;
  $("ruler").disabled = !rulerList.length;
  $("feast").disabled = !feastList.length;
  const groups = new Map([["england", []]]);
  for (const r of rulerList) groups.set(r.place, [...groups.get(r.place) ?? [], r]);
  const names = new Map((has("places") ? api.places() : []).map(p => [p.id, p.name]));
  $("ruler").append(...[...groups].map(([place, list]) =>
    h("optgroup", { label: place === "rome" ? "Popes" : names.get(place) ?? place }, list.map(r => h("option", { value: r.id }, r.called)))));
  $("month").append(...MONTHS.map((name, i) => h("option", { value: i + 1 }, name)));
  $("feast").append(...feastList.map(f => h("option", { value: f.id }, f.name)));
  $("ruler").addEventListener("change", () => { fillYears(); choose(); });
  $("month").addEventListener("change", () => { fillDays(); choose(); });
  for (const radio of all("[name=chronos-by]")) radio.addEventListener("change", () => { showBy(radio.value); choose(); });
  for (const id of ["regnal-year", "feast", "near", "day"]) $(id).addEventListener("change", () => choose());
  $("choose-form").addEventListener("submit", e => { e.preventDefault(); choose(); });
}
const LENGTHS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];      // the reader refuses 29 February in a common year
function fillDays() {
  const month = Number($("month").value), before = $("day").value;
  $("day").disabled = !month;
  $("day").replaceChildren(h("option", { value: "" }, "The whole month"),
    ...Array.from({ length: month ? LENGTHS[month - 1] : 0 }, (_, i) => h("option", { value: i + 1 }, String(i + 1))));
  $("day").value = before;
  if ($("day").selectedIndex < 0) $("day").value = "";
}
function showBy(by) {
  root.querySelector(`[name=chronos-by][value=${by}]`).checked = true;
  for (const field of all("[data-by]")) field.hidden = field.dataset.by !== by;
}
let waitingChoose = [];
async function choose(push = true) {
  const ruler = $("ruler"), year = $("regnal-year"), feast = $("feast"), near = $("near");
  near.disabled = !feast.value;
  const byDate = root.querySelector("[name=chronos-by]:checked").value === "date", month = $("month"), day = $("day");
  if (push) remember(hashFor("choose", { ruler: ruler.value, year: year.value,
    ...(byDate ? { by: "date", month: month.value, day: month.value && day.value } : { feast: feast.value, near: feast.value && near.value }) }));
  if (!ruler.value || !year.value) {
    asked++;
    $("choose-status").replaceChildren();
    $("choose-body").replaceChildren(...waitingChoose);
    return;
  }
  // The question is put in words, so that both ways of asking give the same answer.
  const regnal = /[a-z]/i.test(year.value) ? year.value : `${year.value} ${ruler.selectedOptions[0].textContent}`;
  const words = byDate ? (month.value ? `${day.value ? `${day.value} ` : ""}${month.selectedOptions[0].textContent}, ${regnal}` : regnal)
    : feast.value
    ? `${near.value ? near.value + " " : ""}${feast.selectedOptions[0].textContent}, ${regnal}` : regnal;
  setTitle(words);
  if (await answer(words, {}, "choose-status", "choose-body"))
    $("choose-body").prepend(h("p", { class: "chronos-asked" }, "You asked for: ", h("a", { href: hashFor("one", { q: words }) }, words)));
}

/* ---------- Calendar ---------- */

// 10 February 1539/40 is in the English year 1539.
function seeYear(reading) {
  const place = reading.place ?? home;
  const { year, begins } = api.yearHolding(reading.calendar, reading.date_from, place);
  return h("a", { class: "chronos-button", href: hashFor("calendar", { year, style: reading.calendar, begins, home: place === "england" ? "" : place }) }, `See the year ${year}`);
}

// "1 to 24 March came before the year 1539 began": said in words, not only by the grey.
function partial(month, year) {
  return ["before", "after"].map(side => {
    const days = month.days.filter(d => d.outside === side).map(d => d.day);
    if (!days.length) return null;
    const span = days.length === 1 ? days[0] : `${days[0]} to ${days.at(-1)}`;
    return h("p", { class: "chronos-partial" }, `${span} ${month.name} came ${side === "before" ? `before the year ${year} began` : `after the year ${year} had ended`}.`);
  });
}

function monthTable(month, year, id) {
  const rows = [], names = week();
  let row = [], last = null, gap = null;
  for (const day of month.days) {
    const column = names.indexOf(day.weekday);
    if (row.length > column || (column === 0 && row.length)) { rows.push(row); row = []; }
    while (row.length < column) row.push(null);
    row.push(day);
    if (last !== null && day.day !== last + 1) gap = [last, day.day];
    last = day.day;
  }
  if (row.length) rows.push(row);
  const feasts = month.days.filter(d => d.feasts.length);
  const title = `${month.name} ${month.label}`;
  return h("section", { class: "chronos-month", id: `chronos-${id}`, "aria-label": title, tabindex: "-1" },
    h("h3", {}, title),
    h("table", {},
      h("caption", { class: "chronos-hidden" }, title),
      h("thead", {}, h("tr", {}, names.map(d => h("th", { scope: "col" }, h("abbr", { "data-tip": d, "aria-label": d }, d.slice(0, 2)))))),
      h("tbody", {}, rows.map(r => h("tr", {}, Array.from({ length: 7 }, (_, i) => r[i]).map(d =>
        h("td", { class: d?.outside && "chronos-outside" }, d ? (d.feasts.length ? h("b", { "data-tip": d.feasts.join("; ") }, String(d.day)) : String(d.day)) : "")))))),
    partial(month, year),
    gap && h("p", { class: "chronos-gap" }, `The day after ${gap[0]} was ${gap[1]}.`),
    feasts.length > 0 && h("ul", { class: "chronos-feasts", "aria-label": `Feasts in ${month.name}` },
      feasts.map(d => h("li", {}, h("b", {}, String(d.day)), h("span", {}, d.feasts.join("; "))))));
}

// Where the year began and ended, unless it ran from January to December as ours does, and what is not known.
function yearNotice(data, year, style, begins) {
  const link = (values, text) => h("a", { href: hashFor("calendar", { year, style, begins, home: homeInLink(), ...values }) }, text);
  const parts = [];
  const other = style === "julian" ? "gregorian" : "julian";
  if (!data.usedThere) parts.push(`${STYLES[style].split(" (")[0]} was not the calendar used in ${data.place} at the start of ${year}. `, link({ style: other }, `Show ${year} in the ${other === "julian" ? "Old" : "New"} Style`), " instead. ");
  else if (!data.recorded && !begins) parts.push(`When the year then began in ${data.place} is not recorded here. It is shown from 1 January. `);
  if (data.begins !== "01-01") {
    const usual = !begins && data.customs.length === 1;
    parts.push(`${usual ? `In ${data.place} the year ${year}` : `Begun in this way, the year ${year}`} ran from ${data.first} to ${data.last}. `);
    if (!begins && data.customs.length > 1) parts.push(`More than one custom was in use: the year began ${data.customs.map(id => api.yearStyles().find(s => s.id === id).name).join(", or ")}. The first is shown, and you can choose another. `);
    if (!begins && data.note) parts.push(`${data.note}. `);
    parts.push(link({ begins: "01-01" }, `Show ${year} from 1 January`), " instead. ");
  }
  if (home !== "england") parts.push("The feasts marked are those kept in England. Elsewhere some fell on other days.");
  return parts.length ? h("p", { class: "chronos-notice" }, parts) : null;
}

async function showYear(push = true) {
  if (!yearField($("year"), $("year-error"), true)) { if (push) $("year").focus(); return; }
  const year = Number($("year").value);
  const style = root.querySelector("[name=chronos-style]:checked").value;
  const begins = $("year-from").value;
  if (push) remember(hashFor("calendar", { year, style, begins, home: homeInLink() }));
  setTitle(`${year}, ${style === "julian" ? "Old" : "New"} Style`);
  const body = $("calendar-body");
  if (!has("historicYear")) { body.replaceChildren(notReady("The calendar")); $("calendar-status").textContent = "The calendar is not ready yet."; return; }
  let data;
  try { data = api.historicYear(style, year, begins, home); }
  catch (error) {
    body.replaceChildren(h("p", { class: "chronos-notice" }, `The calendar for ${year} could not be shown. ${error.message ?? ""}`));
    $("calendar-status").textContent = `The calendar for ${year} could not be shown.`;
    return;
  }
  // March can come twice.
  const ids = data.months.map((m, i) => `month-${m.name.toLowerCase()}${data.months.findIndex(x => x.name === m.name) < i ? "-again" : ""}`);
  const step = by => { $("year").value = year + by; showYear().then(() => $(by < 0 ? "year-before" : "year-after")?.focus()); };
  body.replaceChildren(
    h("div", { class: "chronos-year-head" },
      h("h3", {}, `${year}, ${STYLES[style]}`),
      h("div", { class: "chronos-row" },
        year > 1 && h("button", { type: "button", class: "chronos-second", id: "chronos-year-before", onclick: () => step(-1) }, h("span", { "aria-hidden": "true" }, "← "), String(year - 1), h("span", { class: "chronos-hidden" }, ", the year before")),
        year < 9999 && h("button", { type: "button", class: "chronos-second", id: "chronos-year-after", onclick: () => step(1) }, String(year + 1), h("span", { class: "chronos-hidden" }, ", the year after"), h("span", { "aria-hidden": "true" }, " →")))),
    yearNotice(data, year, style, begins),
    h("dl", { class: "chronos-facts" },
      h("dt", {}, "Easter"), h("dd", {}, data.easters.map(date => longDate(date)).join(" and ") || "No Easter fell in this year"),
      data.regnal?.length > 0 && [h("dt", {}, "Regnal years"), data.regnal.length === 1 ? h("dd", {}, data.regnal[0])
        : h("dd", {}, data.regnal.map((r, i) => [i ? h("br") : null, r]))]),
    h("nav", { class: "chronos-jump", "aria-label": "Go to a month" },
      data.months.map((m, i) => h("a", {
        href: location.hash, "aria-label": `${m.name} ${m.label}`,
        onclick: e => {
          e.preventDefault();                 // the address keeps the question, not the month
          const month = $(ids[i]);
          month.scrollIntoView({ block: "start" });
          month.focus({ preventScroll: true });
        },
      }, m.name.slice(0, 3)))),
    h("div", { class: "chronos-months" }, data.months.map((m, i) => monthTable(m, year, ids[i]))));
  $("calendar-status").textContent = `Showing ${year}, ${STYLES[style]}.`;
}

function setUpCalendar() {
  $("calendar-form").addEventListener("submit", e => { e.preventDefault(); showYear(); });
  $("year-from").addEventListener("change", () => { if ($("year").value) showYear(); });
  for (const radio of all("[name=chronos-style]"))
    radio.addEventListener("change", () => { if ($("year").value) showYear(); });
}

/* ---------- Many dates ---------- */

const COLUMNS = ["line", "original", "readings", "reading", "written", "weekday", "calendar", "date_from", "date_to",
  "status", "explanation", "assumptions", "refusal", "jdn_from", "jdn_to", "iso_from", "iso_to"];
let listRows = [];
let listTurn = 0;

const cell = value => {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};
function saveCsv() {
  const text = "\ufeff" + [COLUMNS, ...listRows.map(r => COLUMNS.map(c => r[c]))].map(r => r.map(cell).join(",")).join("\r\n") + "\r\n";
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  h("a", { href: url, download: "chronos-dates.csv" }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
const listHash = () => hashFor("list", { q: $("lines").value.trim(), begins: $("list-begins").value, place: $("list-place").value, home: homeInLink() });

async function convertList(push = true) {
  const turn = ++listTurn;
  const lines = $("lines").value.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const body = $("list-body");
  listRows = [];
  body.replaceChildren();
  $("save-csv").disabled = true;
  $("list-link").hidden = true;
  if (!lines.length) { say("list-status", "Paste at least one date first."); if (push) $("lines").focus(); return; }
  if (!has("read")) { say("list-status", "The converter is not ready yet, so the list cannot be converted."); return; }
  const linkable = listHash().length <= LINK_LIMIT;
  if (push) remember(linkable ? listHash() : "#chronos=list");
  setTitle("Many dates");
  const options = settings($("list-begins").value, $("list-place").value);
  const rows = [];
  let refused = 0, several = 0;
  for (const [i, original] of lines.entries()) {
    let result;
    try { result = await api.read(original, options); }
    catch (error) { console.error(error); result = { refusal: "Something went wrong in this page. The fault is not in the date.", readings: [] }; }
    if (turn !== listTurn) return;
    const readings = result.readings ?? [];
    const refusal = result.refusal ?? (readings.length ? "" : "No meaning was found for these words.");
    if (!readings.length) { refused++; rows.push({ line: i + 1, original, readings: 0, refusal }); }
    if (readings.length > 1) several++;
    readings.forEach((r, n) => rows.push({ ...r, line: i + 1, original, readings: readings.length, reading: n + 1,
      assumptions: (r.assumptions ?? []).join(" | "), refusal }));
    if (i < LIST_SHOWN) body.append(h("li", {},
      h("p", { class: "chronos-asked" }, h("a", { href: hashFor("one", { q: original, begins: $("list-begins").value, place: $("list-place").value, home: homeInLink() }) }, original)),
      h("div", {}, readings.length > 1 && h("p", {}, plural(readings.length, "reading", "readings")),
        readings.map(r => h("p", { class: "chronos-found" }, r.written, r.status !== "verified" && h("small", {}, ` ${(STATUS[r.status] ?? [r.status])[0]}`))),
        !readings.length && h("p", {}, h("strong", {}, "Not converted. "), refusal))));
    if (i % 50 === 49) await new Promise(done => setTimeout(done));   // let the page breathe
  }
  if (turn !== listTurn) return;
  listRows = rows;
  $("save-csv").disabled = false;
  $("list-link").hidden = !linkable;
  say("list-status", [
    `${lines.length - refused} of ${plural(lines.length, "date", "dates")} converted.`,
    several ? ` ${several} with more than one reading.` : "",
    refused ? ` ${refused} not converted.` : "",
    lines.length > LIST_SHOWN ? ` The first ${LIST_SHOWN} are shown. The CSV file has them all.` : "",
  ].join(""));
}
function setUpList() {
  $("list-form").addEventListener("submit", e => { e.preventDefault(); convertList(); });
  $("save-csv").addEventListener("click", saveCsv);
  $("list-link").addEventListener("click", e => copy(location.href.split("#")[0] + listHash(), e.currentTarget));
  // What is saved must always match what is in the box and the two settings.
  for (const id of ["lines", "list-begins", "list-place"]) $(id).addEventListener("input", () => {
    if (!listRows.length) return;
    $("save-csv").disabled = true;
    $("list-link").hidden = true;
    say("list-status", "The list has changed. Convert it again before you save.");
  });
}

/* ---------- moving about ---------- */

const VIEWS = ["one", "choose", "calendar", "list", "table"];
let current = "one";

async function route(moveFocus) {
  const values = new URLSearchParams(location.hash.slice(1));
  if (!values.has("chronos")) return;              // the address is another tool's
  const view = VIEWS.includes(values.get("chronos")) ? values.get("chronos") : "one";
  const get = key => values.get(key) ?? "";
  if (get("calendars") === "all" && !visit) { visit = [...everyCalendar]; showLikes(); }
  // #chronos=today, where the address to give people leads (landing.html): the day it is, which then stands in the address.
  if (values.get("chronos") === "today") {
    values.set("chronos", "one"); values.set("q", today());
    history.replaceState(history.state, "", `#${values}`);
  }
  const changed = view !== current;
  current = view;
  for (const v of VIEWS) $(`view-${v}`).hidden = v !== view;
  for (const link of all(".chronos-views a")) {
    if (link.dataset.view === view) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  keepPlace();
  setTitle("");
  if (changed && moveFocus) {
    const title = $(`view-${view}`).querySelector("h2");
    title.tabIndex = -1;
    title.focus({ preventScroll: true });
    root.scrollIntoView({ block: "start", behavior: "instant" });
  }
  // A question brings its own place, and none means England. Without a question the saved choice stands.
  setHome(get("q") || get("year") ? get("home") || "england" : likes.home);
  if (view === "one") {
    if (!get("q")) return clearOne();
    $("question").value = get("q");
    $("begins").value = get("begins");
    $("place").value = get("place");
    $("year-given").value = get("year");
    for (const id of ["begins", "place"]) if ($(id).selectedIndex < 0) $(id).value = "";
    await askOne(false);
    if (moveFocus) showOnPhone("answer");
  } else if (view === "choose") {
    $("ruler").value = get("ruler");
    if ($("ruler").selectedIndex < 0) $("ruler").value = "";
    fillYears();
    showBy(get("by") === "date" ? "date" : "feast");
    $("month").value = get("month");
    fillDays();
    for (const [id, key] of [["regnal-year", "year"], ["feast", "feast"], ["near", "near"], ["month", "month"], ["day", "day"]]) {
      $(id).value = get(key);
      if ($(id).selectedIndex < 0) $(id).value = "";
    }
    await choose(false);
  } else if (view === "calendar") {
    if (get("year")) {
      $("year").value = get("year");
      const radio = root.querySelector(`[name=chronos-style][value="${get("style") === "gregorian" ? "gregorian" : "julian"}"]`);
      radio.checked = true;
      $("year-from").value = get("begins");
      if ($("year-from").selectedIndex < 0) $("year-from").value = "";
    } else if (!$("year").value) $("year").value = lastYear;
    await showYear(false);
  } else if (view === "table") {
    setTitle("A table of dates");
  } else if (get("q")) {
    $("lines").value = get("q");
    $("list-begins").value = get("begins");
    $("list-place").value = get("place");
    for (const id of ["list-begins", "list-place"]) if ($(id).selectedIndex < 0) $(id).value = "";
    await convertList(false);
  }
}

/* ---------- panels ---------- */

function setUpPanels() {
  $("status-terms").append(...Object.values(STATUS).flatMap(([mark, meaning]) => [h("dt", {}, mark), h("dd", {}, meaning)]));
  for (const button of all("[data-opens]")) button.addEventListener("click", () => {
    const panel = $(button.dataset.opens);
    panel.opener = button;
    panel.showModal();
    panel.querySelector(".chronos-dialog-body").scrollTop = 0;
  });
  for (const panel of all("dialog")) {
    // Focus goes back to the button that opened the panel, unless a link in it led elsewhere.
    panel.addEventListener("close", () => { if (!panel.leaving) panel.opener?.focus(); panel.leaving = false; });
    panel.addEventListener("click", e => {
      const link = e.target.closest("a[data-closes]");
      if (link) panel.leaving = new URLSearchParams(link.hash.slice(1)).get("chronos") !== current;
      if (e.target === panel || e.target.closest("[data-closes]")) panel.close();
    });
  }
}

function showSources() {
  let list = [];
  try { list = has("sources") ? api.sources() : []; } catch (error) { console.error(error); }
  if (!list.length) return;
  $("sources-body").replaceChildren(h("ul", { class: "chronos-works" }, list.map(s => h("li", {},
    s.author ? `${s.author}, ` : "", /^https?:/.test(s.url ?? "") ? h("a", { href: s.url }, s.title) : h("strong", {}, s.title), s.year ? ` (${s.year})` : "",
    s.used_for && h("p", {}, `Used for: ${s.used_for}`),
    s.rights && h("p", {}, `Rights: ${s.rights}`)))));
}

function showVersion() {
  let version = "";
  try { version = has("version") ? api.version() : ""; } catch (error) { console.error(error); }
  if (version) $("version").textContent = `Version ${version}`;
}

/* ---------- start ---------- */

/** Chronos put into `host`, once: { show, hide, route }. The page's own title comes back when it is hidden. */
export async function mountChronos(host) {
  root = host;
  root.classList.add("chronos-app");
  root.innerHTML = view;                 // this module's own markup: nothing typed or read is ever set as HTML
  waitingChoose = [...$("choose-body").childNodes];
  setUpPanels();
  clearOne = setUpOne();
  await loadConverter();
  if (!has("read")) {
    $("not-ready").textContent = "The converter is not ready yet, or did not load. You can look round the page, but it cannot answer. If you expected it to work, check your connection and reload the page.";
    $("not-ready").hidden = false;
  }
  fillLists();
  setUpLikes();
  setUpChoose();
  setUpCalendar();
  setUpList();
  const tableView = setUpTable({ $, h, say, plural, api: () => api, status: STATUS, home: () => home });
  showSources();
  showVersion();
  return {
    async show() {
      if (!shown) { pageTitle = document.title; shown = true; }
      await route(false);
      root.dataset.ready = "true";       // for the browser checks
    },
    hide() {
      if (visit) { visit = null; showLikes(); }
      for (const panel of all("dialog[open]")) panel.close();
      shown = false; document.title = pageTitle;
    },
    route: () => route(true),
    table: tableView,
    ready: () => has("read"),
  };
}
