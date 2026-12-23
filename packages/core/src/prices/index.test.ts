import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPrices, isTiny, orderHoldings, priceUnits, ratesPer, sumWorth, worthUnits, WORTH_DECIMALS } from './index.ts';
import type { PriceReading, Rate } from './index.ts';
import type { TokenInfo } from '../network/index.ts';

const XLM: TokenInfo = { contract: 'CXLM', symbol: 'XLM', name: 'Lumens', decimals: 7, native: true, priceTicker: 'XLM' };
const USDC: TokenInfo = { contract: 'CUSDC', symbol: 'USDC', name: 'USDC', decimals: 7, native: false, priceTicker: 'USDC' };
const TEST: TokenInfo = { contract: 'CTEST', symbol: 'JTEST', name: 'Test', decimals: 7, native: false };
const TOKENS = [XLM, TEST, USDC];

const START = 1_800_000_000_000;
const seconds = (ms: number) => Math.floor(ms / 1000);

function setup(answers: { [ticker: string]: PriceReading | null | Error }, euro?: { answer: PriceReading | null | Error }) {
  let time = START;
  const asked: string[] = [];
  const prices = createPrices({
    tokens: TOKENS,
    decimals: 14,
    currencies: euro ? [{ code: 'EUR', decimals: 14, async last() { asked.push('EUR'); if (euro.answer instanceof Error) throw euro.answer; return euro.answer; } }] : undefined,
    now: () => time,
    port: {
      async last(ticker) {
        asked.push(ticker);
        const answer = answers[ticker] ?? null;
        if (answer instanceof Error) throw answer;
        return answer;
      },
    },
  });
  return { prices, asked, answers, pass: (ms: number) => { time += ms; }, at: () => time };
}

test('rates are in the feed\'s own money, and a token without a price name gets none', async () => {
  const { prices, asked } = setup({
    XLM: { price: 11_384_778_799_690n, timestamp: seconds(START) - 60 },
    USDC: { price: 99_977_651_168_305n, timestamp: seconds(START) - 120 },
  });
  await prices.refresh();
  const { rates, currencies, pricedAt } = prices.getState();
  assert.deepEqual(Object.keys(rates).sort(), ['CUSDC', 'CXLM']);
  assert.deepEqual(asked.sort(), ['USDC', 'XLM']);
  // The feed's number with its fourteen decimals, cut off at seven: 0.9997765 and 0.1138477 dollars.
  assert.equal(priceUnits(rates.CUSDC!), 9_997_765n);
  assert.equal(priceUnits(rates.CXLM!), 1_138_477n);
  assert.deepEqual(currencies, {});
  // The oldest price in use says how old the worth is.
  assert.equal(pricedAt, (seconds(START) - 120) * 1000);
});

test('another currency is read beside the tokens, and worth can be counted in it', async () => {
  const { prices, asked } = setup(
    { XLM: { price: 10_690_000_000_000n, timestamp: seconds(START) }, USDC: { price: 100_000_000_000_000n, timestamp: seconds(START) } },
    { answer: { price: 106_900_000_000_000n, timestamp: seconds(START) - 3 * 24 * 3600 } },
  );
  await prices.refresh();
  const { rates, currencies, pricedAt } = prices.getState();
  assert.deepEqual(asked.sort(), ['EUR', 'USDC', 'XLM']);
  // A euro costs 1.069 dollars. Its price may be days old: currency markets close over a weekend.
  assert.equal(priceUnits(currencies.EUR!), 10_690_000n);
  // How old the worth is, is said by the token prices alone.
  assert.equal(pricedAt, seconds(START) * 1000);
  const inEuro = ratesPer(rates, currencies.EUR);
  assert.equal(priceUnits(inEuro.CXLM!), 1_000_000n);   // 0.1069 dollars is 0.1 euro
  assert.equal(priceUnits(inEuro.CUSDC!), 9_354_536n);  // one dollar is 0.9354536… euro
});

test('a currency without a usable price has no entry, and a failed read keeps the last one for a while', async () => {
  const none = setup({ XLM: { price: 5n, timestamp: seconds(START) } }, { answer: null });
  await none.prices.refresh();
  assert.deepEqual(none.prices.getState().currencies, {});
  assert.deepEqual(Object.keys(none.prices.getState().rates), ['CXLM']);

  const tooOld = setup({ XLM: { price: 5n, timestamp: seconds(START) } }, { answer: { price: 7n, timestamp: seconds(START) - 5 * 24 * 3600 } });
  await tooOld.prices.refresh();
  assert.deepEqual(tooOld.prices.getState().currencies, {});

  const euro: { answer: PriceReading | null | Error } = { answer: { price: 7n, timestamp: seconds(START) } };
  const kept = setup({ XLM: { price: 5n, timestamp: seconds(START) } }, euro);
  await kept.prices.refresh();
  euro.answer = new Error('down');
  kept.answers.XLM = { price: 5n, timestamp: seconds(START) + 300 };
  kept.pass(5 * 60_000);
  await kept.prices.refresh();
  assert.deepEqual(Object.keys(kept.prices.getState().currencies), ['EUR']);
  assert.deepEqual(Object.keys(kept.prices.getState().rates), ['CXLM']);
});

test('worth is cut off and never rounded up', () => {
  const rate = { num: 1n, den: 3n };
  assert.equal(worthUnits(10_000_000n, 7, rate), 3_333_333n);
  assert.equal(worthUnits(1n, 7, rate), 0n);
  assert.equal(worthUnits(0n, 7, rate), 0n);
  assert.equal(worthUnits(-5n, 7, rate), 0n);
  // A token with other decimals than the worth.
  assert.equal(worthUnits(1_500_000n, 6, { num: 2n, den: 1n }), 30_000_000n);
  assert.equal(worthUnits(10n, 7, { num: 1n, den: 0n }), 0n);
});

test('the total adds what has a price and names what is held without one', () => {
  const rates = { CXLM: { num: 1n, den: 10n }, CUSDC: { num: 1n, den: 1n } };
  const worth = sumWorth([
    { token: XLM, units: 1_000_0000000n },
    { token: TEST, units: 5_0000000n },
    { token: USDC, units: 10_0000000n },
  ], rates);
  assert.equal(worth.lines[0]!.worth, 100_0000000n);
  assert.equal(worth.lines[1]!.worth, null);
  assert.equal(worth.lines[1]!.price, null);
  assert.equal(worth.lines[2]!.worth, 10_0000000n);
  assert.equal(worth.total, 110_0000000n);
  assert.deepEqual(worth.leftOut, ['JTEST']);

  // A token without a price that is not held is not worth a mention.
  assert.deepEqual(sumWorth([{ token: TEST, units: 0n }, { token: USDC, units: 1n }], rates).leftOut, []);
  // No prices at all: no total, not a total of zero.
  assert.equal(sumWorth([{ token: XLM, units: 5n }], {}).total, null);
  // A name that only looks like an entry is not one.
  assert.equal(sumWorth([{ token: { ...XLM, contract: 'constructor' }, units: 5n }], {}).total, null);
});

test('no token has a price: no rates, whatever the currency feed says', async () => {
  const { prices } = setup({ XLM: null, USDC: null }, { answer: { price: 7n, timestamp: seconds(START) } });
  await prices.refresh();
  assert.deepEqual(prices.getState().rates, {});
  assert.equal(prices.getState().pricedAt, null);
});

test('a feed that fails breaks nothing, and one missing price leaves the others', async () => {
  const broken = setup({ XLM: new Error('down'), USDC: new Error('down') });
  await broken.prices.refresh();
  assert.deepEqual(broken.prices.getState(), { rates: {}, currencies: {}, pricedAt: null, reading: false });

  const half = setup({ XLM: new Error('down'), USDC: { price: 7n, timestamp: seconds(START) } });
  await half.prices.refresh();
  assert.deepEqual(Object.keys(half.prices.getState().rates), ['CUSDC']);
});

test('a price that is too old, from the future, zero or not a number is not used', async () => {
  const hour = 60 * 60_000;
  for (const bad of [
    { price: 5n, timestamp: seconds(START - hour) - 1 },
    { price: 5n, timestamp: seconds(START + hour) },
    { price: 0n, timestamp: seconds(START) },
    { price: -5n, timestamp: seconds(START) },
    { price: 5 as unknown as bigint, timestamp: seconds(START) },
    { price: 5n, timestamp: Number.NaN },
  ]) {
    const { prices } = setup({ XLM: bad, USDC: { price: 7n, timestamp: seconds(START) } });
    await prices.refresh();
    assert.deepEqual(Object.keys(prices.getState().rates), ['CUSDC'], JSON.stringify(bad, (_, v) => (typeof v === 'bigint' ? `${v}n` : v)));
  }
});

test('reads are spaced out: not again within the window, sooner after a failure', async () => {
  const { prices, asked, answers, pass } = setup({
    XLM: { price: 1n, timestamp: seconds(START) },
    USDC: { price: 1n, timestamp: seconds(START) },
  });
  await prices.refresh();
  assert.equal(asked.length, 2);
  pass(4 * 60_000);
  await prices.refresh();
  assert.equal(asked.length, 2, 'still fresh');
  pass(60_000);
  answers.XLM = new Error('down');
  answers.USDC = new Error('down');
  await prices.refresh();
  assert.equal(asked.length, 4, 'read again after five minutes');
  // The failed read keeps the earlier prices, since they are not too old yet.
  assert.deepEqual(Object.keys(prices.getState().rates).sort(), ['CUSDC', 'CXLM']);
  pass(30_000);
  await prices.refresh();
  assert.equal(asked.length, 4, 'not hammered after a failure');
  pass(30_000);
  await prices.refresh();
  assert.equal(asked.length, 6, 'tried again a minute after the failure');
});

test('prices that have grown too old disappear, also when the feed stays down', async () => {
  const { prices, answers, pass } = setup({
    XLM: { price: 1n, timestamp: seconds(START) },
    USDC: { price: 1n, timestamp: seconds(START) },
  });
  await prices.refresh();
  answers.XLM = new Error('down');
  answers.USDC = new Error('down');
  let told = 0;
  prices.subscribe(() => { told += 1; });
  pass(61 * 60_000);
  await prices.refresh();
  assert.deepEqual(prices.getState().rates, {});
  assert.ok(told > 0);
});

test('calls made while a read runs share it, and nothing changes after dispose', async () => {
  const { prices, asked } = setup({ XLM: { price: 1n, timestamp: seconds(START) }, USDC: { price: 1n, timestamp: seconds(START) } });
  await Promise.all([prices.refresh(), prices.refresh(), prices.refresh()]);
  assert.equal(asked.length, 2);

  const late = setup({ XLM: { price: 1n, timestamp: seconds(START) }, USDC: { price: 1n, timestamp: seconds(START) } });
  const reading = late.prices.refresh();
  late.prices.dispose();
  await reading;
  assert.deepEqual(late.prices.getState().rates, {});
  await late.prices.refresh();
  assert.equal(late.asked.length, 2);
});

test('no token with a price name: the feed is never asked', async () => {
  const asked: string[] = [];
  const prices = createPrices({ tokens: [TEST], decimals: 14, port: { async last(ticker) { asked.push(ticker); return null; } } });
  await prices.refresh();
  assert.deepEqual(asked, []);
});

test('order of balances: held and priced by worth, then held without a price, then empty ones', () => {
  const BTC: TokenInfo = { contract: 'CBTC', symbol: 'BTC', name: 'Bitcoin', decimals: 8, native: false, priceTicker: 'BTC' };
  const OTHER: TokenInfo = { contract: 'COTHER', symbol: 'OTH', name: 'Other', decimals: 2, native: false };
  const EMPTY: TokenInfo = { contract: 'CEMPTY', symbol: 'EMP', name: 'Empty', decimals: 7, native: false, priceTicker: 'EMP' };
  const rates = {
    CXLM: { num: 1n, den: 10n },       // 0.1 each
    CUSDC: { num: 1n, den: 1n },
    CBTC: { num: 90_000n, den: 1n },
    CEMPTY: { num: 5n, den: 1n },
  };
  const items = [
    { token: XLM, units: 1_000n * 10n ** 7n },   // worth 100
    { token: TEST, units: 5n },                  // held, no price
    { token: USDC, units: 250n * 10n ** 7n },    // worth 250
    { token: EMPTY, units: 0n },                 // priced, but nothing held
    { token: OTHER, units: 1n },                 // held, no price
    { token: BTC, units: 10n ** 6n },            // 0.01 BTC, worth 900
  ];
  const before = items.map((item) => item.token.symbol);
  assert.deepEqual(orderHoldings(items, rates).map((item) => item.token.symbol), ['BTC', 'USDC', 'XLM', 'JTEST', 'OTH', 'EMP']);
  assert.deepEqual(items.map((item) => item.token.symbol), before);
  // The items come back as they were handed in, whatever else they carry.
  const marked = orderHoldings([{ token: TEST, units: 0n, mark: 'a' }, { token: XLM, units: 1n, mark: 'b' }], rates);
  assert.deepEqual(marked.map((item) => item.mark), ['b', 'a']);
});

test('order of balances: without prices, and between equal worths, the given order stays', () => {
  const items = [{ token: USDC, units: 0n }, { token: XLM, units: 3n }, { token: TEST, units: 0n }, { token: TEST, units: 9n }];
  assert.deepEqual(orderHoldings(items, {}).map((item) => [item.token.symbol, item.units]), [['XLM', 3n], ['JTEST', 9n], ['USDC', 0n], ['JTEST', 0n]]);
  assert.deepEqual(orderHoldings([], {}), []);
  const same = { CXLM: { num: 1n, den: 1n }, CUSDC: { num: 1n, den: 1n } };
  assert.deepEqual(orderHoldings([{ token: USDC, units: 7n }, { token: XLM, units: 7n }], same).map((item) => item.token.symbol), ['USDC', 'XLM']);
  assert.deepEqual(orderHoldings([{ token: XLM, units: 7n }, { token: USDC, units: 7n }], same).map((item) => item.token.symbol), ['XLM', 'USDC']);
  // A rate that is not a real price orders nothing: the token counts as held, with a worth of nothing.
  const broken = { CXLM: { num: 0n, den: 0n }, CUSDC: { num: 1n, den: 1n } };
  assert.deepEqual(orderHoldings([{ token: XLM, units: 7n }, { token: USDC, units: 1n }], broken).map((item) => item.token.symbol), ['USDC', 'XLM']);
});

test('tiny: nothing, or worth under a hundredth of the money counted in', () => {
  const rates = { CXLM: { num: 1n, den: 10n }, CUSDC: { num: 1n, den: 1n } };
  assert.equal(isTiny(XLM, 0n, rates), true);
  assert.equal(isTiny(USDC, 0n, {}), true);
  // 0.01 USDC is worth exactly a hundredth: not tiny. One part less is.
  assert.equal(isTiny(USDC, 100_000n, rates), false);
  assert.equal(isTiny(USDC, 99_999n, rates), true);
  // XLM at 0.1: a hundredth of the money is 0.1 XLM.
  assert.equal(isTiny(XLM, 1_000_000n, rates), false);
  assert.equal(isTiny(XLM, 999_999n, rates), true);
  assert.equal(isTiny(XLM, 1_000n * 10n ** 7n, rates), false);
});

test('tiny: without a price, under a hundredth of one token', () => {
  assert.equal(isTiny(TEST, 100_000n, {}), false);
  assert.equal(isTiny(TEST, 99_999n, {}), true);
  // A rate that is not a real price counts as no price.
  assert.equal(isTiny(XLM, 100_000n, { CXLM: { num: 0n, den: 0n } }), false);
  assert.equal(isTiny(XLM, 5n, { CXLM: { num: 0n, den: 0n } }), true);
  // A token of whole pieces only: one piece is never tiny.
  const whole: TokenInfo = { contract: 'CNFT', symbol: 'ONE', name: 'One', decimals: 0, native: false };
  assert.equal(isTiny(whole, 1n, {}), false);
  // A price named like a property every object has is no price.
  const odd: TokenInfo = { contract: 'toString', symbol: 'ODD', name: 'Odd', decimals: 7, native: false };
  assert.equal(isTiny(odd, 10n ** 7n, {}), false);
});

test('rates can be counted in another currency, exactly', () => {
  // In the first money: A is worth 0.1, C 2.5. One of the new currency costs 1.25.
  const rates = { A: { num: 1n, den: 10n }, C: { num: 5n, den: 2n } };
  const counted = ratesPer(rates, { num: 5n, den: 4n });
  // A is 0.08 of the new currency, C is 2.
  assert.equal(priceUnits(counted.A as Rate), 800_000n);
  assert.equal(priceUnits(counted.C as Rate), 20_000_000n);
  assert.equal(worthUnits(30_000_000n, 7, counted.C as Rate), 60_000_000n);
  // The rates that were handed in are not changed.
  assert.deepEqual(rates.A, { num: 1n, den: 10n });
});

test('without a price for the new currency there are no rates, and nothing breaks', () => {
  const rates = { A: { num: 1n, den: 10n } };
  assert.deepEqual(ratesPer(rates, undefined), {});
  assert.deepEqual(ratesPer(rates, null), {});
  assert.deepEqual(ratesPer(rates, { num: 0n, den: 10n }), {});
  assert.deepEqual(ratesPer(rates, { num: 1n, den: 0n }), {});
  // A rate that cannot be used is left out, the others are counted.
  assert.deepEqual(Object.keys(ratesPer({ A: { num: 1n, den: 0n }, B: { num: 1n, den: 1n } }, { num: 2n, den: 1n })), ['B']);
  assert.equal(sumWorth([], ratesPer(rates, undefined)).total, null);
});
