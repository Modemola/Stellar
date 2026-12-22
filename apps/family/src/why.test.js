import { describe as group, expect, it } from "vitest";
import { whyNotCounted, whyUnusual } from "./why.js";

const now = 1_800_000_000, day = 86400, to = "GSCAM", ago = (s) => BigInt(now - s);
// Her vault while $900 is paused: that money is not in `balance`.
const family = (x = {}) => ({ balance: 1070_0000000n, payments: 5, staked_since: ago(9 * day), reports: [], ...x });
const why = (amount, f) => whyNotCounted({ amount, to }, f, now);

group("why a block added no warning (contracts/vault, block)", () => {
  it("names the rule that applied, never a different one", () => {
    expect(why(30, family())).toMatch(/\$50 or more/); // the $30 button
    expect(why(900, family({ reports: [["GA", ago(1)], ["GB", ago(2)], ["GC", ago(3)]] }))).toMatch(/already warned about 3 accounts/);
    expect(why(900, family({ payments: 0 }))).toMatch(/too new/);
    expect(why(900, family({ staked_since: ago(5) }))).toMatch(/too new/);
    expect(why(60, family({ balance: 30_0000000n }))).toMatch(/\$100 or more stays/);
    expect(why(60, family({ balance: 30_0000000n, staked_since: undefined }))).toMatch(/\$100 or more stays/);
  });
  it("counts the paused money as part of the stake: it goes back first", () => {
    expect(why(900, family({ balance: 0n }))).not.toMatch(/\$100 or more/);
  });
  it("doesn't call an old family too new, and says nothing it doesn't know", () => {
    for (const f of [family(), undefined]) for (const n of [30, 900]) expect(why(n, f)).not.toMatch(/too new/);
    expect(why(900, family())).toMatch(/didn't add a network warning this time\.$/);
    // Old warnings don't count, and warning about the same scammer again is free.
    expect(why(900, family({ reports: ["GA", "GB", "GC"].map((a) => [a, ago(31 * day)]) }))).toMatch(/this time/);
    expect(why(900, family({ reports: ["GA", "GB", to].map((a) => [a, ago(9)]) }))).toMatch(/this time/);
  });
});

group("why an amount is unusual (contracts/firewall, check; contracts/vault, judge)", () => {
  it("never explains a small part of her balance as the reason", () => {
    expect(whyUnusual(900, 1970, 30)).toBe("Unusual for Ada: 46% of her balance");
    expect(whyUnusual(120, 1970, 30)).toBe("Unusual for Ada: she usually pays about $30"); // was "6% of her balance"
    expect(whyUnusual(120, 1100, 900)).toMatch(/within 24 hours/); // $900 earlier today
    expect(whyUnusual(30, 0, 0)).toMatch(/of her balance/);
  });
});
