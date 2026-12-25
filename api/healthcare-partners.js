const crypto = require('node:crypto');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MAX_BODY_BYTES = 16000;
const UNITS = { rupee: 1n, lakh: 100000n, crore: 10000000n };
const BUYER_TYPES = new Set([
  'Healthcare group / hospital', 'Diagnostic / pharmacy network', 'Corporate / strategic buyer',
  'Investment firm / acquisition vehicle', 'Independent buyer', 'Authorised representative', 'Other'
]);
const TIMELINES = new Set(['', 'Within 30 days', '30–60 days', '60–90 days', 'More than 90 days', 'Open to discussion']);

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
function field(body, key, label, max, required = false) {
  const raw = body[key];
  if (raw == null && !required) return '';
  if (typeof raw !== 'string') throw new Error(label + ' is invalid.');
  const value = raw.trim();
  if (required && !value) throw new Error(label + ' is required.');
  if (value.length > max) throw new Error(label + ' is too long.');
  return value;
}
function parsePrice(price, unit) {
  if (typeof unit !== 'string' || !Object.hasOwn(UNITS, unit) || !['string', 'number'].includes(typeof price) || !/^\d{1,12}(?:\.\d{1,2})?$/.test(String(price))) {
    throw new Error('Enter a valid positive offer in INR.');
  }
  const [whole, fraction = ''] = String(price).split('.');
  const scaled = (BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'))) * UNITS[unit];
  if (scaled % 100n !== 0n || scaled < 100n || scaled / 100n > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error('Enter a positive purchase price in whole rupees.');
  }
  return Number(scaled / 100n);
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
  const timeline = field(body, 'timeline', 'Timeline', 80);
  const notes = field(body, 'notes', 'Notes', 2000);
  if (!EMAIL_RE.test(email)) throw new Error('Enter a valid email address.');
  if (phone && (!/^[+\d\s().-]+$/.test(phone) || phone.replace(/\D/g, '').length < 7 || phone.replace(/\D/g, '').length > 15)) throw new Error('Enter a valid phone number, including your country code if applicable.');
  if (!BUYER_TYPES.has(buyerType)) throw new Error('Select a valid buyer type.');
  if (!TIMELINES.has(timeline)) throw new Error('Select a valid timeline.');
  if (!['string', 'number'].includes(typeof body.ownership) || !/^(?:\d{2,3})(?:\.\d)?$/.test(String(body.ownership)) || Number(body.ownership) < 90 || Number(body.ownership) > 100) throw new Error('Proposed ownership must be between 90% and 100% (up to one decimal place).');
  const ownership = Number(body.ownership);
  const amount = parsePrice(body.price, body.unit);
  if (body.consent !== true) throw new Error('Please confirm your details and permission to contact you.');
  return { name, designation, organisation, email, phone, buyerType, location, timeline, notes, ownership, amount };
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
}
function recipients() {
  const dedicated = (process.env.RELIV_HEALTHCARE_PARTNERS_EMAIL || '').split(',').map(x => x.trim()).filter(Boolean);
  const addresses = dedicated.length ? dedicated : [
    (process.env.RELIV_BID_PRIMARY_EMAIL || 'relivcustomercare.in@gmail.com').trim(),
    (process.env.RELIV_BID_CC_EMAIL || 'khanfaizan3234@gmail.com').trim()
  ];
  const unique = [...new Set(addresses.filter(Boolean))];
  if (!unique.length || unique.some(address => !EMAIL_RE.test(address))) throw new Error('Acquisition mail recipients are not configured.');
  return unique;
}

async function dispatch({ to, subject, fields, replyTo }) {
  const text = Object.entries(fields).map(([key, val]) => key + ': ' + val).join('\n');
  const html = '<div style="font-family:Arial,sans-serif;color:#211e1a"><h2>Healthcare acquisition proposal</h2><table style="border-collapse:collapse;width:100%;max-width:700px">' +
    Object.entries(fields).map(([key, value]) => '<tr><th style="text-align:left;vertical-align:top;padding:9px;border-bottom:1px solid #e3d9cf">' + escapeHtml(key) + '</th><td style="padding:9px;border-bottom:1px solid #e3d9cf;white-space:pre-wrap">' + escapeHtml(value) + '</td></tr>').join('') +
    '</table></div>';
  if (process.env.RESEND_API_KEY) {
    const sent = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: process.env.RESEND_FROM_EMAIL || 'Reliv Acquisition Desk <onboarding@resend.dev>', to, reply_to: replyTo, subject, text, html }),
      signal: AbortSignal.timeout(8000)
    });
    if (sent.ok) return true;
  }

  // Match the existing acquisition mail workflow and only acknowledge a positive provider response.
  const origin = process.env.RELIV_SITE_ORIGIN || 'https://relivkiosk.vercel.app';
  const results = await Promise.allSettled(to.map(async address => {
    const sent = await fetch('https://formsubmit.co/ajax/' + encodeURIComponent(address), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', Origin: origin, Referer: origin + '/healthcare-partners' },
      body: JSON.stringify({ _captcha: 'false', _template: 'table', _subject: subject, _replyto: replyTo, ...fields }),
      signal: AbortSignal.timeout(8000)
    });
    const result = await sent.json().catch(() => null);
    return sent.ok && (result?.success === true || result?.success === 'true') && !/activat|confirm your email/i.test(String(result?.message || ''));
  }));
  return results.some(result => result.status === 'fulfilled' && result.value === true);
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
    return json(res, 400, { ok: false, error: err instanceof SyntaxError ? 'Invalid request payload.' : err.message });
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
    'Total purchase price (INR)': amount,
    'Purchase price (numeric INR)': String(proposal.amount),
    'Preferred timeline': proposal.timeline || 'Not specified',
    'Notes for founders': proposal.notes || 'Not provided',
    'Contact consent': 'Confirmed',
    'Submitted at (UTC)': new Date().toISOString()
  };
  try {
    const delivered = await dispatch({
      to: recipients(), subject: '[Reliv Healthcare Acquisition] ' + amount + ' for ' + proposal.ownership + '% · ' + referenceId,
      fields, replyTo: proposal.email
    });
    if (!delivered) return json(res, 502, { ok: false, error: 'We could not confirm delivery. Please try again or contact Reliv directly.' });
    return json(res, 200, { ok: true, referenceId });
  } catch {
    return json(res, 502, { ok: false, error: 'We could not confirm delivery. Please try again or contact Reliv directly.' });
  }
};
