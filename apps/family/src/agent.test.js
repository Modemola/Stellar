import { describe as group, expect, it } from "vitest";
import { agentDecision, blockedBy, writersOf, EXIT } from "./agent.js";

group("an agent's decision before it pays", () => {
  it("pays a recipient the network knows", () => {
    const d = agentDecision({ level: 0, flags: 0, new_to_network: false });
    expect(d.decision).toBe("pay");
    expect(d.exit).toBe(0);
    expect(d.reasons[0]).toMatch(/established families/);
  });
  it("asks its human about a new recipient (caution)", () => {
    const d = agentDecision({ level: 1, flags: 0, new_to_network: true });
    expect(d).toMatchObject({ decision: "ask_human", level: "caution", exit: EXIT.ask_human });
    expect(d.reasons.join()).toMatch(/New to the network/);
  });
  it("refuses a recipient families have blocked (danger)", () => {
    const d = agentDecision({ level: 2, flags: 12, new_to_network: true, unusual: true });
    expect(d).toMatchObject({ decision: "refuse", level: "danger", flags: 12, exit: EXIT.refuse });
    expect(d.reasons[0]).toBe("Blocked by 12 families in the last 30 days");
  });
  it("fails closed on an answer it can't read", () => {
    for (const bad of [undefined, null, {}, { level: 7 }, { level: "2; drop" }, { level: -1 }, { level: 1.5 }, { level: null }, { level: "" }, { level: [] }, { level: false }]) {
      const d = agentDecision(bad);
      expect(d.decision).toBe("ask_human");
      expect(d.reasons[0]).toMatch(/wasn't readable/);
    }
  });
  it("never says pay when the level is unknown, even with no flags", () => {
    expect(agentDecision({ level: NaN, flags: 0 }).decision).not.toBe("pay");
  });
});

group("whose blocks are behind a warning", () => {
  const names = { CVAULT: "Pause", CPOCKET: "Pocket" };
  const now = 10_000_000;
  it("names each registered wallet once, Pause first", () => {
    const blocks = [{ vault: "CPOCKET", at: now - 5 }, { vault: "CVAULT", at: now - 9 }, { vault: "CPOCKET", at: now - 1 }];
    expect(writersOf(blocks, names, now)).toEqual(["Pause", "Pocket"]);
  });
  it("leaves out blocks older than the window, and doesn't guess unknown writers' names", () => {
    expect(writersOf([{ vault: "CVAULT", at: now - 31 * 86400 }, { vault: "CX", at: now }], names, now)).toEqual(["another registered wallet"]);
    expect(writersOf(undefined, names, now)).toEqual([]);
  });
  it("says it in one line", () => {
    expect(blockedBy(1, ["Pause"])).toBe("Blocked by 1 family in the last 30 days, through Pause");
    expect(blockedBy(21, ["Pause", "Pocket"])).toBe("Blocked by 21 families in the last 30 days, through Pause and Pocket");
    expect(blockedBy(40, [])).toBe("Blocked by 32+ families in the last 30 days");
  });
  it("the decision never depends on the names", () => {
    const v = { level: 2, flags: 3 };
    expect(agentDecision(v, ["Pause", "Pocket"]).decision).toBe(agentDecision(v).decision);
  });
});
