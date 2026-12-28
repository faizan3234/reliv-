# Healthcare acquisition form — delivery setup

The prior FormSubmit relay returned HTTP 403 from the production Vercel function.
The healthcare form no longer uses it. All recipient addresses and mail credentials
are read exclusively by the server.

## Configure one authenticated sender

In the project's **Settings → Environment Variables**, keep the existing
`RELIV_HEALTHCARE_PARTNERS_EMAIL` (the two comma-separated recipient addresses).

**Option A — authenticated email HTTP API (preferred)**

- `RESEND_API_KEY`: a sending API key restricted to the verified domain where possible.
- `RESEND_FROM_EMAIL`: a verified sender address, optionally with a display name.
- Both must be configured. The API uses Resend if both are present.

**Option B — Gmail SMTP**

- `RELIV_SMTP_USER`: the dedicated Reliv Gmail sending account.
- `RELIV_SMTP_APP_PASSWORD`: a newly generated app password for that mailbox,
  not the regular account password. Store it as a sensitive variable.
- Google requires 2-Step Verification for app passwords. If unavailable, use the
  authenticated HTTP API instead. Gmail SMTP is suitable for low-volume mail,
  but Google can reject unusual server logins.

Do not paste any credentials in GitHub, chat, browser scripts, or client files.
Set variables for Production and redeploy. Add them to Preview only when needed.

## Optional private proposal backup

Create a **private** Vercel Blob store (not a public store) and connect it to the
project. Vercel will configure the Blob credentials. Enable
`RELIV_PROPOSAL_STORAGE_ENABLED=true` and redeploy.

The endpoint writes the validated proposal before attempting email. It only
returns a saved reference after a real successful write. Proposals are grouped
by arrival date in `healthcare-proposals/YYYY-MM-DD/RHP-....json`. The private
store is available to authorised project operators through Vercel Storage.
No public read or download endpoint is provided.

Each record contains the full proposal and email status. When mail is accepted
by the provider, the acknowledgement reflects that the proposal was accepted
for delivery, not guaranteed inbox receipt. If mail fails but private storage
succeeds, the applicant receives a genuine saved reference with a pending-email
notice and does not need to submit again. An authorised operator can recover
the stored details and send the notification manually. Pending notifications
are not automatically retried; the record remains recoverable. If neither
destination succeeds, the form retains its answers and permits a local copy.

Keep access to the store restricted to authorised project operators. Review
stored proposals regularly and remove records when they are no longer needed.

## Purchase payment terms

The form requires the buyer to select when the full purchase price (100%) can
be paid in a single transaction at or before closing, within 30 days of offer
acceptance. The API rejects staged, deferred, partial or unspecified payment
structures and longer/open-ended payment timelines. The offer remains
indicative and subject to agreed closing formalities; the form collects
proposals, not money. Both notification formats identify the full payment
structure and timing.

## Verification

Run `npm run test:healthcare-partners`. Automated tests use mock providers.
After setting real credentials and redeploying, submit a clearly labelled test
proposal, confirm the reference and provider logs, and verify the actual
message in both intended inboxes before sharing the form with buyers.
