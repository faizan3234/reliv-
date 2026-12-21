const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const BIDS_FILE = path.resolve(process.cwd(), 'content/acquisition-bids.json');

function isLocalhostRequest(req) {
  const host = String(req.headers?.host || '').toLowerCase();
  return host.startsWith('127.0.0.1') || host.startsWith('localhost');
}

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a || ''));
  const bufB = Buffer.from(String(b || ''));
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

async function parseJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string' && req.body.trim()) return JSON.parse(req.body);
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  return raw ? JSON.parse(raw) : {};
}

function sanitizeConfig(input) {
  if (!input || !Array.isArray(input.tiers) || input.tiers.length === 0) {
    throw new Error('Valid tiers array is required.');
  }
  return {
    title: String(input.title || 'Reliv Medicare — Private Acquisition Auction & Direct Buyout').slice(0, 140),
    closingDate: String(input.closingDate || '31 December 2026').slice(0, 60),
    closingIso: String(input.closingIso || '2026-12-31T23:59:59+05:30').slice(0, 40),
    closingNote: String(input.closingNote || '').slice(0, 320),
    biddingClosed: Boolean(input.biddingClosed),
    directBuyoutSold: Boolean(input.directBuyoutSold),
    tiers: input.tiers.map((t, idx) => ({
      id: String(t.id || `tier-${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32),
      amount: String(t.amount || '').slice(0, 40),
      shortAmount: String(t.shortAmount || t.amount || '').slice(0, 20),
      amountNumeric: Number(t.amountNumeric) || 0,
      slotCapacity: Math.max(1, Math.min(50, Number(t.slotCapacity) || 1)),
      badge: String(t.badge || `Tier 0${idx + 1}`).slice(0, 40),
      status: t.isDirectBuyout ? 'direct' : (t.acceptingBids ? 'open' : 'filled'),
      isDirectBuyout: Boolean(t.isDirectBuyout),
      acceptingBids: Boolean(t.acceptingBids),
      summary: String(t.summary || '').slice(0, 240),
      bidders: Array.isArray(t.bidders)
        ? t.bidders
            .map((b) => ({
              name: String(b?.name || '').trim().slice(0, 90),
              designation: String(b?.designation || '').trim().slice(0, 90),
            }))
            .filter((b) => b.name)
        : [],
    })),
  };
}

async function persistToGitHub(serializedJson) {
  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPO || 'faizan3234/reliv-';
  const branch = process.env.GITHUB_BRANCH || 'main';
  if (!token) return { attempted: false, ok: false };

  const apiUrl = `https://api.github.com/repos/${repo}/contents/content/acquisition-bids.json`;
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json',
    'User-Agent': 'reliv-bidding-admin',
  };

  const getRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(branch)}`, { headers });
  const existing = getRes.ok ? await getRes.json() : null;
  const putRes = await fetch(apiUrl, {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      message: 'Update founder acquisition bidding ledger',
      content: Buffer.from(serializedJson, 'utf8').toString('base64'),
      branch,
      ...(existing?.sha ? { sha: existing.sha } : {}),
    }),
  });
  return { attempted: true, ok: putRes.ok, status: putRes.status };
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method !== 'POST') {
    res.statusCode = 405;
    return res.end(JSON.stringify({ ok: false, error: 'Method not allowed.' }));
  }

  let body;
  try {
    body = await parseJsonBody(req);
  } catch {
    res.statusCode = 400;
    return res.end(JSON.stringify({ ok: false, error: 'Invalid JSON payload.' }));
  }

  const expectedKey = (process.env.FOUNDER_ADMIN_KEY || '').trim();
  const providedKey = String(req.headers?.['x-founder-key'] || body.founderKey || '').trim();
  const localAllowed = isLocalhostRequest(req) && !expectedKey;

  if (!localAllowed) {
    if (!expectedKey) {
      res.statusCode = 503;
      return res.end(
        JSON.stringify({
          ok: false,
          error: 'Set FOUNDER_ADMIN_KEY (and optional GITHUB_TOKEN) in Vercel environment variables for remote saves, or edit locally on 127.0.0.1.',
        })
      );
    }
    if (!safeEqual(providedKey, expectedKey)) {
      res.statusCode = 401;
      return res.end(JSON.stringify({ ok: false, error: 'Invalid founder passcode.' }));
    }
  }

  let sanitized;
  try {
    sanitized = sanitizeConfig(body.config);
  } catch (err) {
    res.statusCode = 400;
    return res.end(JSON.stringify({ ok: false, error: err.message }));
  }

  const serialized = JSON.stringify(sanitized, null, 2) + '\n';

  if (isLocalhostRequest(req)) {
    fs.writeFileSync(BIDS_FILE, serialized, 'utf8');
    res.statusCode = 200;
    return res.end(
      JSON.stringify({
        ok: true,
        mode: 'local-disk',
        message: 'Saved directly to content/acquisition-bids.json on disk.',
        config: sanitized,
      })
    );
  }

  try {
    const gh = await persistToGitHub(serialized);
    if (gh.attempted && gh.ok) {
      res.statusCode = 200;
      return res.end(
        JSON.stringify({
          ok: true,
          mode: 'github-sync',
          message: 'Saved to GitHub (content/acquisition-bids.json). Vercel will redeploy in ~20 seconds.',
          config: sanitized,
        })
      );
    }
    res.statusCode = 501;
    return res.end(
      JSON.stringify({
        ok: false,
        error: 'Remote persistence needs GITHUB_TOKEN configured in Vercel. Use "Download JSON" below to update content/acquisition-bids.json directly.',
      })
    );
  } catch {
    res.statusCode = 502;
    return res.end(JSON.stringify({ ok: false, error: 'Failed to sync with GitHub.' }));
  }
};
