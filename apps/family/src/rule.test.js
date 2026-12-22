import { describe, expect, it } from "vitest";
import { warnsWallets } from "./chain.js";

// Mirrors contracts/firewall `check` (tests there: a_known_business_needs_two_families_to_be_paused).
describe("when a block puts a warning in front of every wallet", () => {
  it("one family's block warns about a stranger", () => {
    expect(warnsWallets(1, true)).toBe(true);
  });
  it("a business families already pay needs a second family", () => {
    expect(warnsWallets(1, false)).toBe(false);
    expect(warnsWallets(2, false)).toBe(true);
  });
  it("no counted block, no warning; three is danger for anyone", () => {
    expect(warnsWallets(0, true)).toBe(false);
    expect(warnsWallets(3, false)).toBe(true);
  });
});
