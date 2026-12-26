const crypto = require('node:crypto');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MAX_BODY_BYTES = 16000;
const UNITS = { lakh: 100000n, crore: 10000000n };
const MIN_OFFER = 100000n;
const BUYER_TYPES = new Set([
  'Healthcare group / hospital', 'Diagnostic / pharmacy network', 'Corporate / strategic buyer',
  'Investment firm / acquisition vehicle', 'Independent buyer', 'Authorised representative', 'Other'
]);
const TIMELINES = new Set(['As soon as practicable (expedited closing)', 'By the end of this week', 'Within 7 days', 'Within 14 days', 'Within 30 days', '31–60 days', '61–90 days', 'More than 90 days', 'Flexible / subject to due diligence']);
const URGENCY = new Set(['Immediately (within 24 hours)', 'Within 48 hours', 'By the end of this week', 'Within 7 days', 'Within 14 days', 'Within 30 days', 'Exploratory / no fixed date']);
const PAYMENTS = new Set(['Single payment at closing', 'Staged payments / milestones', 'Combination of upfront and deferred consideration', 'Open to discussion']);
const STAGED_PAYMENTS = new Set(['Staged payments / milestones', 'Combination of upfront and deferred consideration']);
const PAYMENT_TIMELINES = new Set(['Immediately (same day as acceptance)', 'Within 24 hours', 'Within 48 hours', 'Within 3 business days', 'By the end of the week of acceptance', 'Within 7 days', 'Within 14 days', 'Within 30 days', 'More than 30 days', 'To be agreed after due diligence']);
const SETTLEMENT_TIMELINES = new Set(['Within 7 days', 'Within 14 days', 'Within 30 days', '31–60 days', '61–90 days', 'More than 90 days', 'Subject to mutually agreed milestones']);
const READINESS = new Set(['', 'Ready to proceed, subject to due diligence', 'Internal approval in progress', 'Funding arrangements in progress', 'Initial evaluation', 'Prefer to discuss privately']);
const FOUNDER_ROLES = new Set(['Retain founder(s) as strategic decision-makers', 'Retain founder(s) in operating / technical leadership', 'Retain founder(s) as advisors, without decision authority', 'Time-limited handover, then independent management', 'Fully independent management; no ongoing founder role', 'Open to discussion']);
const INDEPENDENT_ROLES = new Set(['Time-limited handover, then independent management', 'Fully independent management; no ongoing founder role']);
const GOVERNANCE = new Set(['', 'Acquirer retains final decision-making authority', 'Shared strategic decisions within an agreed scope', 'Delegated product / technology responsibilities', 'To be agreed based on the founder role']);
const SUPPORT = new Set(['', 'No continued support required', 'Up to 2 weeks', '1 month', '3 months', '6 months or longer', 'Open to discussion']);
const ENGAGEMENT = new Set(['', 'Employment / leadership role', 'Advisory or consultancy arrangement', 'Board / strategic role', 'Not applicable — independent management', 'Open to discussion']);
const FOUNDER_COMMITMENTS = new Set(['', 'Full-time executive involvement', 'Part-time operating involvement', 'Periodic strategic decision-making', 'Advisory support when requested', 'No ongoing commitment', 'To be agreed']);
const STRATEGIC_DIRECTIONS = new Set(['', 'Integrate into existing healthcare operations', 'Scale Reliv as a standalone business', 'Expand kiosk sales, leasing and distribution', 'Develop the technology and product portfolio', 'Other / to be discussed']);
const NEXT_STEPS = new Set(['', 'Schedule a founder discussion', 'Review technical and business information', 'Request a product demonstration', 'Proceed to formal due diligence', 'Discuss a written offer / letter of intent']);
const CONTACT_METHODS = new Set(['', 'Email', 'Phone / WhatsApp', 'Video meeting']);

function json(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  return res.end(JSON.stringify(payload));
}
async function parseBody(req) {
  if (String(req.headers?.['content-type'] || '').split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new Error('Submit the form using its secure JSON request.');
  }
  if (req.body && typeof req.body === 'object') {
    if (Buffer.byteLength(JSON.stringify(req.body)) > MAX_BODY_BYTES) throw new Error('Proposal is too long.');
    return req.body;
  }
  let raw = typeof req.body === 'string' ? req.body : '';
  if (!raw) {
    const chunks = [];
    let bytes = 0;
    for await (const chunk of req) {
      const buffer = Buffer.from(chunk);
      bytes += buffer.length;
      if (bytes > MAX_BODY_BYTES) throw new Error('Proposal is too long.');
      chunks.push(buffer);
    }
    raw = Buffer.concat(chunks).toString('utf8');
  }
  if (Buffer.byteLength(raw) > MAX_BODY_BYTES) throw new Error('Proposal is too long.');
  return JSON.parse(raw);
}
function invalidField(key, message) {
  const error = new Error(message);
  error.field = key;
  throw error;
}
function field(body, key, label, max, required = false) {
  const raw = body[key];
  if (raw == null && !required) return '';
  if (typeof raw !== 'string') invalidField(key, label + ' is invalid.');
  const value = raw.trim();
  if (required && !value) invalidField(key, label + ' is required.');
  if (value.length > max) invalidField(key, label + ' is too long.');
  return value;
}
function parsePrice(price, unit) {
  if (typeof unit !== 'string' || !Object.hasOwn(UNITS, unit) || !['string', 'number'].includes(typeof price) || !/^(?:\d{1,12}(?:\.\d{1,7})?|\.\d{1,7})$/.test(String(price))) {
    invalidField('price', 'Enter a valid acquisition offer in lakhs or crores.');
  }
  const [whole, fraction = ''] = String(price).split('.');
  const scale = 10n ** BigInt(fraction.length);
  const scaled = (BigInt(whole || '0') * scale + BigInt(fraction || '0')) * UNITS[unit];
  if (scaled % scale !== 0n || scaled / scale > BigInt(Number.MAX_SAFE_INTEGER)) {
    invalidField('price', 'Enter an offer that converts to a valid whole-number amount.');
  }
  const amount = scaled / scale;
  if (amount < MIN_OFFER) invalidField('price', 'The minimum acquisition offer is ₹1 lakh.');
  return Number(amount);
}
function validate(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Invalid proposal.');
  const name = field(body, 'name', 'Full name', 120, true);
  const designation = field(body, 'designation', 'Designation', 120, true);
  const organisation = field(body, 'organisation', 'Organisation / buyer entity', 160, true);
  const email = field(body, 'email', 'Email address', 160, true);
  const phone = field(body, 'phone', 'Phone', 40);
  const location = field(body, 'location', 'City / country', 120);
  const buyerType = field(body, 'buyerType', 'Buyer type', 90, true);
  const timeline = field(body, 'timeline', 'Target closing timeline', 80, true);
  const urgency = field(body, 'urgency', 'Discussion urgency', 80, true);
  const paymentStructure = field(body, 'paymentStructure', 'Payment structure', 120, true);
  const paymentTimeline = field(body, 'paymentTimeline', 'Earliest proposed payment after offer acceptance', 100, true);
  const settlementTimeline = field(body, 'settlementTimeline', 'Full settlement timeline', 100);
  const initialPaymentPercent = field(body, 'initialPaymentPercent', 'Proposed initial payment percentage', 10);
  const fundingReadiness = field(body, 'fundingReadiness', 'Funding / approval status', 120);
  const founderRole = field(body, 'founderRole', 'Preferred founder role', 120, true);
  let governance = field(body, 'governance', 'Decision-making arrangement', 120);
  const transitionSupport = field(body, 'transitionSupport', 'Founder support / handover', 80);
  let founderEngagement = field(body, 'founderEngagement', 'Ongoing founder engagement', 120);
  let founderCommitment = field(body, 'founderCommitment', 'Expected founder time commitment', 100);
  const strategicDirection = field(body, 'strategicDirection', 'Strategic direction', 120);
  const nextStep = field(body, 'nextStep', 'Preferred next step', 120);
  const contactMethod = field(body, 'contactMethod', 'Contact method', 80);
  const notes = field(body, 'notes', 'Notes', 2000);
  if (!EMAIL_RE.test(email)) invalidField('email', 'Enter a valid email address.');
  if (phone && (!/^[+\d\s().-]+$/.test(phone) || phone.replace(/\D/g, '').length < 7 || phone.replace(/\D/g, '').length > 15)) invalidField('phone', 'Enter a valid phone number, including your country code if applicable.');
  if (!BUYER_TYPES.has(buyerType)) invalidField('buyerType', 'Select a valid buyer type.');
  for (const [value, allowed, label, key] of [
    [timeline, TIMELINES, 'target closing timeline', 'timeline'], [urgency, URGENCY, 'discussion urgency', 'urgency'],
    [paymentStructure, PAYMENTS, 'payment structure', 'paymentStructure'], [paymentTimeline, PAYMENT_TIMELINES, 'payment timing', 'paymentTimeline'], [fundingReadiness, READINESS, 'funding / approval status', 'fundingReadiness'],
    [founderRole, FOUNDER_ROLES, 'founder role', 'founderRole'], [governance, GOVERNANCE, 'decision-making arrangement', 'governance'],
    [transitionSupport, SUPPORT, 'handover period', 'transitionSupport'], [founderEngagement, ENGAGEMENT, 'ongoing founder engagement', 'founderEngagement'], [founderCommitment, FOUNDER_COMMITMENTS, 'founder time commitment', 'founderCommitment'],
    [strategicDirection, STRATEGIC_DIRECTIONS, 'strategic direction', 'strategicDirection'], [nextStep, NEXT_STEPS, 'next step', 'nextStep'],
    [contactMethod, CONTACT_METHODS, 'contact method', 'contactMethod']
  ]) if (!allowed.has(value)) invalidField(key, 'Select a valid ' + label + '.');
  if (STAGED_PAYMENTS.has(paymentStructure)) {
    if (!SETTLEMENT_TIMELINES.has(settlementTimeline)) invalidField('settlementTimeline', 'Select the intended full settlement timeline for the staged purchase price.');
    if (initialPaymentPercent && (!/^\d{1,2}(?:\.\d)?$/.test(initialPaymentPercent) || Number(initialPaymentPercent) < 0.1 || Number(initialPaymentPercent) > 99.9)) invalidField('initialPaymentPercent', 'The initial payment proportion must be between 0.1% and 99.9%.');
  } else if (settlementTimeline || initialPaymentPercent) {
    invalidField('paymentStructure', 'Initial payment details and full settlement timeline apply only to staged or deferred payment structures.');
  }
  if (contactMethod === 'Phone / WhatsApp' && !phone) invalidField('phone', 'Provide a phone number for your preferred contact method.');
  if (INDEPENDENT_ROLES.has(founderRole)) {
    if (governance && governance !== 'Acquirer retains final decision-making authority') invalidField('governance', 'Independent management requires the acquirer to retain final decision-making authority.');
    if (founderEngagement && founderEngagement !== 'Not applicable — independent management') invalidField('founderEngagement', 'Independent management cannot include an ongoing founder role.');
    governance = 'Acquirer retains final decision-making authority';
    if (founderCommitment && founderCommitment !== 'No ongoing commitment') invalidField('founderCommitment', 'Independent management cannot include an ongoing founder time commitment.');
    founderEngagement = 'Not applicable — independent management';
    founderCommitment = 'No ongoing commitment';
  } else if (founderRole !== 'Open to discussion' && founderEngagement === 'Not applicable — independent management') {
    invalidField('founderEngagement', 'Please select an ongoing founder engagement consistent with the preferred founder role, or leave it unspecified.');
  }
  if (!INDEPENDENT_ROLES.has(founderRole) && founderRole !== 'Open to discussion' && founderCommitment === 'No ongoing commitment') invalidField('founderCommitment', 'Select a founder time commitment consistent with the preferred ongoing founder role, or leave it unspecified.');
  if (!['string', 'number'].includes(typeof body.ownership) || !/^(?:\d{2,3})(?:\.\d)?$/.test(String(body.ownership)) || Number(body.ownership) < 90 || Number(body.ownership) > 100) invalidField('ownership', 'Proposed ownership must be between 90% and 100% (up to one decimal place).');
  const ownership = Number(body.ownership);
  const amount = parsePrice(body.price, body.unit);
  if (body.consent !== true) invalidField('consent', 'Please confirm your details and permission to contact you.');
  return { name, designation, organisation, email, phone, buyerType, location, timeline, urgency, paymentStructure, paymentTimeline, settlementTimeline, initialPaymentPercent, fundingReadiness, founderRole, governance, transitionSupport, founderEngagement, founderCommitment, strategicDirection, nextStep, contactMethod, notes, ownership, amount };
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
}
function recipients() {
  const addresses = (process.env.RELIV_HEALTHCARE_PARTNERS_EMAIL || '').split(',').map(x => x.trim()).filter(Boolean);
  const unique = [...new Set(addresses)];
  if (unique.length !== 2 || unique.some(address => !EMAIL_RE.test(address))) throw new Error('Two acquisition mail recipients must be configured.');
  return unique;
}

async function dispatch({ to, subject, fields, replyTo }) {
  const text = Object.entries(fields).map(([key, val]) => key + ': ' + val).join('\n');
  const sections = [
    ['Buyer and organisation', ['Buyer name', 'Designation', 'Organisation / buyer entity', 'Buyer type', 'Email', 'Phone / WhatsApp', 'City / country']],
    ['Commercial terms', ['Transaction type', 'Ownership proposed', 'Total acquisition offer', 'Purchase price (numeric INR)', 'Preferred payment structure', 'Funding / internal approval status']],
    ['Timing and payment readiness', ['Discussion urgency', 'Preferred acquisition completion (from submission)', 'Earliest proposed payment after offer acceptance', 'Payment timing applies to', 'Initial payment proportion', 'Target full settlement after acceptance']],
    ['Founder involvement and transition', ['Preferred founder involvement', 'Decision-making arrangement', 'Founder support / handover period', 'Ongoing founder engagement', 'Expected founder time commitment', 'Strategic direction for Reliv']],
    ['Next steps and notes', ['Preferred next step', 'Preferred contact method', 'Notes for founders', 'Contact consent', 'Submitted at (UTC)']]
  ];
  const html = '<div style="font-family:Arial,sans-serif;line-height:1.5;color:#211e1a;max-width:720px;margin:0 auto;border:1px solid #e3d9cf;border-radius:12px;overflow:hidden">' +
    '<div style="background:#211e1a;color:#fff;padding:24px"><div style="font-size:13px;color:#f5be99;letter-spacing:1px;font-weight:bold">RELIV MEDICARE · CORPORATE ACQUISITION DESK</div><h1 style="font-size:24px;margin:10px 0">New healthcare acquisition proposal</h1><p style="margin:0;font-size:14px">Reference: ' + escapeHtml(fields['Reference ID']) + '</p></div>' +
    '<div style="background:#faf2e8;padding:18px 24px"><strong style="font-size:21px;color:#a33610">' + escapeHtml(fields['Total acquisition offer']) + ' for ' + escapeHtml(fields['Ownership proposed']) + ' ownership</strong><p style="margin:4px 0 0">' + escapeHtml(fields['Organisation / buyer entity']) + ' · ' + escapeHtml(fields['Buyer name']) + '</p><p style="margin:10px 0 0;font-size:14px"><strong>Acquisition timing:</strong> ' + escapeHtml(fields['Preferred acquisition completion (from submission)']) + '<br><strong>Earliest payment after acceptance:</strong> ' + escapeHtml(fields['Earliest proposed payment after offer acceptance']) + ' (' + escapeHtml(fields['Payment timing applies to']) + ')</p></div>' +
    '<div style="padding:0 20px 16px">' + sections.map(([heading, keys]) => '<h2 style="font-size:16px;border-bottom:2px solid #bc3a0e;margin:24px 0 5px;padding-bottom:8px">' + escapeHtml(heading) + '</h2><table style="border-collapse:collapse;width:100%;table-layout:fixed">' +
      keys.map(key => '<tr><th style="width:39%;text-align:left;vertical-align:top;padding:9px 7px;border-bottom:1px solid #e3d9cf;font-size:13px;color:#5d554e;overflow-wrap:anywhere">' + escapeHtml(key) + '</th><td style="padding:9px 7px;border-bottom:1px solid #e3d9cf;white-space:pre-wrap;font-size:14px;overflow-wrap:anywhere">' + escapeHtml(fields[key]) + '</td></tr>').join('') +
    '</table>').join('') + '<p style="font-size:12px;color:#675f58;margin-top:24px">This is an indicative acquisition proposal submitted via the healthcare partners form. It is not an accepted or binding transaction.</p></div></div>';
  const reference = fields['Reference ID'];
  // Provider acknowledgements and failure categories only: never log private addresses,
  // proposal data, response bodies, credentials, or user-supplied free text.
  function log(provider, outcome, status, slot) {
    const detail = { reference, provider, outcome, status, ...(slot === undefined ? {} : { recipientSlot: slot }) };
    if (outcome === 'accepted') console.info('[healthcare-partners] mail', detail);
    else console.warn('[healthcare-partners] mail', detail);
  }
  if (process.env.RESEND_API_KEY) {
    try {
      const sent = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: process.env.RESEND_FROM_EMAIL || 'Reliv Acquisition Desk <onboarding@resend.dev>', to, reply_to: replyTo, subject, text, html }),
        signal: AbortSignal.timeout(8000)
      });
      if (sent.ok) {
        log('resend', 'accepted', sent.status);
        return true;
      }
      log('resend', 'rejected', sent.status);
    } catch {
      // An interrupted request may have reached the provider; avoid duplicate mail.
      log('resend', 'unconfirmed_transport', null);
      return false;
    }
  }

  // Send one submission to the recognised FormSubmit destination and CC the other
  // private recipient. This avoids requiring two independent form activations.
  // The alternate destination is tried only after a clear negative acknowledgement.
  const origin = (process.env.RELIV_SITE_ORIGIN || 'https://relivkiosk.vercel.app').replace(/\/+$/, '');
  for (let slot = 0; slot < to.length; slot++) {
    const address = to[slot];
    const cc = to.filter((_, i) => i !== slot).join(',');
    let sent;
    try {
      // Match the previously activated commercial enquiry form's multipart submission
      // and cross-origin referrer (the site origin rather than an individual route).
      const relayData = new FormData();
      for (const [key, value] of Object.entries({ _captcha: 'false', _template: 'table', _subject: subject, _replyto: replyTo, _cc: cc, email: replyTo, ...fields })) relayData.append(key, String(value));
      sent = await fetch('https://formsubmit.co/ajax/' + encodeURIComponent(address).replace(/%40/gi, '@'), {
        method: 'POST',
        headers: { Accept: 'application/json', Origin: origin, Referer: origin + '/' },
        body: relayData,
        signal: AbortSignal.timeout(8000)
      });
    } catch {
      log('formsubmit', 'unconfirmed_transport', null, slot);
      return false;
    }
    const result = await sent.json().catch(() => null);
    const message = String(result?.message || '');
    const needsActivation = /activat|confirm (?:your|the) (?:email|form)|verif(?:y|ication) (?:your|the) (?:email|form)/i.test(message);
    const blocked = /captcha|spam|blocked|not allowed/i.test(message);
    const accepted = sent.ok && (result?.success === true || result?.success === 'true') && !needsActivation && !blocked;
    if (accepted) {
      log('formsubmit', 'accepted', sent.status, slot);
      return true;
    }
    const outcome = needsActivation ? 'activation_required' : blocked ? 'relay_rejected' : result ? 'negative_acknowledgement' : 'non_json_response';
    log('formsubmit', outcome, sent.status, slot);
    // A relay outage, rate limit or ambiguous response is not a reason to
    // submit the same confidential proposal again automatically.
    if (blocked || (!needsActivation && (!result || sent.status === 429 || sent.status >= 500))) return false;
  }
  return false;
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return json(res, 405, { ok: false, error: 'Method not allowed.' });
  }
  let body;
  let proposal;
  try {
    body = await parseBody(req);
    if (typeof body?.fax === 'string' && body.fax.trim()) return json(res, 400, { ok: false, error: 'Invalid submission.' });
    proposal = validate(body);
  } catch (err) {
    return json(res, 400, { ok: false, error: err instanceof SyntaxError ? 'Invalid request payload.' : err.message, ...(err.field ? { field: err.field } : {}) });
  }
  const referenceId = 'RHP-' + crypto.randomBytes(6).toString('hex').toUpperCase();
  const amount = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(proposal.amount);
  const fields = {
    'Reference ID': referenceId,
    'Transaction type': 'Strategic majority or complete company acquisition (not fundraising)',
    'Buyer name': proposal.name,
    'Designation': proposal.designation,
    'Organisation / buyer entity': proposal.organisation,
    'Buyer type': proposal.buyerType,
    'Email': proposal.email,
    'Phone / WhatsApp': proposal.phone || 'Not provided',
    'City / country': proposal.location || 'Not provided',
    'Ownership proposed': proposal.ownership + '%',
    'Total acquisition offer': amount,
    'Purchase price (numeric INR)': String(proposal.amount),
    'Preferred acquisition completion (from submission)': proposal.timeline,
    'Discussion urgency': proposal.urgency,
    'Preferred payment structure': proposal.paymentStructure,
    'Earliest proposed payment after offer acceptance': proposal.paymentTimeline,
    'Payment timing applies to': STAGED_PAYMENTS.has(proposal.paymentStructure) ? 'Initial agreed payment' : proposal.paymentStructure === 'Single payment at closing' ? 'Full purchase consideration' : 'Purchase consideration, structure to be agreed',
    'Initial payment proportion': STAGED_PAYMENTS.has(proposal.paymentStructure) ? (proposal.initialPaymentPercent ? Number(proposal.initialPaymentPercent) + '%' : 'Not specified') : 'Not applicable',
    'Target full settlement after acceptance': STAGED_PAYMENTS.has(proposal.paymentStructure) ? proposal.settlementTimeline : 'As per proposed payment timing / agreed structure',
    'Funding / internal approval status': proposal.fundingReadiness || 'Not specified',
    'Preferred founder involvement': proposal.founderRole,
    'Decision-making arrangement': proposal.governance || 'Not specified',
    'Founder support / handover period': proposal.transitionSupport || 'Not specified',
    'Ongoing founder engagement': proposal.founderEngagement || 'Not specified',
    'Expected founder time commitment': proposal.founderCommitment || 'Not specified',
    'Strategic direction for Reliv': proposal.strategicDirection || 'Not specified',
    'Preferred next step': proposal.nextStep || 'Not specified',
    'Preferred contact method': proposal.contactMethod || 'No preference',
    'Notes for founders': proposal.notes || 'Not provided',
    'Contact consent': 'Confirmed',
    'Submitted at (UTC)': new Date().toISOString()
  };
  try {
    const delivered = await dispatch({
      to: recipients(), subject: '[Reliv Healthcare Acquisition] ' + amount + ' for ' + proposal.ownership + '% · ' + referenceId,
      fields, replyTo: proposal.email
    });
    if (!delivered) return json(res, 502, { ok: false, error: 'The email service did not confirm your submission. Your answers are still here. Save a copy or try again later.' });
    return json(res, 200, { ok: true, referenceId });
  } catch {
    console.error('[healthcare-partners] mail configuration or dispatch error', { reference: referenceId });
    return json(res, 502, { ok: false, error: 'The email service is temporarily unavailable. Your answers are still here. Save a copy or try again later.' });
  }
};
