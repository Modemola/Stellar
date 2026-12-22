// The reason behind a decision, in one sentence. Each must match the
// contracts' own rules (contracts/vault, contracts/firewall), so they are
// pure and unit-tested (why.test.js). Amounts are plain test dollars.
import dep from "../../../deployments/testnet.json";
import { brief } from "./format.js";
const P = dep.params.vault, MIN_BLOCK = dep.params.firewallMinFlagUsd, STAKE = Number(P.min_stake) / 1e7;

/** Why an amount is unusual for Ada: a big part of what she has, much more
 * than she usually pays, or a lot going out in one day in smaller parts. */
export function whyUnusual(amount, balance, typical) {
  const part = Math.round((amount / Math.max(balance, 1)) * 100);
  if (part >= 25) return `Unusual for Ada: ${part}% of her balance`;
  if (typical > 0 && amount > typical * 3) return `Unusual for Ada: she usually pays about ${brief(typical)}`;
  return "Unusual for Ada: more than half her money would leave within 24 hours";
}

/** Why a guardian's block protected Mum but added no warning for others.
 * `family` is her vault as read while the payment to `to` was paused; `now`
 * is ledger time. */
export function whyNotCounted({ amount, to }, family, now) {
  const given = (family?.reports || []).filter(([, t]) => now - Number(t) < P.signal_window).map(([who]) => who);
  const why = amount < MIN_BLOCK ? `only a blocked payment of ${brief(MIN_BLOCK)} or more counts, so nobody can smear an account for small change.`
    : given.length >= P.max_reports && !given.includes(to) ? `this family has already warned about ${P.max_reports} accounts in the last 30 days, the most one family can, so nobody can flood the network.`
    : !family ? ""
    : Number(family.balance) / 1e7 + amount < STAKE ? `a family's block counts only while ${brief(STAKE)} or more stays in its vault to back it, so fake families cost real money.`
    : family.payments < P.min_payments || !family.staked_since || now - Number(family.staked_since) < P.min_age ? `this family is too new. Its blocks count after ${P.min_payments} completed payment and ${P.min_age} seconds with ${brief(STAKE)} in the vault on testnet (2 payments and 7 days for real), so fake accounts can't smear anyone.`
    : "";
  return `This block protected Mum but didn't add a network warning${why ? `: ${why}` : " this time."}`;
}
