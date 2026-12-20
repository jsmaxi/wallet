// Who pays the network fee. The person using the wallet never does: something else submits
// the transaction and pays for it. During development that is a throwaway test account kept
// in the browser. Later it is a sponsor service. Both look the same from here.

/** One contract call, ready to be put on the network: the call and its signed authorizations (base64 XDR). */
export type HostCall = {
  func: string;
  auth: string[];
};

export type Submitted = {
  /** Transaction hash. */
  hash: string;
  /** Ledger the transaction was included in. */
  ledger: number;
};

export interface FeePayer {
  readonly kind: 'development' | 'sponsor';
  /** Gets ready to pay, so that later calls do not wait. Safe to call more than once. */
  prepare(): Promise<void>;
  /** Wraps the call in a transaction, pays the fee, submits it and waits until it is final. */
  submit(call: HostCall): Promise<Submitted>;
}
