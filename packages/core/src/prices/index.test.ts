import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPrices, orderHoldings, priceUnits, ratesIn, sumWorth, worthUnits, WORTH_DECIMALS } from './index.ts';
import type { PriceReading, Rate } from './index.ts';
import type { TokenInfo } from '../network/index.ts';

const XLM: TokenInfo = { contract: 'CXLM', symbol: 'XLM', name: 'Lumens', decimals: 7, native: true, priceTicker: 'XLM' };
const USDC: TokenInfo = { contract: 'CUSDC', symbol: 'USDC', name: 'USDC', decimals: 7, native: false, priceTicker: 'USDC' };
const TEST: TokenInfo = { contract: 'CTEST', symbol: 'JTEST', name: 'Test', decimals: 7, native: false };
const TOKENS = [XLM, TEST, USDC];

const START = 1_800_000_000_000;
const seconds = (ms: number) => Math.floor(ms / 1000);

function setup(answers: { [ticker: string]: PriceReading | null | Error }) {
  let time = START;
  const asked: string[] = [];
  const prices = createPrices({
    tokens: TOKENS,
    quote: 'USDC',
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

test('rates are counted in the quote, and a token without a price name gets none', async () => {
  const { prices, asked } = setup({
    XLM: { price: 11_384_778_799_690n, timestamp: seconds(START) - 60 },
    USDC: { price: 99_977_651_168_305n, timestamp: seconds(START) - 120 },
  });
  await prices.refresh();
  const { rates, pricedAt } = prices.getState();
  assert.deepEqual(Object.keys(rates).sort(), ['CUSDC', 'CXLM']);
  assert.deepEqual(asked.sort(), ['USDC', 'XLM']);
  // One USDC is worth one USDC, whatever the feed says a dollar is.
  assert.equal(priceUnits(rates.CUSDC!), 10n ** BigInt(WORTH_DECIMALS));
  // 0.1138… dollars over 0.9997… dollars: a little more than the dollar price, cut off at seven decimals.
  assert.equal(priceUnits(rates.CXLM!), 1_138_732n);
  // The oldest price in use says how old the worth is.
  assert.equal(pricedAt, (seconds(START) - 120) * 1000);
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

test('without the price of the quote there are no rates at all', async () => {
  const { prices } = setup({ XLM: { price: 5n, timestamp: seconds(START) }, USDC: null });
  await prices.refresh();
  assert.deepEqual(prices.getState().rates, {});
  assert.equal(prices.getState().pricedAt, null);
});

test('a feed that fails breaks nothing, and one missing price leaves the others', async () => {
  const broken = setup({ XLM: new Error('down'), USDC: new Error('down') });
  await broken.prices.refresh();
  assert.deepEqual(broken.prices.getState(), { rates: {}, pricedAt: null, reading: false });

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
  const prices = createPrices({ tokens: [TEST], quote: 'USDC', port: { async last(ticker) { asked.push(ticker); return null; } } });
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

test('rates can be counted in another priced token, exactly', () => {
  // In the first unit: A is worth 0.1, B (the new unit) 1.25, C 2.5.
  const rates = { A: { num: 1n, den: 10n }, B: { num: 5n, den: 4n }, C: { num: 5n, den: 2n } };
  const counted = ratesIn(rates, 'B');
  // One B is one B, A is 0.08 B, C is 2 B.
  assert.equal(priceUnits(counted.B as Rate), 10_000_000n);
  assert.equal(priceUnits(counted.A as Rate), 800_000n);
  assert.equal(priceUnits(counted.C as Rate), 20_000_000n);
  assert.equal(worthUnits(30_000_000n, 7, counted.C as Rate), 60_000_000n);
  // The rates that were handed in are not changed.
  assert.deepEqual(rates.A, { num: 1n, den: 10n });
});

test('without a price for the new unit there are no rates, and nothing breaks', () => {
  const rates = { A: { num: 1n, den: 10n } };
  assert.deepEqual(ratesIn(rates, 'B'), {});
  assert.deepEqual(ratesIn({}, 'A'), {});
  assert.deepEqual(ratesIn({ A: { num: 0n, den: 10n }, B: { num: 1n, den: 1n } }, 'A'), {});
  // A rate that cannot be used is left out, the others are counted.
  assert.deepEqual(Object.keys(ratesIn({ A: { num: 1n, den: 0n }, B: { num: 1n, den: 1n } }, 'B')), ['B']);
  assert.equal(sumWorth([], ratesIn(rates, 'B')).total, null);
});
