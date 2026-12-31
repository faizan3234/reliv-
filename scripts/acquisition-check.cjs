const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const config = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
test('legacy bidding routes redirect to the direct acquisition form', () => {
  for (const route of ['/bidding', '/bidding.html', '/content/acquisition-bids.json']) assert.ok(config.redirects.some(x => x.source === route && x.destination === '/healthcare-partners'));
  assert.ok(!config.rewrites.some(x => x.source === '/bidding'));
  const page = fs.readFileSync(path.join(root, 'bidding.html'), 'utf8');
  assert.match(page, /healthcare-partners\.html/);
  assert.doesNotMatch(page, /pollLadder|bidSubmitBtn/);
});
test('legacy bidding and admin APIs are retired without accepting or mutating offers', async () => {
  for (const handler of [require('../api/bid.js'), require('../api/bid-admin.js')]) {
    const res = { setHeader() {}, end(s) { this.body = JSON.parse(s); } };
    await handler({ method: 'POST', body: { tierId: 'tier-60l' } }, res);
    assert.equal(res.statusCode, 410);
    assert.equal(res.body.proposalUrl, '/healthcare-partners');
    assert.equal(res.body.ok, false);
  }
});
