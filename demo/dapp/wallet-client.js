// How this site talks to the wallet. The wallet is another site, so nothing of it runs here.
// For each request this page opens the wallet's own address in a new window and the two
// windows pass messages. The person reads the request there, in the wallet, and decides there.
//
// The methods follow the web wallet interface of the Stellar ecosystem (SEP-43) with the
// additions proposed for contract accounts: the site says what to call, and the wallet builds,
// signs and sends the transaction. That proposal is a draft and may change.

const CHANNEL = 'jayx-wallet/1';

/** The answer codes of the interface. */
export const CODES = { internal: -1, service: -2, invalid: -3, refused: -4, unsupported: -5, unknownRequest: -6 };

const failure = (code, message) => Object.assign(new Error(message), { code });

/**
 * @param {string} walletUrl The address of the wallet, as the person gave it.
 */
export function createWalletClient(walletUrl) {
  const wallet = new URL(walletUrl);
  if (wallet.protocol !== 'https:' && wallet.protocol !== 'http:') throw new Error('The wallet address must start with https://');
  wallet.hash = 'ask';
  // What became of the requests this page sent, by their id.
  const outcomes = new Map();
  let count = 0;

  /**
   * Opens the wallet and sends it one request. Must be called straight from a press: a browser
   * blocks a window that a page opens by itself.
   */
  function ask(method, params) {
    const id = `${Date.now()}-${++count}`;
    const opened = window.open(wallet.href, '_blank', 'popup,width=440,height=780');
    if (!opened) return Promise.reject(failure(CODES.internal, 'The browser did not open the wallet window. Allow pop-up windows for this site and try again.'));

    return new Promise((resolve, reject) => {
      let sent = false;
      const finish = (settle, outcome) => {
        window.removeEventListener('message', onMessage);
        clearInterval(watching);
        settle(outcome);
      };
      function onMessage(event) {
        // Only the window this page opened, and only while it shows the wallet's own address.
        if (event.source !== opened || event.origin !== wallet.origin) return;
        const data = event.data;
        if (!data || data.channel !== CHANNEL) return;
        if (data.type === 'ready' && !sent) {
          sent = true;
          opened.postMessage({ channel: CHANNEL, type: 'request', id, method, params }, wallet.origin);
        } else if (data.type === 'answer' && data.id === id) {
          if (data.error) finish(reject, failure(Number(data.error.code), String(data.error.message)));
          else finish(resolve, data.result);
        }
      }
      window.addEventListener('message', onMessage);
      // A window that was closed without an answer is a refusal.
      const watching = setInterval(() => {
        if (opened.closed) finish(reject, failure(CODES.refused, 'The wallet window was closed without an answer.'));
      }, 500);
    });
  }

  return {
    /** The wallet's address, after the person allowed it. */
    getAddress: () => ask('getAddress', {}),
    getNetwork: () => ask('getNetwork', {}),
    /**
     * Asks the wallet to build, sign and send a transaction with these operations (base64).
     * Resolves once the person has approved and the wallet has sent it.
     */
    async submitOperations(operations, opts = {}) {
      const result = await ask('submitOperations', { operations, opts });
      outcomes.set(result.requestId, { status: result.status, txHash: result.txHash });
      return { requestId: result.requestId };
    },
    /** What became of a request this page sent. The wallet told it when it answered. */
    async getOperationsStatus(requestId) {
      const known = outcomes.get(requestId);
      if (!known) throw failure(CODES.unknownRequest, 'This page knows no request with that id.');
      return known;
    },
  };
}
