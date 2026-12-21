# Founder Control Guide — Live `/bidding` Room

You can manage **every slot and listing visually right in your browser** — no manual JSON editing required:

1. Open **`/bidding?founder=1`** (or click **Founder Controls** in the bottom-right footer of `/bidding`).
2. Inside the **Founder Bidding Controls** drawer, you can:
   - **Open or Close ANY slot (`₹60L`, `₹75L`, `₹80L`, `₹90L`, `₹95L`, `₹1 Cr`)** with one toggle switch (`OPEN` vs `CLOSED / STOPPED`).
   - **Adjust Slot Capacity** (`Slots: 6`, `1`, `2`, etc.) to drive each tier's live poll/fill progress bar.
   - **Add or Remove verified bidder listings** (`Name` + `Designation`) directly inside any slot.
   - **Stop All Bidding Globally** or **Mark ₹1 Cr Direct Buyout SOLD** with a single click.
3. Click **Save Changes Live**:
   - **Locally (`http://127.0.0.1:4173/bidding?founder=1`):** Saves directly into `content/acquisition-bids.json` on disk immediately (no passcode needed locally).
   - **On Live Vercel (`https://relivkiosk.vercel.app/bidding?founder=1`):** Set two Vercel Environment Variables — `FOUNDER_ADMIN_KEY` (your private passcode) and `GITHUB_TOKEN` (a GitHub Personal Access Token with Contents write permission on `faizan3234/reliv-`) — and **Save Changes Live** commits straight to GitHub and redeploys automatically. You can also click **Download JSON** anytime.

## Private Dual-Email Alert (`/api/bid`)
- Every submission on an open slot is sent privately server-side to both `relivcustomercare.in@gmail.com` and `khanfaizan3234@gmail.com` without exposing either email address in the UI or client-side code.
- Any slot toggled to `CLOSED / STOPPED` is rejected both in the UI and server-side (`403`) by `/api/bid`.
