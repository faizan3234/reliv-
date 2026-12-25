const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const BIDS_FILE = path.resolve(process.cwd(), 'content/acquisition-bids.json');
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function getRecipients() {
  const primary = (process.env.RELIV_BID_PRIMARY_EMAIL || 'relivcustomercare.in@gmail.com').trim();
  const secondary = (process.env.RELIV_BID_CC_EMAIL || 'khanfaizan3234@gmail.com').trim();
  return [...new Set([primary, secondary].filter(Boolean))];
}

function readBidsConfig() {
  return JSON.parse(fs.readFileSync(BIDS_FILE, 'utf8'));
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function parseJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string' && req.body.trim()) return JSON.parse(req.body);
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  return raw ? JSON.parse(raw) : {};
}

async function sendViaResend({ recipients, subject, html, text, replyTo }) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return { attempted: false, ok: false };
  const from = process.env.RESEND_FROM_EMAIL || 'Reliv Acquisition Desk <onboarding@resend.dev>';
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: recipients,
      reply_to: replyTo,
      subject,
      html,
      text,
    }),
  });
  return { attempted: true, ok: response.ok, status: response.status };
}

async function sendViaFormSubmit({ recipients, subject, fields, replyTo, origin }) {
  const results = await Promise.all(
    recipients.map(async (recipient) => {
      const response = await fetch(`https://formsubmit.co/ajax/${encodeURIComponent(recipient)}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Origin: origin,
          Referer: `${origin}/bidding`,
        },
        body: JSON.stringify({
          _captcha: 'false',
          _template: 'table',
          _subject: subject,
          _replyto: replyTo,
          ...fields,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      const accepted = response.ok && payload.success !== 'false' && payload.success !== false;
      return { ok: accepted, status: response.status };
    })
  );
  return {
    attempted: true,
    ok: results.some((r) => r.ok),
    deliveredCount: results.filter((r) => r.ok).length,
    totalRecipients: recipients.length,
  };
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    return res.end();
  }

  if (req.method !== 'POST') {
    res.statusCode = 405;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify({ ok: false, error: 'Method not allowed.' }));
  }

  let body;
  try {
    body = await parseJsonBody(req);
  } catch {
    res.statusCode = 400;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify({ ok: false, error: 'Invalid request payload.' }));
  }

  // Silent honeypot trap for automated bots
  if (body.website && String(body.website).trim() !== '') {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify({ ok: true, referenceId: 'RLV-RECEIVED' }));
  }

  let config;
  try {
    config = readBidsConfig();
  } catch {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify({ ok: false, error: 'Acquisition ledger is temporarily unavailable.' }));
  }

  if (config.directBuyoutSold) {
    res.statusCode = 409;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify({ ok: false, error: 'Direct buyout has already closed.' }));
  }

  const closingTime = Date.parse(config.closingIso);
  if (config.biddingClosed || !Number.isFinite(closingTime) || Date.now() >= closingTime) {
    res.statusCode = 409;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify({ ok: false, error: 'The bidding window is currently closed.' }));
  }

  const tierId = String(body.tierId || '').trim();
  const tier = (config.tiers || []).find((item) => item.id === tierId);
  if (!tier) {
    res.statusCode = 400;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify({ ok: false, error: 'Selected bid tier is invalid.' }));
  }

  const count = Array.isArray(tier.bidders) ? tier.bidders.length : 0;
  const cap = Math.max(1, Number(tier.slotCapacity) || 1);
  // Existing names do not reserve or fill competitive tiers.
  if (tier.acceptingBids !== true || (tier.isDirectBuyout && count >= cap)) {
    res.statusCode = 403;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify({ ok: false, error: `${tier.amount} tier is closed and not accepting new requests.` }));
  }

  const name = String(body.name || '').trim().slice(0, 120);
  const designation = String(body.designation || '').trim().slice(0, 120);
  const email = String(body.email || '').trim().slice(0, 160);
  const phone = String(body.phone || '').trim().slice(0, 40);
  const notes = String(body.notes || '').trim().slice(0, 1000);

  if (!name || !EMAIL_RE.test(email)) {
    res.statusCode = 400;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify({ ok: false, error: 'Please provide your full name and a valid email address.' }));
  }

  const referenceId = 'RLV-' + crypto.randomBytes(3).toString('hex').toUpperCase();
  const timestamp = new Date().toISOString();
  const isDirect = Boolean(tier.isDirectBuyout);
  const subject = isDirect
    ? `[DIRECT ₹1 CR FULL COMPANY BUYOUT] ${name} (${referenceId})`
    : `[Reliv Full Company Acquisition · ${tier.amount}] ${name} (${referenceId})`;

  const fields = {
    'Reference ID': referenceId,
    'Transaction Type': '100% company acquisition — not an investment or fundraising round',
    'Selected Slot': isDirect ? `${tier.amount} — DIRECT BUYOUT (NO BIDDING)` : `${tier.amount} (${tier.badge})`,
    'Bidder Name': name,
    'Designation / Role': designation || 'Not specified',
    'Bidder Email': email,
    'Phone / WhatsApp': phone || 'Not provided',
    'Notes': notes || 'Interested in acquiring the entire company, Reliv Medicare Private Limited.',
    'Closing Deadline': config.closingDate || '31 December 2026',
    'Submitted At (UTC)': timestamp,
  };

  const text = Object.entries(fields)
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #201c19; max-width: 620px; margin: 0 auto; padding: 24px; border: 1px solid #e4d8ca; border-radius: 16px; background: #fffdf9;">
      <p style="font-size: 11px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; color: #c33c0d; margin: 0 0 8px;">
        ${isDirect ? 'DIRECT FULL COMPANY BUYOUT REQUEST' : 'NEW FULL COMPANY ACQUISITION OFFER'}
      </p>
      <h2 style="margin: 0 0 18px; font-size: 24px; color: #201c19;">${escapeHtml(tier.amount)} — ${escapeHtml(name)}</h2>
      <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
        ${Object.entries(fields)
          .map(
            ([k, v]) =>
              `<tr><td style="padding: 9px 12px; border-bottom: 1px solid #ece3d8; font-weight: 700; width: 38%;">${escapeHtml(k)}</td><td style="padding: 9px 12px; border-bottom: 1px solid #ece3d8;">${escapeHtml(v)}</td></tr>`
          )
          .join('')}
      </table>
    </div>
  `;

  const recipients = getRecipients();
  const origin = process.env.RELIV_SITE_ORIGIN || 'https://relivkiosk.vercel.app';

  try {
    let dispatch = await sendViaResend({ recipients, subject, html, text, replyTo: email });
    if (!dispatch.attempted || !dispatch.ok) {
      dispatch = await sendViaFormSubmit({ recipients, subject, fields, replyTo: email, origin });
    }

    if (!dispatch.ok) {
      res.statusCode = 502;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.end(JSON.stringify({ ok: false, error: 'We could not dispatch your offer right now. Please try again in a moment.' }));
    }

    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(
      JSON.stringify({
        ok: true,
        referenceId,
        tierAmount: tier.amount,
        isDirectBuyout: isDirect,
        message: isDirect
          ? `Your ₹1 Crore Direct Buyout notice (${referenceId}) has been sent privately to the founders for verification and direct closing, subject to due diligence and documentation. No sale has been completed by this submission.`
          : `Your ${tier.amount} full-company acquisition offer (${referenceId}) has been dispatched privately to the founders. Highest verified offer will be selected on or before ${config.closingDate}.`,
      })
    );
  } catch {
    res.statusCode = 502;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify({ ok: false, error: 'Network error while dispatching offer. Please try again shortly.' }));
  }
};
