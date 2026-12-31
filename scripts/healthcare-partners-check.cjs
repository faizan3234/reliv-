const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const handle = require('../api/healthcare-partners.js');
const nodemailer = require('nodemailer');
const blob = require('@vercel/blob');
const root = path.join(__dirname, '..');
const proposal = {
  name: 'Test Buyer', designation: 'Director', organisation: 'Test Healthcare',
  email: 'buyer@example.com', phone: '+91 98765 43210', buyerType: 'Healthcare group / hospital',
  location: 'Kolkata, India', ownership: '98', price: '35', unit: 'lakh',
  timeline: 'By the end of this week', urgency: 'Immediately (within 24 hours)', paymentTimeline: 'Immediately (same day as acceptance)',
  fundingReadiness: 'Ready to proceed, subject to due diligence', founderRole: 'Retain founder(s) as strategic decision-makers',
  governance: 'Shared strategic decisions within an agreed scope', transitionSupport: '1 month', founderEngagement: 'Board / strategic role', founderCommitment: 'Periodic strategic decision-making',
  strategicDirection: 'Scale Reliv as a standalone business', nextStep: 'Schedule a founder discussion', contactMethod: 'Email', notes: 'Considering majority acquisition <test>', consent: true, fax: ''
};
function request(body = proposal, method = 'POST', headers = { 'content-type': 'application/json' }) {
  const res = { statusCode: 200, headers: {}, setHeader(key, val) { this.headers[key] = val; }, end(raw) { this.body = JSON.parse(raw); } };
  return handle({ body, method, headers }, res).then(() => res);
}

test('validated proposals email the acquisition desk privately; failures never report success', async t => {
  const saved = {};
  for (const key of ['RESEND_API_KEY', 'RESEND_FROM_EMAIL', 'RELIV_SMTP_USER', 'RELIV_SMTP_APP_PASSWORD', 'RELIV_PROPOSAL_STORAGE_ENABLED', 'RELIV_HEALTHCARE_PARTNERS_EMAIL']) saved[key] = process.env[key];
  t.after(() => { for (const [key, value] of Object.entries(saved)) value === undefined ? delete process.env[key] : process.env[key] = value; });
  process.env.RESEND_API_KEY = 'mock-key';
  process.env.RESEND_FROM_EMAIL = 'Acquisition Desk <desk@example.com>';
  delete process.env.RELIV_SMTP_USER;
  delete process.env.RELIV_SMTP_APP_PASSWORD;
  delete process.env.RELIV_PROPOSAL_STORAGE_ENABLED;
  process.env.RELIV_HEALTHCARE_PARTNERS_EMAIL = 'founder@example.com, acquisitions@example.com';
  const calls = [];
  let success = true;
  let transportFailure = false;
  let malformed = false;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, headers: options.headers, body: JSON.parse(options.body) });
    assert.equal(url, 'https://api.resend.com/emails', 'Never send through blocked FormSubmit');
    if (transportFailure) throw new Error('Network error');
    return { ok: success, status: success ? 200 : 403, json: async () => success && !malformed ? { id: 'message-test' } : {} };
  });
  const smtpCalls = [];
  let smtpFailure = false;
  let smtpPartial = false;
  t.mock.method(nodemailer, 'createTransport', options => {
    assert.equal(options.host, 'smtp.gmail.com');
    assert.equal(options.port, 465);
    assert.equal(options.secure, true);
    return { close() {}, async sendMail(message) {
      smtpCalls.push(message);
      if (smtpFailure) throw Object.assign(new Error('SMTP failed'), { code: 'EAUTH' });
      return { accepted: smtpPartial ? [message.to[0]] : message.to, rejected: smtpPartial ? [message.to[1]] : [] };
    } };
  });
  const records = [];
  let storageFailure = false;
  let statusUpdateFailure = false;
  t.mock.method(blob, 'put', async (key, content, opts) => {
    assert.equal(opts.access, 'private');
    assert.match(key, /^healthcare-proposals\/\d{4}-\d{2}-\d{2}\/RHP-[A-F0-9]{12}\.json$/);
    if (storageFailure || (statusUpdateFailure && opts.allowOverwrite)) throw new Error('Storage unavailable');
    records.push({ key, record: JSON.parse(content), opts });
    return { pathname: key };
  });

  const accepted = await request();
  assert.equal(accepted.statusCode, 200);
  assert.equal(accepted.body.emailStatus, 'accepted');
  assert.equal(accepted.body.stored, false);
  assert.equal(calls[0].headers['Idempotency-Key'], accepted.body.referenceId);
  assert.match(accepted.body.referenceId, /^RHP-[A-F0-9]{12}$/);
  assert.equal(accepted.headers['Cache-Control'], 'no-store');
  assert.deepEqual(calls[0].body.to, ['founder@example.com', 'acquisitions@example.com']);
  assert.equal(calls[0].body.reply_to, proposal.email);
  assert.match(calls[0].body.text, /Ownership proposed: 98%/);
  assert.match(calls[0].body.text, /Purchase price \(numeric INR\): 3500000/);
  assert.match(calls[0].body.html, /&lt;test&gt;/);
  assert.match(calls[0].body.html, /Founder involvement and transition/);
  for (const key of ['urgency','timeline','paymentTimeline','fundingReadiness','founderRole','governance','transitionSupport','founderEngagement','founderCommitment','strategicDirection','nextStep','contactMethod']) assert.ok(calls[0].body.text.includes(proposal[key]), 'Missing field ' + key);
  assert.ok(!JSON.stringify(accepted.body).includes('founder@example.com'));
  const independent = await request({ ...proposal, founderRole: 'Fully independent management; no ongoing founder role', governance: '', founderEngagement: '', founderCommitment: '' });
  assert.equal(independent.statusCode, 200);
  assert.match(calls.at(-1).body.text, /Acquirer retains final decision-making authority/);
  assert.match(calls.at(-1).body.text, /Not applicable — independent management/);
  assert.match(calls.at(-1).body.text, /Expected founder time commitment: No ongoing commitment/);
  assert.ok(!JSON.stringify(accepted.body).includes(proposal.email));

  for (const [price, unit, ownership, numeric] of [['0.75', 'crore', '90', 7500000], ['1', 'crore', '100', 10000000], ['42.5', 'lakh', '99.5', 4250000], ['35', 'lakh', '98', 3500000], ['0.35', 'crore', '98', 3500000], ['.35', 'crore', '98', 3500000], ['35.00001', 'lakh', '98', 3500001], ['0.3500001', 'crore', '98', 3500001], ['1000', 'crore', '95', 10000000000]]) {
    const response = await request({ ...proposal, price, unit, ownership });
    assert.equal(response.statusCode, 200);
    assert.ok(calls.at(-1).body.text.includes('Purchase price (numeric INR): ' + numeric));
  }

  assert.match(calls[0].body.text, /Payment structure: 100% in a single payment at or before closing/);
  assert.match(calls[0].body.text, /Full payment after offer acceptance: Immediately \(same day as acceptance\)/);
  assert.match(calls[0].body.html, /100% payment after acceptance/);
  assert.match(calls[0].body.html, /100% in a single payment at or before closing/);
  for (const format of [calls[0].body.text, calls[0].body.html]) {
    assert.doesNotMatch(format, /Initial payment proportion|Target full settlement|Payment timing applies to/);
  }
  const legacy = await request({ ...proposal, paymentStructure: 'Single payment at closing' });
  assert.equal(legacy.statusCode, 200, 'A cached full-payment form can still submit.');
  // Every selectable timing option in the real HTML must be accepted by the endpoint.
  const markup = fs.readFileSync(path.join(root, 'healthcare-partners.html'), 'utf8');
  const optionsFor = name => {
    const block = markup.match(new RegExp('<select\\b[^>]*name="' + name + '"[^>]*>([\\s\\S]*?)</select>'))?.[1] || '';
    return [...block.matchAll(/<option>([^<]+)<\/option>/g)].map(match => match[1]);
  };
  for (const key of ['timeline', 'urgency', 'paymentTimeline']) {
    const options = optionsFor(key);
    assert.ok(options.length > 5, 'Missing selectable timing options for ' + key);
    for (const value of options) assert.equal((await request({ ...proposal, [key]: value })).statusCode, 200, key + ': ' + value);
  }
  assert.deepEqual(optionsFor('paymentTimeline'), [
    'Immediately (same day as acceptance)', 'Within 24 hours', 'Within 48 hours',
    'Within 3 business days', 'By the end of the week of acceptance',
    'Within 7 days', 'Within 14 days', 'Within 30 days'
  ]);
  const beforeInvalidPayment = calls.length;
  for (const bad of [
    { paymentStructure: 'Staged payments / milestones', initialPaymentPercent: '10', settlementTimeline: 'Within 30 days' },
    { paymentStructure: 'Combination of upfront and deferred consideration' },
    { paymentStructure: 'Open to discussion' },
    { paymentStructure: 'Advance payment' },
    { paymentStructure: 'Single payment at closing', initialPaymentPercent: '90' },
    { initialPaymentPercent: '10' }, { settlementTimeline: 'Within 7 days' },
    { paymentTimeline: 'More than 30 days' }, { paymentTimeline: 'To be agreed after due diligence' },
  ]) {
    const rejected = await request({ ...proposal, ...bad });
    assert.equal(rejected.statusCode, 400, JSON.stringify(bad));
    assert.equal(rejected.body.field, 'paymentTimeline');
  }
  assert.equal(calls.length, beforeInvalidPayment, 'Rejected payment terms must never trigger mail.');

  const priorCalls = calls.length;
  for (const invalid of [
    { name: '' }, { designation: '' }, { organisation: '' }, { buyerType: '' },
    { email: 'not-an-email' }, { phone: 'abc' }, { ownership: '89.9' }, { ownership: '100.1' },
    { ownership: '97.12' }, { ownership: [98] }, { price: '0' }, { price: '-25' },
    { price: '2500000', unit: 'rupee' }, { price: '34.99999', unit: 'lakh' }, { price: '0.3499999', unit: 'crore' }, { price: '35.000001', unit: 'lakh' }, { paymentTimeline: '' }, { paymentStructure: '' }, { paymentTimeline: 'Invalid' }, { settlementTimeline: 'Within 30 days' }, { paymentStructure: 'Staged payments / milestones' }, { founderCommitment: 'No ongoing commitment' }, { price: [25] }, { unit: 'invalid' }, { consent: false }, { fax: 'spam' }, { notes: 'x'.repeat(2001) }, { urgency: '' }, { timeline: '' }, { founderRole: '' }, { founderRole: 'Fully independent management; no ongoing founder role' }, { governance: 'random' }, { contactMethod: 'Phone / WhatsApp', phone: '' }
  ]) assert.equal((await request({ ...proposal, ...invalid })).statusCode, 400, JSON.stringify(invalid));
  assert.equal((await request(proposal, 'GET')).statusCode, 405);
  assert.equal((await request(proposal, 'POST', { 'content-type': 'text/plain' })).statusCode, 400);
  assert.equal(calls.length, priorCalls, 'Invalid proposals must not send any email.');
  const fieldError = await request({ ...proposal, name: '' });
  assert.equal(fieldError.body.field, 'name');
  assert.equal((await request({ ...proposal, email: 'wrong' })).body.field, 'email');

  success = false;
  const beforeFail = calls.length;
  assert.equal((await request()).statusCode, 503, 'Do not fake success when authenticated provider rejects and nothing was stored.');
  assert.equal(calls.length, beforeFail + 1, 'Never retry through the blocked relay.');
  success = true;
  malformed = true;
  assert.equal((await request()).statusCode, 503, 'Missing provider message ID is not acceptance.');
  malformed = false;
  transportFailure = true;
  const beforeTransport = calls.length;
  assert.equal((await request()).statusCode, 503, 'Unconfirmed transport must not cause duplicate sends.');
  assert.equal(calls.length, beforeTransport + 1);
  transportFailure = false;
  delete process.env.RESEND_API_KEY;
  delete process.env.RESEND_FROM_EMAIL;
  assert.equal((await request()).statusCode, 503, 'No credentials and no backup cannot report success.');
  process.env.RELIV_SMTP_USER = 'desk@example.com';
  process.env.RELIV_SMTP_APP_PASSWORD = 'mock-password';
  const smtp = await request();
  assert.equal(smtp.statusCode, 200);
  assert.equal(smtp.body.emailStatus, 'accepted');
  assert.deepEqual(smtpCalls.at(-1).to, ['founder@example.com', 'acquisitions@example.com']);
  assert.equal(smtpCalls.at(-1).replyTo, proposal.email);
  assert.match(smtpCalls.at(-1).text, /Payment structure: 100% in a single payment at or before closing/);
  assert.match(smtpCalls.at(-1).text, /Full payment after offer acceptance: Immediately/);
  assert.match(smtpCalls.at(-1).html, /100% payment after acceptance/);
  smtpPartial = true;
  assert.equal((await request()).statusCode, 503, 'Partial mail acceptance alone is not both mailboxes.');
  process.env.RELIV_PROPOSAL_STORAGE_ENABLED = 'true';
  const pending = await request();
  assert.equal(pending.statusCode, 202);
  assert.equal(pending.body.stored, true);
  assert.equal(pending.body.emailStatus, 'pending');
  assert.equal(records.at(-2).record.referenceId, pending.body.referenceId);
  assert.equal(records.at(-2).record.emailStatus, 'pending');
  assert.equal(records.at(-1).record.emailStatus, 'partial');
  assert.equal(records.at(-2).opts.allowOverwrite, false);
  assert.equal(records.at(-1).opts.allowOverwrite, true);
  assert.equal(records.at(-1).record.fields['Buyer name'], proposal.name);
  smtpPartial = false;
  smtpFailure = true;
  const stored = await request();
  assert.equal(stored.statusCode, 202);
  assert.equal(stored.body.emailStatus, 'pending');
  assert.equal(records.at(-1).record.emailReason, 'EAUTH');
  smtpFailure = false;
  const both = await request();
  assert.equal(both.statusCode, 200);
  assert.equal(both.body.stored, true);
  assert.equal(records.at(-1).record.emailStatus, 'accepted');
  statusUpdateFailure = true;
  assert.equal((await request()).statusCode, 200, 'Initial private save still succeeded.');
  statusUpdateFailure = false;
  storageFailure = true;
  smtpFailure = true;
  const failure = await request();
  assert.equal(failure.statusCode, 503);
  assert.equal(failure.body.ok, false);
  assert.equal(failure.body.referenceId, undefined);
  storageFailure = false;
  delete process.env.RELIV_HEALTHCARE_PARTNERS_EMAIL;
  const beforeMissing = smtpCalls.length;
  assert.equal((await request()).statusCode, 202, 'Missing recipient configuration must not lose a safely stored proposal.');
  assert.equal(smtpCalls.length, beforeMissing);
  delete process.env.RELIV_PROPOSAL_STORAGE_ENABLED;
  assert.equal((await request()).statusCode, 503, 'Missing configuration and backup must fail closed.');
  assert.equal(smtpCalls.length, beforeMissing);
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
  for (const key of ['name','designation','organisation','email','ownership','price','unit','notes','consent','urgency','timeline','paymentTimeline','fundingReadiness','founderRole','governance','transitionSupport','founderEngagement','founderCommitment','strategicDirection','nextStep','contactMethod']) assert.ok(html.includes('name="' + key + '"'));
  assert.match(html, /min="90" max="100"/);
  assert.match(html, /When can you pay 100% of the purchase price in a single payment\?/);
  assert.doesNotMatch(html, /name="(?:paymentStructure|settlementTimeline|initialPaymentPercent)"|Staged payments|deferred consideration/);
  assert.doesNotMatch(html, /value="rupee"|Rupees \(₹\)/);
  assert.match(html, /Minimum ₹35 lakh/);
  assert.match(html, /class="hp-required"/);
  assert.match(html, /id="hp-validation-summary"/);
  assert.match(html, /id="hp-save-copy"/);
  for (const option of ['As soon as practicable (expedited closing)', 'By the end of this week', 'Immediately (same day as acceptance)', 'By the end of the week of acceptance', 'Within 30 days']) assert.ok(html.includes('<option>' + option + '</option>'));
  assert.match(html, /name="robots" content="noindex, nofollow"/);
  assert.doesNotMatch(html, /mailto:|@gmail\.com/i, 'Recipient addresses must not appear in form markup.');
  assert.doesNotMatch(fs.readFileSync(path.join(root,'healthcare-partners.js'),'utf8'), /@gmail\.com/i);
  const ids = {};
  function element(id) {
    if (!ids[id]) ids[id] = {
      id, name: '', value: '', hidden: false, disabled: false, innerHTML: 'Submit acquisition proposal', textContent: '', checked: false, validity: { valid: true }, children: [], attributes: {},
      get willValidate() { return !this.disabled && Boolean(this.name); },
      handlers: {}, setCustomValidity(message) { this.validationMessage = message; this.validity.valid = !message; }, addEventListener(name, listener) { this.handlers[name] = listener; },
      setAttribute(key, value) { this.attributes[key] = value; }, getAttribute(key) { return this.attributes[key] || null; }, removeAttribute(key) { delete this.attributes[key]; },
      append(...children) { this.children.push(...children); }, replaceChildren() { this.children = []; }, closest() { return this; }, insertAdjacentElement(_, node) { this.append(node); },
      remove() {}, scrollIntoView() {}, reset() { this.resetCalled = true; }, focus() { this.focused = true; }
    };
    return ids[id];
  }
  const controls = [['hp-name', 'name'], ['hp-price','price'], ['hp-unit','unit'], ['hp-ownership','ownership'], ['hp-phone','phone'], ['hp-founder-role','founderRole'], ['hp-governance','governance'], ['hp-engagement','founderEngagement'], ['hp-founder-commitment','founderCommitment'], ['hp-payment-timeline','paymentTimeline'], ['hp-consent','consent']].map(([id,name]) => { const el = element(id); el.name = name; el.labels = [{ textContent: name }]; return el; });
  element('hp-form').elements = controls;
  element('hp-name').required = true;
  element('hp-name').value = proposal.name;
  element('hp-phone').value = proposal.phone;
  element('hp-consent').type = 'checkbox';
  element('hp-price').value = '35';
  element('hp-unit').value = 'lakh';
  element('hp-ownership').value = '98';
  element('hp-consent').checked = true;
  element('hp-founder-role').value = proposal.founderRole;
  element('hp-payment-timeline').value = proposal.paymentTimeline;
  element('hp-payment-timeline').required = true;
  element('hp-success').hidden = true;
  let accepted = false;
  const payloads = [];
  vm.runInNewContext(fs.readFileSync(path.join(root,'healthcare-partners.js'),'utf8'), {
    document: { getElementById: id => id.endsWith('-error') ? ids[id] || null : element(id), createElement: tag => ({ tag, children: [], append(...nodes) { this.children.push(...nodes); }, addEventListener() {}, remove() {} }) }, Intl, AbortSignal,
    FormData: class { [Symbol.iterator]() { return Object.entries(proposal)[Symbol.iterator](); } },
    fetch: async (url, options) => {
      payloads.push([url, JSON.parse(options.body)]);
      return { ok: accepted, json: async () => accepted ? { ok: true, referenceId: 'RHP-TEST', stored: true, emailStatus: 'pending' } : { ok: false, error: 'Delivery unavailable' } };
    }
  });
  assert.equal(element('hp-submit').disabled, false);
  assert.match(element('hp-preview').textContent, /35,00,000 for 98% ownership/);
  element('hp-price').value = '34.99';
  element('hp-price').handlers.input();
  assert.match(element('hp-price').validationMessage, /minimum acquisition offer is ₹35 lakh/);
  assert.equal(element('hp-preview').hidden, true);
  element('hp-unit').value = 'crore';
  element('hp-price').value = '0.35';
  element('hp-unit').handlers.change();
  assert.equal(element('hp-price').min, '0.35');
  assert.match(element('hp-preview').textContent, /35,00,000 for 98% ownership/);
  element('hp-unit').value = 'lakh';
  element('hp-price').value = '35';
  element('hp-unit').handlers.change();
  element('hp-founder-role').value = 'Fully independent management; no ongoing founder role';
  element('hp-founder-role').handlers.change();
  assert.equal(element('hp-governance').value, 'Acquirer retains final decision-making authority');
  assert.equal(element('hp-engagement').value, 'Not applicable — independent management');
  assert.equal(element('hp-governance').disabled, true);
  assert.equal(element('hp-founder-commitment').value, 'No ongoing commitment');
  assert.equal(element('hp-founder-commitment').disabled, true);
  assert.equal(element('hp-founder-note').hidden, false);
  element('hp-founder-role').value = proposal.founderRole;
  element('hp-founder-role').handlers.change();
  assert.equal(element('hp-governance').disabled, false);
  assert.equal(element('hp-engagement').value, '');
  element('hp-contact').value = 'Phone / WhatsApp';
  element('hp-contact').handlers.change();
  assert.equal(element('hp-phone').required, true);
  assert.equal(element('hp-phone-required').hidden, false);
  const submit = element('hp-form').handlers.submit;
  element('hp-name').value = '';
  element('hp-phone').value = '';
  await submit({ preventDefault() {} });
  assert.equal(payloads.length, 0);
  assert.equal(element('hp-name').attributes['aria-invalid'], 'true');
  assert.equal(element('hp-phone').attributes['aria-invalid'], 'true');
  assert.equal(element('hp-validation-summary').hidden, false);
  assert.equal(element('hp-validation-summary').children[0].textContent, 'Please complete or correct 2 fields:');
  assert.equal(element('hp-name').focused, true);
  element('hp-name').value = proposal.name;
  element('hp-phone').value = proposal.phone;
  element('hp-payment-timeline').value = '';
  await submit({ preventDefault() {} });
  assert.equal(payloads.length, 0);
  assert.equal(element('hp-payment-timeline').attributes['aria-invalid'], 'true');
  element('hp-payment-timeline').value = proposal.paymentTimeline;
  await submit({ preventDefault() {} });
  assert.equal(element('hp-status').hidden, false);
  assert.equal(element('hp-status').textContent, 'Delivery unavailable');
  assert.equal(element('hp-save-copy').hidden, false);
  assert.equal(element('hp-validation-summary').hidden, true);
  assert.equal(element('hp-form').resetCalled, undefined);
  assert.equal(element('hp-submit').disabled, false);
  accepted = true;
  await submit({ preventDefault() {} });
  assert.equal(element('hp-form').hidden, true);
  assert.equal(element('hp-success').hidden, false);
  assert.equal(element('hp-reference').textContent, 'RHP-TEST');
  assert.match(element('hp-success-message').textContent, /securely saved.*Email notification is pending/);
  assert.equal(payloads[1][0], '/api/healthcare-partners');
  assert.equal(payloads[1][1].consent, true);
  assert.equal(payloads[1][1].paymentTimeline, proposal.paymentTimeline);
  for (const field of ['paymentStructure','initialPaymentPercent','settlementTimeline']) {
    assert.ok(!Object.hasOwn(payloads[1][1], field));
  }
});
