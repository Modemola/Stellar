// Money and time as text, by hand. The browser's own formatters load its whole
// language data on first use: a freeze of over 100 ms on a slow phone, right
// at start-up.
const commas = (s) => s.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
/** $1,234.50 */
export const money = (n) => "$" + commas(n.toFixed(2));
/** $1,235: whole dollars. */
export const wholeDollars = (n) => "$" + commas(String(Math.round(n)));
/** For a narrow column: $2,000 or $12.50, and $1.23M once that wouldn't fit. */
export function brief(n) {
  if (n < 1e5) return money(n).replace(".00", "");
  const [unit, letter] = n < 999_500 ? [1e3, "K"] : n < 999_500_000 ? [1e6, "M"] : [1e9, "B"];
  return "$" + Number((n / unit).toPrecision(3)) + letter;
}
/** 9:41 or 21:41, whichever the visitor's language uses; with "PM" if asked. */
export function timeOfDay(d, { suffix = false, lang = globalThis.navigator?.language || "en-US" } = {}) {
  const h = d.getHours(), m = String(d.getMinutes()).padStart(2, "0");
  if (!/^(en(?!-(GB|IE|ZA)\b)|hi|bn|ko|fil)\b/i.test(lang)) return `${h}:${m}`;
  return `${h % 12 || 12}:${m}${suffix ? (h < 12 ? " AM" : " PM") : ""}`;
}
