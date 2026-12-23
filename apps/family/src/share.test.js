import { describe, expect, it } from "vitest";
import { cardWord, shareText, typedUrl, warningUrl } from "./share.js";

const SCAM = "GDIA7RDPVJ2X27UQJ3OZE4MYSRYI7JV3T6YCJCA3AW77UTU3XT35IHWO";
const HASH = "ab".repeat(32);

describe("warning link", () => {
  it("carries only the address and the block hash", () => {
    const u = new URL(warningUrl(SCAM, HASH, "https://modemola.github.io/Stellar/index.html"));
    expect(u.origin + u.pathname).toBe("https://modemola.github.io/Stellar/warn.html");
    expect([...u.searchParams.keys()]).toEqual(["a", "tx"]);
    expect(u.searchParams.get("a")).toBe(SCAM);
    expect(u.searchParams.get("tx")).toBe(HASH);
  });
  it("drops anything that isn't a transaction hash", () => {
    const u = new URL(warningUrl(SCAM, "<script>", "https://x.test/"));
    expect(u.searchParams.has("tx")).toBe(false);
    expect(new URL(warningUrl(SCAM, undefined, "https://x.test/")).searchParams.has("tx")).toBe(false);
  });
  it("prints an address on the picture that opens wherever the app is hosted", () => {
    expect(typedUrl(warningUrl(SCAM, HASH, "https://stellar-pause.vercel.app/"))).toBe("stellar-pause.vercel.app/warn.html");
  });
});

describe("share picture", () => {
  it("says what the warning page will say, never more", () => {
    expect([1, 2, 3, 32].map(cardWord)).toEqual(["CAUTION", "CAUTION", "DANGER", "DANGER"]);
  });
});

describe("share text", () => {
  it("says what happened, that it's a testnet demo, and ends with the link", () => {
    const t = shareText({ amount: 900, scam: true, flags: 40 }, "https://x.test/warn.html?a=G");
    expect(t).toContain("$900 fake-bank scam");
    expect(t).toContain("Stellar testnet demo");
    expect(t).toContain("32+ families");
    expect(t.endsWith("https://x.test/warn.html?a=G")).toBe(true);
  });
  it("doesn't call a payment a scam unless it was the story's scam", () => {
    const t = shareText({ amount: 120, scam: false, flags: 1 }, "u");
    expect(t).not.toContain("scam");
    expect(t).toContain("My block is the first,");
  });
  it("doesn't join a family that isn't there yet", () => {
    const say = (flags) => shareText({ amount: 900, scam: true, flags }, "u");
    expect(say(1)).toContain("My block is the first, and now every wallet"); // was "My block joins 1 family"
    expect(say(2)).toContain("My block joins 2 families, and now every wallet");
  });
});
