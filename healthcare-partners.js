(() => {
  'use strict';
  const form = document.getElementById('hp-form');
  const submit = document.getElementById('hp-submit');
  const status = document.getElementById('hp-status');
  const preview = document.getElementById('hp-preview');
  const success = document.getElementById('hp-success');
  const ref = document.getElementById('hp-reference');
  if (!form || !submit || !status || !preview || !success || !ref) return;

  const price = document.getElementById('hp-price');
  const unit = document.getElementById('hp-unit');
  const ownership = document.getElementById('hp-ownership');
  const factors = { lakh: 100000n, crore: 10000000n };
  const format = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
  const founderRole = document.getElementById('hp-founder-role');
  const governance = document.getElementById('hp-governance');
  const engagement = document.getElementById('hp-engagement');
  const contactMethod = document.getElementById('hp-contact');
  const phone = document.getElementById('hp-phone');
  const phoneLabel = document.getElementById('hp-phone-label');
  const founderNote = document.getElementById('hp-founder-note');
  const founderCommitment = document.getElementById('hp-founder-commitment');
  const paymentStructure = document.getElementById('hp-payment');
  const paymentHelp = document.getElementById('hp-payment-help');
  const initialWrap = document.getElementById('hp-initial-wrap');
  const settlementWrap = document.getElementById('hp-settlement-wrap');
  const initialPayment = document.getElementById('hp-initial-payment');
  const settlement = document.getElementById('hp-settlement');
  const stagedStructures = new Set(['Staged payments / milestones', 'Combination of upfront and deferred consideration']);
  const independentRoles = new Set(['Time-limited handover, then independent management', 'Fully independent management; no ongoing founder role']);
  const initialLabel = submit.innerHTML;
  let submitting = false;
  let complete = false;

  function updatePreview() {
    price.min = unit.value === 'crore' ? '0.01' : '1';
    price.step = 'any';
    price.setCustomValidity('');
    let total = null;
    if (price.value) {
      if (!Object.hasOwn(factors, unit.value) || !/^(?:\d{1,12}(?:\.\d{1,7})?|\.\d{1,7})$/.test(price.value)) {
        price.setCustomValidity('Enter an offer in lakhs or crores using a valid decimal number.');
      } else {
        const [whole, fraction = ''] = price.value.split('.');
        const scale = 10n ** BigInt(fraction.length);
        const scaled = (BigInt(whole || '0') * scale + BigInt(fraction || '0')) * factors[unit.value];
        if (scaled % scale !== 0n || scaled / scale > BigInt(Number.MAX_SAFE_INTEGER)) {
          price.setCustomValidity('Enter a purchase consideration that converts to a valid whole-number amount.');
        } else if (scaled / scale < 100000n) {
          price.setCustomValidity('The minimum acquisition offer is ₹1 lakh.');
        } else {
          total = Number(scaled / scale);
        }
      }
    }
    const valid = total !== null && price.validity.valid;
    preview.hidden = !valid;
    preview.textContent = valid ? format.format(total) + (ownership.value && ownership.validity.valid ? ' for ' + Number(ownership.value) + '% ownership' : ' total acquisition offer') : '';
  }

  function updatePaymentFields() {
    const staged = stagedStructures.has(paymentStructure.value);
    initialWrap.hidden = !staged;
    settlementWrap.hidden = !staged;
    initialPayment.disabled = !staged;
    settlement.disabled = !staged;
    settlement.required = staged;
    if (!staged) {
      initialPayment.value = '';
      settlement.value = '';
    }
    paymentHelp.textContent = staged
      ? 'When could you make the initial agreed payment after acceptance? Specify the intended full settlement timeline below.'
      : paymentStructure.value === 'Single payment at closing'
      ? 'When could you make the full purchase payment after acceptance? Payment remains subject to the agreed transaction formalities.'
      : 'Indicative payment timing after acceptance. Payment remains subject to the agreed transaction formalities.';
  }

  for (const field of [price, unit, ownership]) {
    field.addEventListener('input', updatePreview);
    field.addEventListener('change', updatePreview);
  }
  function updateFounderFields() {
    const independent = independentRoles.has(founderRole.value);
    if (independent) {
      governance.value = 'Acquirer retains final decision-making authority';
      engagement.value = 'Not applicable — independent management';
      founderCommitment.value = 'No ongoing commitment';
    } else if (governance.disabled || engagement.disabled || founderCommitment.disabled) {
      governance.value = '';
      engagement.value = '';
      founderCommitment.value = '';
    }
    governance.disabled = independent;
    engagement.disabled = independent;
    founderCommitment.disabled = independent;
    founderNote.hidden = !independent;
  }
  function updateContact() {
    phone.required = contactMethod.value === 'Phone / WhatsApp';
    phoneLabel.textContent = 'Phone / WhatsApp' + (phone.required ? ' *' : '');
  }
  founderRole.addEventListener('change', updateFounderFields);
  paymentStructure.addEventListener('change', updatePaymentFields);
  contactMethod.addEventListener('change', updateContact);
  updateFounderFields();
  updatePaymentFields();
  updateContact();
  updatePreview();
  submit.disabled = false;

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submitting || complete || !form.reportValidity()) return;
    status.hidden = true;
    status.textContent = '';
    const data = Object.fromEntries(new FormData(form));
    data.consent = document.getElementById('hp-consent').checked;
    // Include consistent independent-management values even when their selects are disabled.
    if (independentRoles.has(founderRole.value)) {
      data.governance = governance.value;
      data.founderEngagement = engagement.value;
      data.founderCommitment = founderCommitment.value;
    }
    submitting = true;
    submit.disabled = true;
    submit.textContent = 'Submitting proposal…';
    form.setAttribute('aria-busy', 'true');

    try {
      const response = await fetch('/api/healthcare-partners', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(data),
        cache: 'no-store',
        signal: typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(30000) : undefined
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.ok || !result.referenceId) {
        throw new Error(result?.error || 'The proposal could not be submitted. Please try again.');
      }
      complete = true;
      ref.textContent = result.referenceId;
      form.reset();
      form.hidden = true;
      success.hidden = false;
      success.focus();
    } catch (error) {
      status.textContent = error.name === 'TimeoutError' || error.name === 'AbortError'
        ? 'The submission timed out and delivery could not be confirmed. Please try again or contact the person who shared this form.'
        : error.message || 'We could not submit your proposal. Please check your connection and retry.';
      status.hidden = false;
    } finally {
      submitting = false;
      form.removeAttribute('aria-busy');
      if (!complete) {
        submit.disabled = false;
        submit.innerHTML = initialLabel;
      }
    }
  });
})();
