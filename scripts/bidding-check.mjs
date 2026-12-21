#!/usr/bin/env node
// Automated verification for /bidding page privacy, founder-controlled slots, and /api/bid dispatch.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const root = process.cwd();
const require = createRequire(import.meta.url);
const bidHandler = require(resolve(root, 'api/bid.js'));

// 1. Frontend privacy check: neither recipient email may appear in bidding.html or bidding.js
for (const file of ['bidding.html', 'bidding.js', 'bidding.css']) {
  const text = readFileSync(resolve(root, file), 'utf8').toLowerCase();
  assert.ok(!text.includes('relivcustomercare.in@gmail.com'), `Primary email leaked in ${file}`);
  assert.ok(!text.includes('khanfaizan3234@gmail.com'), `Secondary email leaked in ${file}`);
}

// 2. Founder-controlled ledger check: zero fabricated bidder names shipped by default
const config = JSON.parse(readFileSync(resolve(root, 'content/acquisition-bids.json'), 'utf8'));
assert.equal(config.tiers.length, 6);
for (const tier of config.tiers) {
  assert.deepEqual(tier.bidders, [], `Expected empty founder-controlled ledger on ${tier.id}`);
}
assert.equal(config.tiers.find(t => t.id === 'tier-60l').acceptingBids, false);
assert.equal(config.tiers.find(t => t.id === 'tier-75l').acceptingBids, false);
assert.equal(config.tiers.find(t => t.id === 'tier-80l').acceptingBids, false);
assert.equal(config.tiers.find(t => t.id === 'tier-90l').acceptingBids, true);
assert.equal(config.tiers.find(t => t.id === 'tier-95l').acceptingBids, true);
assert.equal(config.tiers.find(t => t.id === 'tier-1cr').acceptingBids, true);
assert.equal(config.tiers.find(t => t.id === 'tier-1cr').isDirectBuyout, true);

// Helper to invoke api/bid.js with mocked fetch (zero live emails sent during tests)
async function invokeBid(body) {
  const headers = {};
  let out = '';
  const res = {
    statusCode: 200,
    setHeader(k, v) { headers[k.toLowerCase()] = v; },
    end(chunk = '') { out += chunk; },
  };
  await bidHandler({ method: 'POST', body }, res);
  return { status: res.statusCode, headers, json: out ? JSON.parse(out) : null };
}

// 3. Closed slots MUST be rejected server-side with 403
for (const closedTier of ['tier-60l', 'tier-75l', 'tier-80l']) {
  const r = await invokeBid({ tierId: closedTier, name: 'Test Buyer', email: 'buyer@example.com' });
  assert.equal(r.status, 403, `Expected 403 for closed tier ${closedTier}`);
  assert.equal(r.json.ok, false);
}

// 4. Open slot & ₹1 Cr Direct Buyout MUST dispatch privately to BOTH hidden emails without leaking them in response
const origFetch = globalThis.fetch;
const calls = [];
globalThis.fetch = async (url, opts) => {
  calls.push({ url: String(url), body: JSON.parse(opts.body) });
  return { ok: true, status: 200, json: async () => ({ success: 'true' }) };
};
try {
  const r90 = await invokeBid({
    tierId: 'tier-90l',
    name: 'Test Buyer',
    designation: 'Director',
    email: 'buyer@example.com',
    phone: '+91 99999 00000',
  });
  assert.equal(r90.status, 200);
  assert.equal(r90.json.ok, true);
  assert.ok(!JSON.stringify(r90.json).includes('relivcustomercare.in@gmail.com'), 'Response leaked primary email');
  assert.ok(!JSON.stringify(r90.json).includes('khanfaizan3234@gmail.com'), 'Response leaked secondary email');
  assert.equal(calls.length, 2, 'Expected server-side dispatch to both hidden recipients');
  assert.ok(calls.some(c => c.url.includes('relivcustomercare.in%40gmail.com')));
  assert.ok(calls.some(c => c.url.includes('khanfaizan3234%40gmail.com')));

  calls.length = 0;
  const r1cr = await invokeBid({
    tierId: 'tier-1cr',
    name: 'Direct Acquirer',
    designation: 'Managing Partner',
    email: 'partner@example.com',
  });
  assert.equal(r1cr.status, 200);
  assert.equal(r1cr.json.isDirectBuyout, true);
  assert.equal(calls.length, 2);
  assert.match(calls[0].body._subject, /DIRECT ₹1 CR BUYOUT/);
} finally {
  globalThis.fetch = origFetch;
}

// 5. Founder Admin API security check: remote requests without valid passcode must be blocked
const adminHandler = require(resolve(root, 'api/bid-admin.js'));
const prevKey = process.env.FOUNDER_ADMIN_KEY;
process.env.FOUNDER_ADMIN_KEY = 'secret-test-key';
try {
  let adminOut = '';
  const adminRes = { statusCode: 200, setHeader() {}, end(c = '') { adminOut += c; } };
  await adminHandler({ method: 'POST', headers: { host: 'relivkiosk.vercel.app', 'x-founder-key': 'wrong' }, body: { config } }, adminRes);
  assert.equal(adminRes.statusCode, 401, 'Expected 401 for wrong founder passcode');
} finally {
  if (prevKey === undefined) delete process.env.FOUNDER_ADMIN_KEY;
  else process.env.FOUNDER_ADMIN_KEY = prevKey;
}

console.log('Bidding checks passed: hidden dual-email privacy, closed-slot 403 enforcement, open ₹90L/₹95L/₹1Cr dispatch, founder auth guard, zero fabricated bidders.');
