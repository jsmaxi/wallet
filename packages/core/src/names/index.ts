// A name a person gives a wallet on their own device, to tell wallets apart at a glance.
//
// It is a label and nothing more. It is not stored on the network, it is not part of the wallet,
// and it proves nothing: the address is what identifies a wallet. So it is kept short and plain:
// letters and digits only, with no spaces, signs or look-alike characters from other scripts.

/** The most characters a wallet name can have. */
export const WALLET_NAME_MAX = 12;

const ALLOWED = /^[A-Za-z0-9]+$/;

export type WalletNameCheck =
  | { ok: true; name: string }
  | { ok: false; problem: 'empty' | 'too-long' | 'characters'; message: string };

/** Whether this text can be a wallet name, exactly as written. Nothing is trimmed or changed. */
export function checkWalletName(text: unknown): WalletNameCheck {
  if (typeof text !== 'string' || text.length === 0) {
    return { ok: false, problem: 'empty', message: 'A name has at least one character.' };
  }
  if (text.length > WALLET_NAME_MAX) {
    return { ok: false, problem: 'too-long', message: `A name has at most ${WALLET_NAME_MAX} characters.` };
  }
  if (!ALLOWED.test(text)) {
    return { ok: false, problem: 'characters', message: 'A name is made of the letters a to z, A to Z and the digits 0 to 9.' };
  }
  return { ok: true, name: text };
}

/**
 * What a name field holds after something was typed or pasted into it: the characters a name can
 * have, in their order, up to the longest name. The result is empty or a valid name.
 */
export function typeWalletName(text: string): string {
  return text.replace(/[^A-Za-z0-9]/g, '').slice(0, WALLET_NAME_MAX);
}
