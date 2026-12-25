const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const handle = require('../api/healthcare-partners.js');
const root = path.join(__dirname, '..');
const proposal = {
  name: 'Test Buyer', designation: 'Director', organisation: 'Test Healthcare',
  email: 'buyer@example.com', phone: '+91 98765 43210', buyerType: 'Healthcare group / hospital',
  location: 'Kolkata, India', ownership: '98', price: '25', unit: 'lakh',
  timeline: '30–60 days', notes: 'Considering majority acquisition <test>', consent: true, fax: ''
};
function request(body = proposal, method = 'POST', headers = { 'content-type': 'application/json' }) {
  const res = { statusCode: 200, headers: {}, setHeader(key, val) { this.headers[key] = val; }, end(raw) { this.body = JSON.parse(raw); } };
  return handle({ body, method, headers }, res).then(() => res);
}

test('validated proposals email the acquisition desk privately; failures never report success', async t => {
  const saved = {};
  for (const key of ['RESEND_API_KEY', 'RELIV_HEALTHCARE_PARTNERS_EMAIL', 'RELIV_BID_PRIMARY_EMAIL', 'RELIV_BID_CC_EMAIL']) saved[key] = process.env[key];
  t.after(() => { for (const [key, value] of Object.entries(saved)) value === undefined ? delete process.env[key] : process.env[key] = value; });
  process.env.RESEND_API_KEY = 'mock-key';
  process.env.RELIV_HEALTHCARE_PARTNERS_EMAIL = 'founder@example.com, acquisitions@example.com';
  const calls = [];
  let success = true;
  let fallbackSuccess = true;
  let activation = false;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, body: JSON.parse(options.body) });
    return url.includes('resend.com') ? { ok: success } : { ok: true, json: async () => ({ success: fallbackSuccess ? 'true' : 'false', message: activation ? 'Please activate your form' : 'Submitted' }) };
  });

  const accepted = await request();
  assert.equal(accepted.statusCode, 200);
  assert.match(accepted.body.referenceId, /^RHP-[A-F0-9]{12}$/);
  assert.equal(accepted.headers['Cache-Control'], 'no-store');
  assert.deepEqual(calls[0].body.to, ['founder@example.com', 'acquisitions@example.com']);
  assert.equal(calls[0].body.reply_to, proposal.email);
  assert.match(calls[0].body.text, /Ownership proposed: 98%/);
  assert.match(calls[0].body.text, /Purchase price \(numeric INR\): 2500000/);
  assert.match(calls[0].body.html, /&lt;test&gt;/);
  assert.ok(!JSON.stringify(accepted.body).includes(proposal.email));

  for (const [price, unit, ownership, numeric] of [['0.75', 'crore', '90', 7500000], ['10000000', 'rupee', '100', 10000000], ['12.5', 'lakh', '99.5', 1250000]]) {
    const response = await request({ ...proposal, price, unit, ownership });
    assert.equal(response.statusCode, 200);
    assert.ok(calls.at(-1).body.text.includes('Purchase price (numeric INR): ' + numeric));
  }

  const priorCalls = calls.length;
  for (const invalid of [
    { name: '' }, { designation: '' }, { organisation: '' }, { buyerType: '' },
    { email: 'not-an-email' }, { phone: 'abc' }, { ownership: '89.9' }, { ownership: '100.1' },
    { ownership: '97.12' }, { ownership: [98] }, { price: '0' }, { price: '-25' },
    { price: '2.5', unit: 'rupee' }, { price: [25] }, { unit: 'invalid' }, { consent: false }, { fax: 'spam' }, { notes: 'x'.repeat(2001) }
  ]) assert.equal((await request({ ...proposal, ...invalid })).statusCode, 400, JSON.stringify(invalid));
  assert.equal((await request(proposal, 'GET')).statusCode, 405);
  assert.equal((await request(proposal, 'POST', { 'content-type': 'text/plain' })).statusCode, 400);
  assert.equal(calls.length, priorCalls, 'Invalid proposals must not send any email.');

  success = false;
  const fallback = await request();
  assert.equal(fallback.statusCode, 200);
  assert.equal(calls.at(-1).body['Purchase price (numeric INR)'], '2500000');
  activation = true;
  assert.equal((await request()).statusCode, 502, 'Provider activation does not count as delivered.');
  activation = false;
  fallbackSuccess = false;
  const failure = await request();
  assert.equal(failure.statusCode, 502);
  assert.equal(failure.body.ok, false);
  assert.equal(failure.body.referenceId, undefined);
});

test('standalone route bypasses inbox mode and is excluded from service-worker caching', async () => {
  const config = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  assert.ok(config.rewrites.some(x => x.source === '/healthcare-partners' && x.destination === '/healthcare-partners.html'));
  const { handleInboxModeRequest, isBypassedPath } = await import('../inbox-mode/proxy.js');
  for (const route of ['/healthcare-partners', '/healthcare-partners.html', '/api/healthcare-partners']) {
    assert.ok(isBypassedPath(route));
    const response = handleInboxModeRequest(new Request('https://relivkiosk.vercel.app' + route), { INBOX_MODE: 'true' });
    assert.equal(response.headers.get('x-middleware-next'), '1');
  }
  for (const route of ['/healthcare-partners', '/healthcare-partners.html']) {
    const headers = config.headers.find(x => x.source === route).headers;
    assert.ok(headers.some(x => x.key === 'Cache-Control' && x.value === 'no-store'));
    assert.ok(headers.some(x => x.key === 'X-Robots-Tag' && x.value === 'noindex, nofollow'));
  }
  const handlers = {};
  vm.runInNewContext(fs.readFileSync(path.join(root,'sw.js'),'utf8'), {
    self: { addEventListener(name, handler) { handlers[name] = handler; }, location: { origin: 'https://relivkiosk.vercel.app' } },
    URL, Response, Request
  });
  for (const route of ['/healthcare-partners', '/healthcare-partners.html']) {
    handlers.fetch({ request: new Request('https://relivkiosk.vercel.app' + route), respondWith() { assert.fail('Private form page must bypass offline cache.'); } });
  }
});

test('client retains failed proposals and acknowledges successful dispatch with a reference', async () => {
  const html = fs.readFileSync(path.join(root,'healthcare-partners.html'),'utf8');
  for (const key of ['name','designation','organisation','email','ownership','price','unit','notes','consent']) assert.ok(html.includes('name="' + key + '"'));
  assert.match(html, /min="90" max="100"/);
  assert.match(html, /name="robots" content="noindex, nofollow"/);
  const ids = {};
  function element(id) {
    if (!ids[id]) ids[id] = {
      value: '', hidden: false, disabled: true, innerHTML: 'Submit acquisition proposal', textContent: '', checked: false, validity: { valid: true },
      handlers: {}, addEventListener(name, listener) { this.handlers[name] = listener; }, setAttribute() {}, removeAttribute() {},
      reportValidity() { return true; }, reset() { this.resetCalled = true; }, focus() { this.focused = true; }
    };
    return ids[id];
  }
  element('hp-price').value = '25';
  element('hp-unit').value = 'lakh';
  element('hp-ownership').value = '98';
  element('hp-consent').checked = true;
  element('hp-success').hidden = true;
  let accepted = false;
  const payloads = [];
  vm.runInNewContext(fs.readFileSync(path.join(root,'healthcare-partners.js'),'utf8'), {
    document: { getElementById: element }, Intl, AbortSignal,
    FormData: class { [Symbol.iterator]() { return Object.entries(proposal)[Symbol.iterator](); } },
    fetch: async (url, options) => {
      payloads.push([url, JSON.parse(options.body)]);
      return { ok: accepted, json: async () => accepted ? { ok: true, referenceId: 'RHP-TEST' } : { ok: false, error: 'Delivery unavailable' } };
    }
  });
  assert.equal(element('hp-submit').disabled, false);
  assert.match(element('hp-preview').textContent, /25,00,000 for 98% ownership/);
  const submit = element('hp-form').handlers.submit;
  await submit({ preventDefault() {} });
  assert.equal(element('hp-status').hidden, false);
  assert.equal(element('hp-status').textContent, 'Delivery unavailable');
  assert.equal(element('hp-form').resetCalled, undefined);
  assert.equal(element('hp-submit').disabled, false);
  accepted = true;
  await submit({ preventDefault() {} });
  assert.equal(element('hp-form').hidden, true);
  assert.equal(element('hp-success').hidden, false);
  assert.equal(element('hp-reference').textContent, 'RHP-TEST');
  assert.equal(payloads[1][0], '/api/healthcare-partners');
  assert.equal(payloads[1][1].consent, true);
});
