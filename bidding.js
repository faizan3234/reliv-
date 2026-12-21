(() => {
  'use strict';

  const ladderEl = document.getElementById('pollLadder');
  const statusBanner = document.getElementById('auctionStatusBanner');
  const statTotalBids = document.getElementById('statTotalBids');
  const statHighestActive = document.getElementById('statHighestActive');
  const statDeadline = document.getElementById('statDeadline');
  const cdDays = document.getElementById('cdDays');
  const cdHours = document.getElementById('cdHours');
  const cdMins = document.getElementById('cdMins');
  const cdSecs = document.getElementById('cdSecs');

  // Sticky Bid Ticket elements
  const ticketPills = document.getElementById('ticketSlotPills');
  const ticketKicker = document.getElementById('ticketKicker');
  const ticketTitle = document.getElementById('ticketTitle');
  const ticketSub = document.getElementById('ticketSub');
  const bidForm = document.getElementById('bidForm');
  const bidTierInput = document.getElementById('bidTierId');
  const bidSubmitBtn = document.getElementById('bidSubmitBtn');
  const bidFormStatus = document.getElementById('bidFormStatus');

  // Founder Control Drawer elements
  const founderBackdrop = document.getElementById('founderBackdrop');
  const founderOpenBtns = document.querySelectorAll('[data-open-founder]');
  const founderCloseBtn = document.getElementById('founderCloseBtn');
  const founderBody = document.getElementById('founderBody');
  const founderKeyInput = document.getElementById('founderKeyInput');
  const founderSaveBtn = document.getElementById('founderSaveBtn');
  const founderDownloadBtn = document.getElementById('founderDownloadBtn');
  const founderSaveStatus = document.getElementById('founderSaveStatus');

  let ledgerConfig = null;
  let draftConfig = null;
  let selectedTierId = null;
  let countdownTimer = null;

  const tickerStatus = document.getElementById('auctionTickerStatus');
  const countdownLabel = document.getElementById('countdownLabel');
  const bidderCount = (tier) => Array.isArray(tier.bidders) ? tier.bidders.length : 0;
  const capacity = (tier) => Math.max(1, Number(tier.slotCapacity) || 1);
  function isWindowClosed(config) {
    const deadline = Date.parse(config.closingIso);
    return Boolean(config.biddingClosed || config.directBuyoutSold || !Number.isFinite(deadline) || Date.now() >= deadline);
  }
  function isTierOpen(config, tier) {
    return !isWindowClosed(config) && tier.acceptingBids === true && bidderCount(tier) < capacity(tier);
  }

  const esc = (str) =>
    String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  function startCountdown(config) {
    if (countdownTimer) clearInterval(countdownTimer);
    countdownTimer = null;
    const targetMs = Date.parse(config.closingIso);
    const wasClosed = isWindowClosed(config);
    const tick = () => {
      const diff = wasClosed ? 0 : Math.max(0, targetMs - Date.now());
      const d = Math.floor(diff / 86400000);
      const h = Math.floor((diff % 86400000) / 3600000);
      const m = Math.floor((diff % 3600000) / 60000);
      const s = Math.floor((diff % 60000) / 1000);
      if (cdDays) cdDays.textContent = String(d).padStart(2, '0');
      if (cdHours) cdHours.textContent = String(h).padStart(2, '0');
      if (cdMins) cdMins.textContent = String(m).padStart(2, '0');
      if (cdSecs) cdSecs.textContent = String(s).padStart(2, '0');
      if (!wasClosed && isWindowClosed(config)) renderPollBoard(config);
    };
    if (!wasClosed) countdownTimer = setInterval(tick, 1000);
    tick();
  }

  function selectSlot(tierId, focusForm = false) {
    if (!ledgerConfig) return;
    const tier = (ledgerConfig.tiers || []).find((t) => t.id === tierId);
    if (!tier || !isTierOpen(ledgerConfig, tier)) return;

    selectedTierId = tier.id;
    if (bidTierInput) bidTierInput.value = tier.id;

    document.querySelectorAll('.poll-row').forEach((row) => {
      row.classList.toggle('poll-row--selected', row.getAttribute('data-tier-id') === tier.id);
    });
    document.querySelectorAll('.ticket-slot-pill').forEach((pill) => {
      pill.classList.toggle('is-active', pill.getAttribute('data-pick-slot') === tier.id);
    });

    if (bidFormStatus) {
      bidFormStatus.hidden = true;
      bidFormStatus.textContent = '';
      bidFormStatus.removeAttribute('data-state');
    }
    if (bidSubmitBtn) bidSubmitBtn.disabled = false;

    if (tier.isDirectBuyout) {
      if (ticketKicker) ticketKicker.textContent = '★ DIRECT BUYOUT · ZERO BIDDING';
      if (ticketTitle) ticketTitle.textContent = `Request ${tier.amount} Direct Buyout`;
      if (ticketSub) {
        ticketSub.textContent =
          'Acquire the entire company without entering the bidding queue. Your request is sent privately for verification, due diligence and closing documentation.';
      }
      if (bidSubmitBtn) {
        bidSubmitBtn.textContent = `Request ${tier.shortAmount} Buyout ↗`;
        bidSubmitBtn.classList.add('poll-cta-btn--direct');
      }
    } else {
      if (ticketKicker) ticketKicker.textContent = `COMPLETE COMPANY ACQUISITION · ${tier.badge || 'OPEN'}`;
      if (ticketTitle) ticketTitle.textContent = `Offer ${tier.amount} for the Company`;
      if (ticketSub) {
        ticketSub.textContent = `Offer to acquire 100% of the company, not an investment. The highest verified offer is selected on or before ${ledgerConfig.closingDate}.`;
      }
      if (bidSubmitBtn) {
        bidSubmitBtn.textContent = `Submit ${tier.shortAmount} Offer ↗`;
        bidSubmitBtn.classList.remove('poll-cta-btn--direct');
      }
    }

    if (focusForm) {
      const ticket = document.getElementById('bidTicket');
      if (ticket && window.innerWidth <= 1040) {
        ticket.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      const nameInput = document.getElementById('bidName');
      if (nameInput) nameInput.focus();
    }
  }

  function renderPollBoard(config) {
    ledgerConfig = config;
    const tiers = Array.isArray(config.tiers) ? config.tiers : [];
    const globalClosed = isWindowClosed(config);

    if (tickerStatus) tickerStatus.textContent = config.directBuyoutSold ? 'ACQUIRED' : globalClosed ? 'ACQUISITION CLOSED' : 'ACQUISITION OPEN';
    if (countdownLabel) countdownLabel.textContent = globalClosed ? 'Window closed' : 'Closes 31 Dec · IST';
    startCountdown(config);
    if (statDeadline) statDeadline.textContent = config.closingDate || '31 December 2026';

    const totalListed = tiers.reduce((sum, t) => sum + (Array.isArray(t.bidders) ? t.bidders.length : 0), 0);
    if (statTotalBids) statTotalBids.textContent = String(totalListed);

    const highestWithBids = [...tiers]
      .filter((t) => Array.isArray(t.bidders) && t.bidders.length > 0)
      .sort((a, b) => (b.amountNumeric || 0) - (a.amountNumeric || 0))[0];
    if (statHighestActive) {
      statHighestActive.textContent = highestWithBids ? highestWithBids.amount : 'No listed offers';
    }

    if (statusBanner) {
      if (config.directBuyoutSold) {
        statusBanner.hidden = false;
        statusBanner.innerHTML = '<strong>Directly Sold (₹1 Crore Buyout):</strong> Full acquisition closed. All bidding slots are now locked.';
      } else if (globalClosed) {
        statusBanner.hidden = false;
        statusBanner.innerHTML = '<strong>Bidding Closed:</strong> The acquisition window is closed and no longer accepting new bids.';
      } else {
        statusBanner.hidden = true;
      }
    }

    const openTiers = tiers.filter((t) => isTierOpen(config, t));
    if (!openTiers.some((t) => t.id === selectedTierId)) {
      selectedTierId = openTiers[0]?.id || null;
    }

    if (ladderEl) {
      ladderEl.innerHTML = tiers
        .map((tier) => {
          const isDirect = Boolean(tier.isDirectBuyout);
          const isOpen = isTierOpen(config, tier);
          const bidders = Array.isArray(tier.bidders) ? tier.bidders : [];
          const cap = capacity(tier);
          const pct = Math.min(100, Math.round((bidders.length / cap) * 100));

          const rowCls = [
            'poll-row',
            isDirect ? 'poll-row--direct' : isOpen ? 'poll-row--open' : 'poll-row--closed',
            !isOpen ? 'poll-row--unavailable' : '',
            selectedTierId === tier.id ? 'poll-row--selected' : '',
          ]
            .filter(Boolean)
            .join(' ');

          const statusCls = isDirect
            ? 'poll-status-tag--direct'
            : isOpen
            ? 'poll-status-tag--open'
            : 'poll-status-tag--closed';

          const statusLabel = isDirect
            ? config.directBuyoutSold
              ? 'SOLD · DIRECT'
              : isOpen
              ? 'DIRECT · NO BIDDING'
              : 'CLOSED'
            : isOpen
            ? 'OPEN FOR OFFERS'
            : 'CLOSED · LOCKED';

          const meterLeft = isDirect
            ? 'Full Company Buyout · No Bidding'
            : isOpen
            ? `${bidders.length} listed · Accepting offers`
            : `${bidders.length} listed ${bidders.length === 1 ? 'buyer' : 'buyers'}`;

          const available = Math.max(0, cap - bidders.length);
          const meterRight = isDirect
            ? (config.directBuyoutSold ? 'Sold' : isOpen ? 'Direct route' : 'Closed')
            : isOpen ? `${available} ${available === 1 ? 'slot' : 'slots'} available` : 'No new offers';

          const bidderChips = bidders.length
            ? bidders
                .map(
                  (b) =>
                    `<span class="poll-bidder-tag"><strong>${esc(b.name)}</strong>${
                      b.designation ? `<span>· ${esc(b.designation)}</span>` : ''
                    }</span>`
                )
                .join('')
            : `<span class="poll-empty-label">${
                isOpen
                  ? isDirect
                    ? 'Available for a direct ₹1 Crore full company acquisition, subject to verification.'
                    : 'No buyers listed yet. Register an acquisition offer.'
                  : 'Not accepting new offers.'
              }</span>`;

          const actionBtn = isOpen
            ? `<button type="button" class="poll-cta-btn ${isDirect ? 'poll-cta-btn--direct' : ''}" data-pick-slot="${esc(tier.id)}">${
                isDirect ? 'Direct Buyout ↗' : `Offer ${esc(tier.shortAmount || tier.amount)} ↗`
              }</button>`
            : `<button type="button" class="poll-cta-btn poll-cta-btn--locked" disabled>Closed / Locked</button>`;

          return `
            <div class="${rowCls}" data-tier-id="${esc(tier.id)}">
              <div class="poll-price-col">
                <span class="poll-price">${esc(tier.amount)}</span>
                <span class="poll-status-tag ${statusCls}">${statusLabel}</span>
              </div>
              <div class="poll-meter-col">
                <div class="poll-meter-meta">
                  <span>${meterLeft}</span>
                  <span>${meterRight}</span>
                </div>
                ${isOpen && !isDirect ? `<div class="poll-bar-track" aria-hidden="true"><div class="poll-bar-fill" style="width:${pct}%"></div></div>` : ''}
                <div class="poll-bidders-wrap">${bidderChips}</div>
              </div>
              <div class="poll-action-col">${actionBtn}</div>
            </div>
          `;
        })
        .join('');

      ladderEl.querySelectorAll('.poll-row--open, .poll-row--direct').forEach((row) => {
        row.addEventListener('click', (e) => {
          const id = row.getAttribute('data-tier-id');
          selectSlot(id, Boolean(e.target.closest('button')));
        });
      });
    }

    if (ticketPills) {
      if (!openTiers.length) {
        ticketPills.innerHTML = '';
        if (bidTierInput) bidTierInput.value = '';
        if (ticketKicker) ticketKicker.textContent = 'WINDOW CLOSED';
        if (ticketTitle) ticketTitle.textContent = config.directBuyoutSold ? 'Acquired (Direct ₹1 Cr)' : 'All Slots Closed';
        if (ticketSub) ticketSub.textContent = 'No acquisition tiers are currently accepting offers.';
        if (bidSubmitBtn) {
          bidSubmitBtn.disabled = true;
          bidSubmitBtn.textContent = 'Bidding Closed';
        }
      } else {
        ticketPills.innerHTML = openTiers
          .map(
            (t) =>
              `<button type="button" class="ticket-slot-pill ${t.isDirectBuyout ? 'is-direct' : ''} ${
                t.id === selectedTierId ? 'is-active' : ''
              }" data-pick-slot="${esc(t.id)}">${esc(t.shortAmount || t.amount)}${t.isDirectBuyout ? ' ★' : ''}</button>`
          )
          .join('');
        ticketPills.querySelectorAll('[data-pick-slot]').forEach((btn) => {
          btn.addEventListener('click', () => selectSlot(btn.getAttribute('data-pick-slot'), false));
        });
        if (selectedTierId) selectSlot(selectedTierId, false);
      }
    }
  }

  // Bid Ticket Submission -> Private Server-Side /api/bid
  if (bidForm) {
    let sending = false;
    bidForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (sending || !selectedTierId || !ledgerConfig) return;
      const tier = ledgerConfig.tiers.find((item) => item.id === selectedTierId);
      if (!tier || !isTierOpen(ledgerConfig, tier)) {
        renderPollBoard(ledgerConfig);
        return;
      }

      const name = (document.getElementById('bidName')?.value || '').trim();
      const designation = (document.getElementById('bidDesignation')?.value || '').trim();
      const email = (document.getElementById('bidEmail')?.value || '').trim();
      const phone = (document.getElementById('bidPhone')?.value || '').trim();
      const notes = (document.getElementById('bidNotes')?.value || '').trim();
      const website = (document.getElementById('bidWebsite')?.value || '').trim();

      if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
        bidFormStatus.hidden = false;
        bidFormStatus.textContent = 'Please enter your full name and valid email address.';
        return;
      }

      sending = true;
      bidSubmitBtn.disabled = true;
      const prevLabel = bidSubmitBtn.textContent;
      bidSubmitBtn.textContent = 'Dispatching Privately...';
      bidFormStatus.hidden = true;

      try {
        const res = await fetch('/api/bid', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ tierId: selectedTierId, name, designation, email, phone, notes, website }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) throw new Error(data.error || 'Could not dispatch your offer.');
        bidFormStatus.dataset.state = 'sent';
        bidFormStatus.textContent = data.message;
        bidFormStatus.hidden = false;
        bidForm.reset();
        bidTierInput.value = selectedTierId;
        bidSubmitBtn.textContent = 'Dispatched ✓';
      } catch (err) {
        bidFormStatus.removeAttribute('data-state');
        bidFormStatus.textContent = err.message || 'Unable to submit right now.';
        bidFormStatus.hidden = false;
        bidSubmitBtn.disabled = false;
        bidSubmitBtn.textContent = prevLabel;
      } finally {
        sending = false;
      }
    });
  }

  // =========================================================
  // FOUNDER CONTROL PANEL (Open/Close Any Slot & Add/Remove Names)
  // =========================================================
  function renderFounderEditor() {
    if (!founderBody || !draftConfig) return;

    const globalHtml = `
      <div class="founder-global-bar">
        <label class="founder-switch">
          <input type="checkbox" id="fGlobalClosed" ${draftConfig.biddingClosed ? 'checked' : ''}>
          <span>Stop All Bidding Globally</span>
        </label>
        <label class="founder-switch">
          <input type="checkbox" id="fDirectSold" ${draftConfig.directBuyoutSold ? 'checked' : ''}>
          <span>Mark ₹1 Cr Direct Buyout SOLD</span>
        </label>
      </div>
    `;

    const tiersHtml = draftConfig.tiers
      .map((tier, tIdx) => {
        const bidderRows = (tier.bidders || [])
          .map(
            (b, bIdx) => `
              <div class="founder-bidder-row">
                <span><strong>${esc(b.name)}</strong>${b.designation ? ` · ${esc(b.designation)}` : ''}</span>
                <button type="button" class="founder-remove-btn" data-remove-bidder="${tIdx}:${bIdx}">Remove</button>
              </div>
            `
          )
          .join('');

        return `
          <div class="founder-tier-box" data-ftier="${tIdx}">
            <div class="founder-tier-top">
              <strong>${esc(tier.amount)} <small style="color:#776a5f;font-weight:700;">(${esc(tier.badge)})</small></strong>
              <div class="founder-tier-controls">
                <label class="founder-switch">
                  <input type="checkbox" data-toggle-open="${tIdx}" ${tier.acceptingBids ? 'checked' : ''}>
                  <span>${tier.acceptingBids ? 'OPEN (Accepting Bids)' : 'CLOSED / STOPPED'}</span>
                </label>
                <label style="font-size:11.5px;font-weight:700;color:#5c5148;">
                  Slots:
                  <input type="number" min="1" max="50" class="founder-cap-input" data-tier-cap="${tIdx}" value="${Number(tier.slotCapacity) || 1}">
                </label>
              </div>
            </div>
            ${bidderRows || '<div style="font-size:12px;color:#7d7064;">No names listed in this slot yet.</div>'}
            <div class="founder-add-row">
              <input type="text" placeholder="Buyer Name" data-add-name="${tIdx}">
              <input type="text" placeholder="Designation (e.g. Co-Founder)" data-add-role="${tIdx}">
              <button type="button" class="founder-add-btn" data-add-btn="${tIdx}">+ Add</button>
            </div>
          </div>
        `;
      })
      .join('');

    founderBody.innerHTML = globalHtml + tiersHtml;

    founderBody.querySelector('#fGlobalClosed')?.addEventListener('change', (e) => {
      draftConfig.biddingClosed = e.target.checked;
      renderPollBoard(draftConfig);
    });
    founderBody.querySelector('#fDirectSold')?.addEventListener('change', (e) => {
      draftConfig.directBuyoutSold = e.target.checked;
      renderPollBoard(draftConfig);
    });

    founderBody.querySelectorAll('[data-toggle-open]').forEach((chk) => {
      chk.addEventListener('change', (e) => {
        const idx = Number(chk.getAttribute('data-toggle-open'));
        const open = e.target.checked;
        draftConfig.tiers[idx].acceptingBids = open;
        if (!draftConfig.tiers[idx].isDirectBuyout) {
          draftConfig.tiers[idx].status = open ? 'open' : 'filled';
        }
        renderFounderEditor();
        renderPollBoard(draftConfig);
      });
    });

    founderBody.querySelectorAll('[data-tier-cap]').forEach((inp) => {
      inp.addEventListener('change', (e) => {
        const idx = Number(inp.getAttribute('data-tier-cap'));
        draftConfig.tiers[idx].slotCapacity = Math.max(1, Math.min(50, Number(e.target.value) || 1));
        renderPollBoard(draftConfig);
      });
    });

    founderBody.querySelectorAll('[data-remove-bidder]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [tIdx, bIdx] = btn.getAttribute('data-remove-bidder').split(':').map(Number);
        draftConfig.tiers[tIdx].bidders.splice(bIdx, 1);
        renderFounderEditor();
        renderPollBoard(draftConfig);
      });
    });

    founderBody.querySelectorAll('[data-add-btn]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-add-btn'));
        const nameEl = founderBody.querySelector(`[data-add-name="${idx}"]`);
        const roleEl = founderBody.querySelector(`[data-add-role="${idx}"]`);
        const name = (nameEl?.value || '').trim();
        const designation = (roleEl?.value || '').trim();
        if (!name) return;
        draftConfig.tiers[idx].bidders.push({ name, designation });
        renderFounderEditor();
        renderPollBoard(draftConfig);
      });
    });
  }

  function openFounderDrawer() {
    if (!founderBackdrop || !ledgerConfig) return;
    draftConfig = JSON.parse(JSON.stringify(ledgerConfig));
    if (founderSaveStatus) founderSaveStatus.textContent = '';
    renderFounderEditor();
    founderBackdrop.hidden = false;
    document.body.style.overflow = 'hidden';
  }

  function closeFounderDrawer() {
    if (!founderBackdrop) return;
    founderBackdrop.hidden = true;
    document.body.style.overflow = '';
  }

  founderOpenBtns.forEach((btn) => btn.addEventListener('click', openFounderDrawer));
  if (founderCloseBtn) founderCloseBtn.addEventListener('click', closeFounderDrawer);
  if (founderBackdrop) {
    founderBackdrop.addEventListener('click', (e) => {
      if (e.target === founderBackdrop) closeFounderDrawer();
    });
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && founderBackdrop && !founderBackdrop.hidden) closeFounderDrawer();
  });

  if (founderSaveBtn) {
    founderSaveBtn.addEventListener('click', async () => {
      if (!draftConfig) return;
      founderSaveBtn.disabled = true;
      founderSaveStatus.style.color = '#5c5148';
      founderSaveStatus.textContent = 'Saving changes...';
      try {
        const res = await fetch('/api/bid-admin', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-founder-key': (founderKeyInput?.value || '').trim(),
          },
          body: JSON.stringify({ config: draftConfig }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) throw new Error(data.error || 'Could not save automatically.');
        ledgerConfig = data.config || draftConfig;
        renderPollBoard(ledgerConfig);
        founderSaveStatus.style.color = '#1f7a4c';
        founderSaveStatus.textContent = data.message || 'Saved successfully.';
      } catch (err) {
        founderSaveStatus.style.color = '#b42318';
        founderSaveStatus.textContent = err.message;
      } finally {
        founderSaveBtn.disabled = false;
      }
    });
  }

  if (founderDownloadBtn) {
    founderDownloadBtn.addEventListener('click', () => {
      if (!draftConfig) return;
      const blob = new Blob([JSON.stringify(draftConfig, null, 2) + '\n'], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'acquisition-bids.json';
      a.click();
      URL.revokeObjectURL(url);
      if (founderSaveStatus) {
        founderSaveStatus.style.color = '#1f7a4c';
        founderSaveStatus.textContent = 'Downloaded acquisition-bids.json — drop into content/ and push.';
      }
    });
  }

  fetch('content/acquisition-bids.json', { cache: 'no-store' })
    .then((r) => {
      if (!r.ok) throw new Error('Failed to load ledger');
      return r.json();
    })
    .then((cfg) => {
      renderPollBoard(cfg);
      if (new URLSearchParams(window.location.search).get('founder') === '1') {
        openFounderDrawer();
      }
    })
    .catch(() => {
      if (statusBanner) {
        statusBanner.hidden = false;
        statusBanner.textContent = 'Unable to load bidding ladder right now. Please refresh.';
      }
    });
})();
