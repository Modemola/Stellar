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
