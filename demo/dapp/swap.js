// The swap example: XLM for the test token and back, through a small pool on the test network.
//
// The page reads everything it shows from the network itself: what the wallet holds, what the
// pool holds, what the pool may take, and what the pool would pay. It asks the wallet twice
// for a trade: for a permission on the token that is given, and then for the swap.
import { callOperation, previewEnvelope, readNumber, value } from './encode.js';

// The pool: this project's own test contract (contracts/test-pool in the repository).
// With null here the page shows balances only and says that the pool is missing.
const POOL = 'CB5VI2G4QF75HGNC4YT6KOJUJGNUEB4FWLEX3DZHERYZMS3NRY7DTWTP';
// XLM as contracts see it: the test network's own contract for it.
const XLM = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';

const ONE = 10_000_000n; // both tokens count in ten-millionths
const LEDGERS_PER_HOUR = 720; // a permission ends about an hour after it is given
const FEE_KEPT = 997n; // of every 1,000 units given, 997 count towards the price
const FEE_PARTS = 1_000n;
const LEAST_PARTS = 99n; // the trade fails below 99% of what the pool said it would pay
const READ_AGAIN_MS = 30_000;
const TYPING_PAUSE_MS = 350;

const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/** An amount as typed into its smallest units. Null when it is not an amount. */
function parse(text) {
  const found = /^(\d{1,12})(?:[.,](\d{0,7}))?$/.exec(text.trim());
  if (!found) return null;
  return BigInt(found[1]) * ONE + BigInt((found[2] ?? '').padEnd(7, '0'));
}

/** Smallest units as an amount to read: thousands apart, no zeros at the end, cut off after `places`. */
function words(units, places = 7) {
  const whole = (units / ONE).toLocaleString('en-US');
  const part = (units % ONE).toString().padStart(7, '0').slice(0, places).replace(/0+$/, '');
  return part === '' ? whole : `${whole}.${part}`;
}

export function setUpSwap(page) {
  const TOKENS = {
    xlm: { symbol: 'XLM', contract: XLM },
    jtest: { symbol: 'JTEST', contract: page.testToken },
  };
  const other = (name) => (name === 'xlm' ? 'jtest' : 'xlm');

  // --- What the page knows right now. Null: not read yet. ---
  let sell = 'xlm';
  let held = null; // what the connected wallet holds: { xlm, jtest }
  let pool = null; // what the pool holds: { xlm, jtest }
  let allowed = null; // what the pool may take of the token that is given
  let quote = null; // { units, out } or { units, problem }
  let trouble = ''; // set when the network could not be read
  let round = 0; // counts reads, so that a late answer to an old question is dropped
  let seen = { connected: null, onSwap: false }; // what the page looked like at the last read
  let saidTrouble = false; // the note under the button holds the "could not be read" line

  // --- Asking the network. A preview changes nothing and needs no wallet. ---
  async function preview(contract, fn, args, again = true) {
    const answer = await fetch(page.rpc, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'simulateTransaction', params: { transaction: previewEnvelope(contract, fn, args) } }),
    });
    const { result, error } = await answer.json();
    if (error) {
      // The test network sometimes answers that it is busy. One more try, a moment later.
      if (!again) throw new Error(error.message || 'The test network did not answer.');
      await wait(700);
      return preview(contract, fn, args, false);
    }
    if (result.error) throw Object.assign(new Error(String(result.error)), { fromContract: true });
    return readNumber(result.results[0].xdr);
  }
  const balance = (token, of) => preview(token.contract, 'balance', [value.address(of)]);

  /** What the pool would pay for the amount in the field. Kept apart, because typing asks it often. */
  async function readQuote(mine) {
    const units = parse($('give').value);
    if (!POOL || units === null || units <= 0n) {
      quote = null;
      return;
    }
    try {
      const out = await preview(POOL, 'quote', [value.address(TOKENS[sell].contract), value.i128(units)]);
      if (mine === round) quote = { units, out };
    } catch (error) {
      if (mine !== round) return;
      if (!error.fromContract) throw error;
      // The pool's own refusals, by their number in the contract.
      const text = String(error.message);
      quote = {
        units,
        problem: text.includes('#4') ? 'This amount is too small to trade.'
          : text.includes('#3') ? 'The pool is empty. Nothing can be traded until someone fills it.'
            : 'The pool cannot price this amount.',
      };
    }
  }

  async function read() {
    const mine = ++round;
    const { connected } = page.now();
    try {
      const [mineXlm, mineJtest, poolXlm, poolJtest, may] = await Promise.all([
        connected ? balance(TOKENS.xlm, connected) : null,
        connected ? balance(TOKENS.jtest, connected) : null,
        POOL ? balance(TOKENS.xlm, POOL) : null,
        POOL ? balance(TOKENS.jtest, POOL) : null,
        connected && POOL ? preview(TOKENS[sell].contract, 'allowance', [value.address(connected), value.address(POOL)]) : null,
        readQuote(mine),
      ]);
      if (mine !== round) return;
      held = connected ? { xlm: mineXlm, jtest: mineJtest } : null;
      pool = POOL ? { xlm: poolXlm, jtest: poolJtest } : null;
      allowed = may;
      trouble = '';
    } catch {
      if (mine !== round) return;
      trouble = 'The test network could not be read just now. The page tries again by itself.';
    }
    draw();
  }

  // --- What the button would do next, and what it says. ---
  function next() {
    const { connected, waiting, latestLedger } = page.now();
    const token = TOKENS[sell];
    const units = parse($('give').value);
    const off = (label) => ({ label, step: null });
    if (!POOL) return off('The pool is not on the test network yet');
    if (waiting) return off('Waiting for the wallet…');
    if (connected === null) return off('Connect a wallet first');
    if (units === null || units <= 0n) return off('Enter an amount');
    if (held === null || pool === null || allowed === null || latestLedger === null) return off(trouble ? 'The test network could not be read' : 'Reading the test network…');
    if (units > held[sell]) return off(`Not enough ${token.symbol}`);
    if (quote === null || quote.units !== units) return off('Reading the test network…');
    if (quote.problem) return off(quote.problem);
    const least = (quote.out * LEAST_PARTS) / 100n;
    if (allowed < units) return { label: `1. Allow the pool to take ${words(units)} ${token.symbol}`, step: 'allow', units, least };
    return { label: `2. Swap ${words(units)} ${token.symbol}`, step: 'swap', units, least };
  }

  function draw() {
    const give = TOKENS[sell];
    const get = TOKENS[other(sell)];
    $('give-token').textContent = give.symbol;
    $('get-token').textContent = get.symbol;
    $('give-held').textContent = held ? `This wallet holds ${words(held[sell])} ${give.symbol}.` : '';
    $('get-held').textContent = held ? `This wallet holds ${words(held[other(sell)])} ${get.symbol}.` : '';

    const units = parse($('give').value);
    const priced = quote !== null && quote.units === units && !quote.problem && pool !== null;
    $('get').textContent = priced ? words(quote.out) : '0';
    $('terms').hidden = !priced;
    if (priced) {
      const counted = (units * FEE_KEPT) / FEE_PARTS;
      // How far this trade itself moves the price, in hundredths of a percent.
      const moved = (counted * 10_000n) / (pool[sell] + counted);
      $('rate').textContent = `1 ${give.symbol} ≈ ${words((quote.out * ONE) / units, 4)} ${get.symbol}`;
      $('impact').textContent = moved === 0n ? 'under 0.01%' : `${moved / 100n}.${String(moved % 100n).padStart(2, '0')}%`;
      $('fee').textContent = `${words(units - counted)} ${give.symbol}`;
      $('least').textContent = `${words((quote.out * LEAST_PARTS) / 100n)} ${get.symbol}`;
      $('holds').textContent = `${words(pool.xlm, 2)} XLM and ${words(pool.jtest, 2)} JTEST`;
    }
    $('pool').textContent = POOL
      ? `The pool is a test contract: ${POOL}. It is not audited and what it holds has no value.`
      : 'The pool is not on the test network yet, so there is no price to show. Connecting and reading balances already work.';

    const plan = next();
    $('swap').textContent = plan.label;
    $('swap').disabled = plan.step === null;
    $('flip').disabled = page.now().waiting;
    $('give').disabled = page.now().waiting;
    if (page.now().waiting) return;
    if (trouble) {
      page.tell('swap-note', trouble);
      saidTrouble = true;
    } else if (saidTrouble) {
      page.tell('swap-note', '');
      saidTrouble = false;
    }
  }

  // --- The page changed: another wallet, another example, a window opened or closed. ---
  const heard = () => {
    const { connected, onSwap } = page.now();
    const changed = connected !== seen.connected || (onSwap && !seen.onSwap);
    seen = { connected, onSwap };
    if (changed) {
      held = null;
      allowed = null;
      if (onSwap) void read();
    }
    draw();
  };
  page.watch(heard);
  setInterval(() => {
    const { onSwap, waiting } = page.now();
    if (onSwap && !waiting && document.visibilityState === 'visible') void read();
  }, READ_AGAIN_MS);

  // --- Typing an amount. The price is asked for once the typing pauses. ---
  let pause = null;
  $('give').addEventListener('input', () => {
    // What was said about the last request is about another amount now.
    page.tell('swap-note', '');
    saidTrouble = false;
    draw();
    clearTimeout(pause);
    pause = setTimeout(() => {
      const mine = ++round;
      readQuote(mine).then(() => { trouble = ''; }, () => { if (mine === round) trouble = 'The test network could not be read just now. The page tries again by itself.'; }).then(draw);
    }, TYPING_PAUSE_MS);
  });

  $('flip').addEventListener('click', () => {
    sell = other(sell);
    allowed = null;
    quote = null;
    page.tell('swap-note', '');
    draw();
    void read();
  });

  // --- The press. The wallet's window has to open straight from it, so nothing is read here. ---
  $('swap').addEventListener('click', async () => {
    const plan = next();
    if (plan.step === null || !page.ready()) return;
    const { connected, latestLedger } = page.now();
    const give = TOKENS[sell];
    const get = TOKENS[other(sell)];
    const amount = `${words(plan.units)} ${give.symbol}`;
    let went;
    if (plan.step === 'allow') {
      // approve(from, spender, amount, valid until this ledger): exactly the amount, for about an hour.
      went = await page.ask(`Permission for the pool to take ${amount}`, callOperation(give.contract, 'approve', [
        value.address(connected), value.address(POOL), value.i128(plan.units), value.u32(latestLedger + LEDGERS_PER_HOUR),
      ]));
    } else {
      // swap(user, the token given, amount, the least to receive)
      went = await page.ask(`Swap ${amount} for at least ${words(plan.least)} ${get.symbol}`, callOperation(POOL, 'swap', [
        value.address(connected), value.address(give.contract), value.i128(plan.units), value.i128(plan.least),
      ]));
    }
    if (went === 'refused') return;
    await read();
    if (went === 'success' && plan.step === 'allow' && next().step === 'swap') {
      page.tell('swap-note', `The pool may now take ${amount}, for about an hour. Press the button again to swap.`);
    }
    // An outcome that is not known yet shows on the network a little later.
    if (went === 'pending') {
      await wait(8_000);
      await read();
    }
  });

  heard();
}
