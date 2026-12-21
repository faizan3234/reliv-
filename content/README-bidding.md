# Founder Control Guide — `/bidding` Acquisition Ledger

You have **100% control** over the `/bidding` page by editing a single file:

- **`content/acquisition-bids.json`**

## 1. How to Add a Real Verified Bidder Name & Designation
Inside any tier's `"bidders"` array, add an object with only `name` and `designation` (never include private contact details):

```json
"bidders": [
  { "name": "Actual Buyer Name", "designation": "Co-Founder" }
]
```

## 2. How to Stop Requests on Any Slot
Set `"acceptingBids": false` and `"status": "filled"` on any tier.
- The frontend immediately hides the submit button and marks the slot **Closed / Filled**.
- The backend API (`/api/bid`) **also enforces this server-side**, rejecting any POST request targeting a closed tier.

## 3. How to Close All Bidding or Mark ₹1 Crore Direct Buyout as Sold
- Set `"biddingClosed": true` at the top of `content/acquisition-bids.json` to close all slots.
- Set `"directBuyoutSold": true` when a ₹1 Crore direct buyout closes.

## 4. Private Dual-Email Delivery (Hidden from Visitors)
Submissions sent through `/api/bid` are dispatched server-side so neither recipient email address ever appears on `/bidding` or in frontend HTML/JS:
- Default server-side recipients: `relivcustomercare.in@gmail.com` and `khanfaizan3234@gmail.com` (overridable via Vercel env vars `RELIV_BID_PRIMARY_EMAIL` and `RELIV_BID_CC_EMAIL`).
- Optional instant API delivery: set `RESEND_API_KEY` (and optional `RESEND_FROM_EMAIL`) in Vercel Environment Variables. Without `RESEND_API_KEY`, `/api/bid` dispatches server-side via FormSubmit AJAX to both addresses (make sure you click the one-time FormSubmit activation link sent to each inbox on the very first test submission).
