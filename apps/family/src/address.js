// What people paste into an address box. Pure, so it is unit-tested.
import { StrKey } from "@stellar/stellar-sdk";

/** A secret key (S…) pasted by mistake, or on a scammer's instruction. */
export const isSecret = (s) => /^S[A-Z2-7]{55}$/i.test(s);

/** What is wrong with what was typed, in words that help; "" if nothing is. */
export function badInput(addr, amount) {
  if (!addr) return "Paste a Stellar address first, or pick an example above.";
  if (StrKey.isValidEd25519PublicKey(addr) || StrKey.isValidContract(addr)) return amount > 0 && amount <= 1e12 ? "" : "Type an amount above $0, up to $1 trillion.";
  if (/^M[A-Z2-7]{68}$/.test(addr)) return "That's a shared (M…) address. Check the G… address behind it instead.";
  if (/^[GC][A-Z2-7]{55}$/.test(addr)) return "That address has a typing mistake in it: its built-in checksum doesn't match. Copy it again, and don't pay it as it is.";
  return "That doesn't look like a Stellar address (G… or C…, 56 characters).";
}

/** What a page asks about an address that came in a link, in dollars: a
 * typical scam ask. Under $50 a brand-new account gets no pause. */
export const LINK_ASK = 100;
/** Said beside every verdict on an account that isn't part of the demo. Test
 * families are free, so anyone can put a warning, or good standing, on the
 * test network's record of a real person's address. */
export const TESTNET_ONLY = "Stellar's test network only, where accounts and money are free. This says nothing about the same address on the real network";
