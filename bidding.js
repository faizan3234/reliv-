(() => {
  'use strict';

  const openGrid = document.getElementById('openTiersGrid');
  const closedGrid = document.getElementById('closedTiersGrid');
  const directMount = document.getElementById('directBuyoutMount');
  const statusBanner = document.getElementById('biddingStatusBanner');
  const kpiDeadline = document.getElementById('kpiDeadline');
  const kpiInterestCount = document.getElementById('kpiInterestCount');
  const kpiOpenSlots = document.getElementById('kpiOpenSlots');

  const modal = document.getElementById('bidModal');
  const modalClose = document.getElementById('bidModalClose');
  const modalKicker = document.getElementById('bidModalKicker');
  const modalTitle = document.getElementById('bidModalTitle');
  const modalSub = document.getElementById('bidModalSub');
  const bidForm = document.getElementById('bidForm');
  const bidTierInput = document.getElementById('bidTierId');
  const bidSubmitBtn = document.getElementById('bidSubmitBtn');
  const bidFormStatus = document.getElementById('bidFormStatus');

  let ledgerConfig = null;
  let activeTier = null;
  let lastTrigger = null;

  const esc = (str) =>
    String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  function renderBiddersList(tier) {
    const list = Array.isArray(tier.bidders) ? tier.bidders : [];
    if (!list.length) {
      return tier.acceptingBids
        ? '<div class="bidder-empty-note">Open slot — be the first to submit a verified offer in this tier.</div>'
        : '<div class="bidder-empty-note">Slot closed by founder.</div>';
    }
    return list
      .map(
        (entry) => `
          <div class="bidder-chip">
            <span class="bidder-chip-name">${esc(entry.name)}</span>
            <span class="bidder-chip-role">${esc(entry.designation || 'Verified Interest')}</span>
          </div>
        `
      )
      .join('');
  }

  function renderTierCard(tier, globalClosed) {
    const canSubmit = !globalClosed && Boolean(tier.acceptingBids);
    const count = Array.isArray(tier.bidders) ? tier.bidders.length : 0;
    const countLabel = count === 1 ? '1 listed' : `${count} listed`;

    return `
      <article class="bid-tier-card ${canSubmit ? 'bid-tier-card--open' : 'bid-tier-card--closed'}">
        <div class="bid-tier-top">
          <span class="bid-tier-pill ${canSubmit ? 'bid-tier-pill--open' : 'bid-tier-pill--closed'}">${esc(tier.badge || (canSubmit ? 'Open Slot' : 'Closed'))}</span>
          <span class="bid-tier-count">${countLabel}</span>
        </div>
        <h3 class="bid-tier-amount">${esc(tier.amount)}</h3>
        <p class="bid-tier-summary">${esc(tier.summary || '')}</p>
        <div class="bidder-ledger">${renderBiddersList(tier)}</div>
        <div class="bid-tier-footer">
          ${
            canSubmit
              ? `<button type="button" class="bid-action-btn" data-open-bid="${esc(tier.id)}">Place Interest · ${esc(tier.amount)} ↗</button>`
              : `<button type="button" class="bid-action-btn bid-action-btn--locked" disabled>Closed — Not Accepting Requests</button>`
          }
        </div>
      </article>
    `;
  }

  function renderDirectCard(tier, globalClosed, sold) {
    if (!tier || !directMount) return;
    const canSubmit = !globalClosed && !sold && Boolean(tier.acceptingBids);
    const count = Array.isArray(tier.bidders) ? tier.bidders.length : 0;
    const listedHtml = count
      ? `<div class="bidder-ledger" style="margin-top:14px;">${renderBiddersList(tier)}</div>`
      : '';

    directMount.innerHTML = `
      <article class="direct-buyout-card">
        <div>
          <span class="direct-badge">${sold ? 'ACQUISITION CLOSED · DIRECT BUYOUT CLAIMED' : '★ DIRECT BUYOUT · ZERO BIDDING REQUIRED'}</span>
          <h3>Direct <em>₹1 Crore</em> Full Acquisition.</h3>
          <p>${esc(tier.summary || 'Acquire Reliv Medicare Private Limited and the Smart Health Kiosk IP directly at ₹1 Crore with zero bidding competition — closed immediately upon verification.')}</p>
          ${listedHtml}
        </div>
        <div class="direct-buyout-cta-col">
          <span class="direct-price-tag">${esc(tier.amount)}</span>
          <span class="direct-price-sub">No bidding queue · Instant founder alert · Directly sold upon verification</span>
          ${
            canSubmit
              ? `<button type="button" class="bid-action-btn bid-action-btn--direct" data-open-bid="${esc(tier.id)}">Claim Direct ₹1 Cr Buyout ↗</button>`
              : `<button type="button" class="bid-action-btn bid-action-btn--locked" disabled>${sold ? 'Sold — Direct Buyout Completed' : 'Direct Buyout Closed'}</button>`
          }
        </div>
      </article>
    `;
  }

  function openBidModal(tierId, triggerEl) {
    if (!ledgerConfig || !modal) return;
    const tier = (ledgerConfig.tiers || []).find((t) => t.id === tierId);
    if (!tier || !tier.acceptingBids || ledgerConfig.biddingClosed || ledgerConfig.directBuyoutSold) return;

    activeTier = tier;
    lastTrigger = triggerEl || document.activeElement;
    bidTierInput.value = tier.id;
    bidFormStatus.hidden = true;
    bidFormStatus.textContent = '';
    bidFormStatus.removeAttribute('data-state');
    bidSubmitBtn.disabled = false;

    if (tier.isDirectBuyout) {
      modalKicker.textContent = 'DIRECT BUYOUT · NO BIDDING';
      modalTitle.textContent = `Claim ${tier.amount} Direct Buyout`;
      modalSub.textContent =
        'Submitting this form immediately alerts the Reliv founding team privately to verify and close the full acquisition directly.';
      bidSubmitBtn.textContent = 'Send ₹1 Crore Direct Buyout Notice ↗';
    } else {
      modalKicker.textContent = `ACQUISITION RESERVE · ${tier.badge || 'OPEN'}`;
      modalTitle.textContent = `Register ${tier.amount} Interest`;
      modalSub.textContent = `Enter your details below. Your offer is dispatched privately to the founders right away. Highest verified offer will be chosen on or before ${ledgerConfig.closingDate}.`;
      bidSubmitBtn.textContent = `Submit ${tier.amount} Acquisition Interest ↗`;
    }

    modal.hidden = false;
    document.body.style.overflow = 'hidden';
    const nameInput = document.getElementById('bidName');
    if (nameInput) nameInput.focus();
  }

  function closeBidModal() {
    if (!modal) return;
    modal.hidden = true;
    document.body.style.overflow = '';
    if (lastTrigger && typeof lastTrigger.focus === 'function') lastTrigger.focus();
  }

  function renderLedger(config) {
    ledgerConfig = config;
    const tiers = Array.isArray(config.tiers) ? config.tiers : [];
    const globalClosed = Boolean(config.biddingClosed || config.directBuyoutSold);

    if (kpiDeadline && config.closingDate) kpiDeadline.textContent = config.closingDate;
    const totalListed = tiers.reduce((sum, t) => sum + (Array.isArray(t.bidders) ? t.bidders.length : 0), 0);
    if (kpiInterestCount) kpiInterestCount.textContent = `${totalListed} Verified`;

    const openNonDirect = tiers.filter((t) => !t.isDirectBuyout && t.acceptingBids && !globalClosed);
    const closedTiers = tiers.filter((t) => !t.isDirectBuyout && (!t.acceptingBids || globalClosed));
    const directTier = tiers.find((t) => t.isDirectBuyout);

    if (kpiOpenSlots) {
      if (config.directBuyoutSold) kpiOpenSlots.textContent = 'Sold (Direct ₹1 Cr)';
      else if (config.biddingClosed) kpiOpenSlots.textContent = 'Closed';
      else {
        const labels = [...openNonDirect.map((t) => t.amount), ...(directTier && directTier.acceptingBids ? [directTier.amount] : [])];
        kpiOpenSlots.textContent = labels.length ? labels.join(' · ') : 'None Open';
      }
    }

    if (statusBanner) {
      if (config.directBuyoutSold) {
        statusBanner.hidden = false;
        statusBanner.innerHTML = '<strong>Acquisition Closed:</strong> A direct ₹1 Crore buyout has been completed. New bidding requests are disabled.';
      } else if (config.biddingClosed) {
        statusBanner.hidden = false;
        statusBanner.innerHTML = '<strong>Bidding Window Closed:</strong> All acquisition tiers are currently closed by the founder.';
      } else {
        statusBanner.hidden = true;
      }
    }

    renderDirectCard(directTier, globalClosed, Boolean(config.directBuyoutSold));

    if (openGrid) {
      openGrid.innerHTML = openNonDirect.length
        ? openNonDirect.map((t) => renderTierCard(t, globalClosed)).join('')
        : '<div class="bidder-empty-note" style="grid-column:1/-1;">No open bidding reserve slots at the moment.</div>';
    }

    if (closedGrid) {
      closedGrid.innerHTML = closedTiers.map((t) => renderTierCard(t, globalClosed)).join('');
    }

    document.querySelectorAll('[data-open-bid]').forEach((btn) => {
      btn.addEventListener('click', () => openBidModal(btn.getAttribute('data-open-bid'), btn));
    });
  }

  if (modalClose) modalClose.addEventListener('click', closeBidModal);
  if (modal) {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeBidModal();
    });
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modal && !modal.hidden) closeBidModal();
  });

  if (bidForm) {
    let sending = false;
    bidForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (sending || !activeTier) return;

      const name = (document.getElementById('bidName')?.value || '').trim();
      const designation = (document.getElementById('bidDesignation')?.value || '').trim();
      const email = (document.getElementById('bidEmail')?.value || '').trim();
      const phone = (document.getElementById('bidPhone')?.value || '').trim();
      const notes = (document.getElementById('bidNotes')?.value || '').trim();
      const website = (document.getElementById('bidWebsite')?.value || '').trim();

      if (!name || !email) {
        bidFormStatus.hidden = false;
        bidFormStatus.textContent = 'Please enter your full name and valid email address.';
        return;
      }

      sending = true;
      bidSubmitBtn.disabled = true;
      const originalText = bidSubmitBtn.textContent;
      bidSubmitBtn.textContent = 'Dispatching Privately...';
      bidFormStatus.hidden = true;

      try {
        const res = await fetch('/api/bid', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            tierId: activeTier.id,
            name,
            designation,
            email,
            phone,
            notes,
            website,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          throw new Error(data.error || 'Could not dispatch your offer right now.');
        }
        bidFormStatus.dataset.state = 'sent';
        bidFormStatus.textContent = data.message;
        bidFormStatus.hidden = false;
        bidForm.reset();
        bidTierInput.value = activeTier.id;
      } catch (err) {
        bidFormStatus.removeAttribute('data-state');
        bidFormStatus.textContent = err.message || 'Unable to submit right now. Please try again shortly.';
        bidFormStatus.hidden = false;
        bidSubmitBtn.disabled = false;
        bidSubmitBtn.textContent = originalText;
      } finally {
        sending = false;
        if (bidFormStatus.dataset.state === 'sent') {
          bidSubmitBtn.textContent = 'Submitted ✓';
        }
      }
    });
  }

  fetch('content/acquisition-bids.json', { cache: 'no-store' })
    .then((r) => {
      if (!r.ok) throw new Error('Failed to load ledger');
      return r.json();
    })
    .then(renderLedger)
    .catch(() => {
      if (statusBanner) {
        statusBanner.hidden = false;
        statusBanner.textContent = 'Unable to load acquisition slots right now. Please refresh the page.';
      }
    });
})();
