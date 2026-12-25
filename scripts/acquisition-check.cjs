const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const handleBid = require('../api/bid.js');

const config = JSON.parse(fs.readFileSync(path.join(__dirname, '../content/acquisition-bids.json'), 'utf8'));
const validOffer = { name: 'Test Buyer', email: 'buyer@example.com' };
function call(tierId, body = {}) {
  const req = { method: 'POST', body: { ...validOffer, tierId, ...body } };
  const res = {
    statusCode: 200, setHeader() {},
    end(raw) { this.payload = JSON.parse(raw); }
  };
  return handleBid(req, res).then(() => res);
}

test('full-company acquisition ledger and endpoint enforce configured tiers', async (t) => {
  assert.deepEqual(config.tiers.map(x => x.amountNumeric), [6000000, 7500000, 8000000, 9000000, 9500000, 10000000]);
  assert.deepEqual(config.tiers.map(x => x.bidders.length), [4, 2, 2, 0, 0, 0]);
  assert.deepEqual(config.tiers.map(x => x.acceptingBids), [true, true, true, true, true, true]);
  assert.deepEqual(config.tiers.slice(0, 5).map(x => x.status), Array(5).fill('open'));
  assert.deepEqual(config.tiers.flatMap(x => x.bidders.map(b => b.name)), ['Vivek Joshi', 'Ayush Verma', 'Gurujeet', 'Dibakar Roy', 'Karthik  Nagarnjan', 'Venkatesh', 'Prakhar Gupta', 'Dendlish']);
  assert.equal(config.tiers.filter(x => x.isDirectBuyout).length, 1);
  assert.equal(config.closingIso, '2026-12-31T23:59:59+05:30');
  let now = Date.parse('2026-12-21T12:00:00+05:30');
  t.mock.method(Date, 'now', () => now);
  let liveConfig = structuredClone(config);
  const realRead = fs.readFileSync;
  t.mock.method(fs, 'readFileSync', (filename, ...args) => {
    return String(filename).endsWith('content/acquisition-bids.json') ? JSON.stringify(liveConfig) : realRead(filename, ...args);
  });
  const messages = [];
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    messages.push(JSON.parse(options.body));
    return { ok: true, json: async () => ({ success: true }) };
  });

  const competitiveIds = config.tiers.filter(tier => !tier.isDirectBuyout).map(tier => tier.id);
  for (const id of competitiveIds) {
    liveConfig = structuredClone(config);
    liveConfig.tiers.find(tier => tier.id === id).acceptingBids = false;
    assert.equal((await call(id)).statusCode, 403);
  }
  assert.equal(messages.length, 0, 'Manually closed tiers must never dispatch emails');
  liveConfig = structuredClone(config);
  assert.equal((await call('invalid')).statusCode, 400);
  assert.equal((await call('tier-90l', { email: 'bad' })).statusCode, 400);
  for (const id of competitiveIds) {
    const res = await call(id);
    assert.equal(res.statusCode, 200);
    assert.equal(res.payload.isDirectBuyout, false);
    assert.match(res.payload.message, /full-company acquisition/);
  }
  const direct = await call('tier-1cr');
  assert.equal(direct.statusCode, 200);
  assert.equal(direct.payload.isDirectBuyout, true);
  assert.match(direct.payload.message, /No sale has been completed/);
  assert.ok(messages.some(message => JSON.stringify(message).includes('100% company acquisition')));
  assert.equal(liveConfig.directBuyoutSold, false, 'Submission is not a completed acquisition');

  liveConfig.tiers[3].bidders = [{ name: 'A' }, { name: 'B' }];
  assert.equal((await call('tier-90l')).statusCode, 200, 'Competitive offers remain open even beyond the old capacity');
  liveConfig.tiers[5].bidders = [{ name: 'Direct Buyer' }];
  assert.equal((await call('tier-1cr')).statusCode, 403, 'Direct route retains its separate capacity rule');
  liveConfig = structuredClone(config);
  liveConfig.directBuyoutSold = true;
  for (const id of config.tiers.map(t => t.id)) assert.equal((await call(id)).statusCode, 409);
  liveConfig = structuredClone(config);
  liveConfig.biddingClosed = true;
  assert.equal((await call('tier-1cr')).statusCode, 409);
  liveConfig = structuredClone(config);
  now = Date.parse(config.closingIso);
  for (const id of config.tiers.map(t => t.id)) assert.equal((await call(id)).statusCode, 409);
  liveConfig.closingIso = 'invalid';
  assert.equal((await call('tier-90l')).statusCode, 409);
});

test('acquisition page presents listed buyers, available tiers and closure states', async () => {
  const vm = require('node:vm');
  const frontend = fs.readFileSync(path.join(__dirname, '../bidding.js'), 'utf8');
  function node() {
    return {
      textContent: '', innerHTML: '', value: '', disabled: false, hidden: false,
      style: {}, dataset: {}, addEventListener() {}, removeAttribute() {},
      classList: { add() {}, remove() {}, toggle() {} },
      querySelectorAll() { return []; }
    };
  }
  async function render(cfg, now) {
    const nodes = new Map();
    const getNode = id => {
      if (!nodes.has(id)) nodes.set(id, node());
      return nodes.get(id);
    };
    const clock = class extends Date { static now() { return now; } };
    vm.runInNewContext(frontend, {
      document: { getElementById: getNode, querySelectorAll: () => [], addEventListener() {} },
      window: { location: { search: '' } }, URLSearchParams,
      Date: clock, setInterval: () => 1, clearInterval() {},
      fetch: async () => ({ ok: true, json: async () => cfg })
    });
    await new Promise(resolve => setImmediate(resolve));
    return getNode;
  }
  const open = await render(config, Date.parse('2026-12-21T12:00:00+05:30'));
  assert.equal(open('statTotalBids').textContent, '8');
  assert.equal(open('statHighestActive').textContent, '₹80 Lakh');
  const ladder = open('pollLadder').innerHTML;
  for (const tier of config.tiers) for (const bidder of tier.bidders) assert.ok(ladder.includes(bidder.name));
  assert.equal((ladder.match(/CLOSED · LOCKED/g) || []).length, 0);
  assert.equal((ladder.match(/OPEN FOR OFFERS/g) || []).length, 5);
  assert.equal((ladder.match(/data-pick-slot="tier-/g) || []).length, 6);
  assert.ok(!ladder.includes('slots available'));
  assert.ok(!ladder.includes('poll-bar-fill'));
  const pills = open('ticketSlotPills').innerHTML;
  for (const id of config.tiers.map(t => t.id)) assert.ok(pills.includes(id));
  assert.equal(open('bidTierId').value, 'tier-60l');
  assert.match(open('ticketSub').textContent, /100% of the company, not an investment/);
  assert.equal(open('bidSubmitBtn').disabled, false);

  const restricted = structuredClone(config);
  restricted.tiers[1].acceptingBids = false;
  const manual = await render(restricted, Date.parse('2026-12-21T12:00:00+05:30'));
  assert.ok(!manual('ticketSlotPills').innerHTML.includes('tier-75l'));
  assert.ok(manual('pollLadder').innerHTML.includes('Karthik  Nagarnjan'));
  assert.equal((manual('pollLadder').innerHTML.match(/data-pick-slot="tier-/g) || []).length, 5);

  const expired = await render(config, Date.parse(config.closingIso));
  assert.equal(expired('bidSubmitBtn').disabled, true);
  assert.equal(expired('ticketSlotPills').innerHTML, '');
  assert.equal(expired('auctionTickerStatus').textContent, 'ACQUISITION CLOSED');
  assert.equal((expired('pollLadder').innerHTML.match(/data-pick-slot="tier-/g) || []).length, 0);

  const sold = await render({ ...config, directBuyoutSold: true }, Date.parse('2026-12-21T12:00:00+05:30'));
  assert.equal(sold('auctionTickerStatus').textContent, 'ACQUIRED');
  assert.equal(sold('bidSubmitBtn').disabled, true);
  assert.ok(sold('pollLadder').innerHTML.includes('SOLD · DIRECT'));
});
