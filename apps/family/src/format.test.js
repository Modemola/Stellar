import { describe, expect, it } from "vitest";
import { brief, money, timeOfDay, wholeDollars } from "./format.js";

describe("money as text", () => {
  it("matches the browser's own formatter", () => {
    const want = (n) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    for (const n of [0, 0.5, 9.99, 30, 120, 999.99, 1000, 1999.5, 12345.67, 987654321.09, 1e12]) expect(money(n)).toBe(want(n));
    for (const n of [0, 900, 1234.4, 1234567]) expect(wholeDollars(n)).toBe("$" + Math.round(n).toLocaleString("en-US"));
  });
  it("shortens what wouldn't fit a narrow column", () => {
    expect([0, 2000, 12.5, 99999, 1e5, 999_499, 999_600, 1_234_567, 987_654_321, 5e9].map(brief))
      .toEqual(["$0", "$2,000", "$12.50", "$99,999", "$100K", "$999K", "$1M", "$1.23M", "$988M", "$5B"]);
  });
});

describe("time of day", () => {
  const at = (h, m) => new Date(2026, 11, 22, h, m);
  it("follows the visitor's language", () => {
    expect(timeOfDay(at(13, 5), { lang: "en-US" })).toBe("1:05");
    expect(timeOfDay(at(13, 5), { lang: "en-NG", suffix: true })).toBe("1:05 PM");
    expect(timeOfDay(at(0, 0), { lang: "en", suffix: true })).toBe("12:00 AM");
    expect(timeOfDay(at(13, 5), { lang: "en-GB", suffix: true })).toBe("13:05");
    expect(timeOfDay(at(9, 41), { lang: "fr-FR" })).toBe("9:41");
  });
});
