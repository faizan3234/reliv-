// The former auction is retired. All prospective buyers use the direct acquisition form.
module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.statusCode = 410;
  return res.end(JSON.stringify({ ok: false, error: 'The bidding process has been replaced by direct acquisition proposals.', proposalUrl: '/healthcare-partners' }));
};
