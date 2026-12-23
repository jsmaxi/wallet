// What the wallet needs from "an account", whoever provides it. The engine and the screens
// talk to this interface only. The smart-account library sits behind it, in one adapter file.

export type Wallet = {
  /** The wallet's address on the network (a contract address, C…). */
  address: string;
  /** Identifier of the passkey that controls it. Public, not a secret. */
  passkeyId: string;
};

export interface AccountPort {
  /** Reopens the wallet this browser was last signed in to. Never asks for the passkey. */
  restore(): Promise<Wallet | null>;
  /** Creates a passkey and a new wallet controlled by it. Asks for the passkey once. */
  create(label: string): Promise<Wallet>;
  /**
   * Opens the wallet that belongs to a passkey the person picks. Asks for the passkey once, also
   * while another wallet is open. With `only`, the device is asked for that wallet's passkey and
   * for no other.
   */
  signIn(only?: Wallet): Promise<Wallet>;
  /**
   * Opens a wallet this browser has opened before, from what it kept of it. Never asks for the
   * passkey: an open wallet shows public information, and every signature asks for its passkey.
   * If it cannot be opened, whatever was open stays open.
   */
  open(wallet: Wallet): Promise<Wallet>;
  /** Closes the wallet on this browser. The wallet and its passkey stay as they are. */
  signOut(): Promise<void>;
}
