import { describe as group, expect, it } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import { badInput, isSecret } from "./address.js";
import { CONTRACTS } from "./chain.js";

const good = Keypair.random().publicKey();
group("what is typed into the address box", () => {
  it("passes real addresses with a real amount", () => {
    for (const a of [good, CONTRACTS.vault]) expect(badInput(a, 20)).toBe("");
  });
  it("names the mistake", () => {
    expect(badInput("", 20)).toMatch(/Paste a Stellar address/);
    expect(badInput(good.slice(0, 55) + (good[55] === "A" ? "B" : "A"), 20)).toMatch(/typing mistake/);
    expect(badInput("M" + "A".repeat(68), 20)).toMatch(/shared \(M…\)/);
    for (const a of ["hello", good.toLowerCase(), good + "A", "<b>"]) expect(badInput(a, 20)).toMatch(/doesn't look like/);
    for (const n of [0, -5, NaN, 1e13]) expect(badInput(good, n)).toMatch(/amount above \$0, up to \$1 trillion/); // $10 trillion is above $0 too
  });
  it("spots a secret key, so the page can clear it", () => {
    expect(isSecret(Keypair.random().secret())).toBe(true);
    expect(isSecret(good)).toBe(false);
  });
});
