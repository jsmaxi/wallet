// Fee payer that asks the sponsor service to pay. The app sends the call and the wallet's
// authorization. The service checks them against its own rules, pays and submits. No key that
// can pay for anything is kept in this browser.
import type { FeePayer } from '@jayx/core';
import { waitForTransaction } from './stellar';

const named = (name: string, message: string): Error => Object.assign(new Error(message), { name });

type Answer = { hash?: unknown; error?: { code?: unknown; message?: unknown } } | null;

/** Turns the service's answer into an error the engine can explain. */
function refusal(status: number, answer: Answer): Error {
  const code = typeof answer?.error?.code === 'string' ? answer.error.code : '';
  const said = typeof answer?.error?.message === 'string' ? answer.error.message.slice(0, 300) : `status ${status}`;
  const message = `The fee sponsor answered: ${said}`;
  if (code === 'over-limit') return named('OverLimit', message);
  if (code === 'would-fail') return named('SimulationFailed', message);
  if (code === 'not-accepted') return named('TransactionFailed', message);
  // "Retry later" in the text is what marks it as busy for the engine.
  if (code === 'busy' || status === 429) return new Error(/retry later/i.test(message) ? message : `${message} Retry later.`);
  if (status === 403 || status === 400 || status === 413) return named('SponsorRefused', message);
  return named('SponsorUnavailable', message);
}

export function createSponsorFeePayer(url: string): FeePayer {
  let ready: Promise<void> | null = null;

  async function check(): Promise<void> {
    let response: Response;
    try {
      response = await fetch(`${url}/sponsor`);
    } catch {
      throw named('SponsorUnavailable', 'The fee sponsor could not be reached.');
    }
    if (!response.ok) throw named('SponsorUnavailable', `The fee sponsor answered status ${response.status}.`);
  }

  return {
    kind: 'sponsor',
    prepare() {
      if (!ready) {
        const attempt = check();
        ready = attempt;
        attempt.catch(() => { if (ready === attempt) ready = null; });
      }
      return ready;
    },
    async submit(call) {
      let response: Response;
      try {
        response = await fetch(`${url}/sponsor`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ func: call.func, auth: call.auth }),
        });
      } catch (error) {
        // The request may have arrived even though no answer came back.
        throw named('OutcomeUnknown', `No answer from the fee sponsor: ${String((error as { message?: unknown })?.message ?? error)}`);
      }
      const answer = await response.json().catch(() => null) as Answer;
      if (response.status === 202 && typeof answer?.hash === 'string' && /^[0-9a-f]{64}$/.test(answer.hash)) {
        return waitForTransaction(answer.hash);
      }
      throw refusal(response.status, answer);
    },
  };
}
