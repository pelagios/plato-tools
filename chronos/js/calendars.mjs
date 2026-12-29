// Julian and Gregorian calendars, by way of the Julian Day Number (JDN).
// The same program as python/historical_dates/calendars.py: see the notes there.
// JavaScript's own Date is never used, and division always rounds down, which
// matters for years before 1 BC.
import { table } from "./tables.mjs";

export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const CALENDARS = ["julian", "gregorian"];

const div = (a, b) => Math.floor(a / b);
const mod = (a, b) => a - b * Math.floor(a / b);

export class ImpossibleDate extends Error {}

const ymd = text => text.split("-").map(Number);
const before = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

// The first and last days of Sweden's own calendar, from data/reforms.csv.
export function swedishSpan() {
  const rows = table("reforms");
  return [ymd(rows.find(r => r.new === "swedish").first_new), ymd(rows.find(r => r.old === "swedish").last_old)];
}

function swedish(year, month, day) {
  const [first, last] = swedishSpan(), date = [year, month, day];
  if (before(date, first) < 0 || before(date, last) > 0) {
    throw new ImpossibleDate("Sweden's own calendar ran from 1 March 1700 to 30 February 1712");
  }
  if (!(year === 1712 && month === 2) && day > daysInMonth("julian", year, month)) {
    throw new ImpossibleDate(`month ${month} of ${year} had no day ${day} in Sweden`);
  }
  return month === 2 && day === 30 ? toJdn("julian", 1712, 2, 29) : toJdn("julian", year, month, day) - 1;
}

function known(calendar) {
  if (!CALENDARS.includes(calendar)) throw new Error(`unknown calendar: ${calendar}`);
}

export function isLeap(calendar, year) {
  known(calendar);
  if (calendar === "julian") return mod(year, 4) === 0;
  return mod(year, 4) === 0 && (mod(year, 100) !== 0 || mod(year, 400) === 0);
}

export function daysInMonth(calendar, year, month) {
  if (!(month >= 1 && month <= 12)) throw new ImpossibleDate(`there is no month ${month}`);
  if (calendar === "swedish") return year === 1712 && month === 2 ? 30 : daysInMonth("julian", year, month);
  const column = isLeap(calendar, year) ? "days_leap" : "days";
  return Number(table("months").filter(r => r.calendar === calendar)[month - 1][column]);
}

export function toJdn(calendar, year, month, day) {
  if (calendar === "swedish") return swedish(year, month, day);
  const longest = daysInMonth(calendar, year, month);
  if (!(day >= 1 && day <= longest)) {
    const name = calendar[0].toUpperCase() + calendar.slice(1);
    throw new ImpossibleDate(`month ${month} of ${year} had ${longest} days in the ${name} calendar`);
  }
  const early = month <= 2 ? 1 : 0;
  const y = year + 4800 - early;
  const m = month + 12 * early - 3;
  const days = day + div(153 * m + 2, 5) + 365 * y + div(y, 4);
  if (calendar === "julian") return days - 32083;
  return days - div(y, 100) + div(y, 400) - 32045;
}

export function fromJdn(calendar, jdn) {
  if (calendar === "swedish") {
    const last = swedishSpan()[1];
    return jdn === swedish(...last) ? last : fromJdn("julian", jdn + 1);
  }
  known(calendar);
  let rest = jdn + 32082, centuries = 0;
  if (calendar === "gregorian") {
    const shifted = jdn + 32044;
    centuries = div(4 * shifted + 3, 146097);
    rest = shifted - div(146097 * centuries, 4);
  }
  const y = div(4 * rest + 3, 1461);
  const dayOfYear = rest - div(1461 * y, 4);
  const m = div(5 * dayOfYear + 2, 153);
  return [100 * centuries + y - 4800 + div(m, 10),
    m + 3 - 12 * div(m, 10),
    dayOfYear - div(153 * m + 2, 5) + 1];
}

export const weekday = jdn => mod(jdn, 7);
export const goldenNumber = year => mod(year, 19) + 1;

export function dominicalLetters(calendar, year) {
  const letter = mod(6 - weekday(toJdn(calendar, year, 1, 1)), 7);
  const first = "ABCDEFG"[letter];
  return isLeap(calendar, year) ? first + "ABCDEFG"[mod(letter - 1, 7)] : first;
}

export function easter(calendar, year) {
  known(calendar);
  const moon = mod(year, 19);
  let full;
  if (calendar === "julian") {
    full = mod(19 * moon + 15, 30);
  } else {
    const century = div(year, 100);
    full = mod(19 * moon + century - div(century, 4) - div(8 * century + 13, 25) + 15, 30);
    if (full === 29 || (full === 28 && moon > 10)) full -= 1;
  }
  const paschal = toJdn(calendar, year, 3, 21) + full;
  return paschal + 7 - mod(weekday(paschal) + 1, 7);
}

export function iso(calendar, jdn) {
  const [year, month, day] = fromJdn(calendar, jdn);
  const two = n => String(n).padStart(2, "0");
  return `${year < 0 ? "-" : ""}${String(Math.abs(year)).padStart(4, "0")}-${two(month)}-${two(day)}`;
}
