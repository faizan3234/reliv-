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
  const factors = { rupee: 1, lakh: 100000, crore: 10000000 };
  const format = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
  const founderRole = document.getElementById('hp-founder-role');
  const governance = document.getElementById('hp-governance');
  const engagement = document.getElementById('hp-engagement');
  const contactMethod = document.getElementById('hp-contact');
  const phone = document.getElementById('hp-phone');
  const phoneLabel = document.getElementById('hp-phone-label');
  const founderNote = document.getElementById('hp-founder-note');
  const independentRoles = new Set(['Time-limited handover, then independent management', 'Fully independent management; no ongoing founder role']);
  const initialLabel = submit.innerHTML;
  let submitting = false;
  let complete = false;

  function updatePreview() {
    price.step = unit.value === 'rupee' ? '1' : '0.01';
    price.min = unit.value === 'rupee' ? '1' : '0.01';
    const value = Number(price.value) * factors[unit.value];
    const percent = Number(ownership.value);
    const total = Math.round(value);
    const valid = price.value && Number.isSafeInteger(total) && total > 0 && Math.abs(value - total) < 0.000001 && price.validity.valid;
    preview.hidden = !valid;
    preview.textContent = valid ? format.format(total) + (ownership.value && ownership.validity.valid ? ' for ' + percent + '% ownership' : ' total purchase price') : '';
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
    } else if (governance.disabled || engagement.disabled) {
      governance.value = '';
      engagement.value = '';
    }
    governance.disabled = independent;
    engagement.disabled = independent;
    founderNote.hidden = !independent;
  }
  function updateContact() {
    phone.required = contactMethod.value === 'Phone / WhatsApp';
    phoneLabel.textContent = 'Phone / WhatsApp' + (phone.required ? ' *' : '');
  }
  founderRole.addEventListener('change', updateFounderFields);
  contactMethod.addEventListener('change', updateContact);
  updateFounderFields();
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
