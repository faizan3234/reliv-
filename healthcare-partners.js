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
  updatePreview();
  submit.disabled = false;

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submitting || complete || !form.reportValidity()) return;
    status.hidden = true;
    status.textContent = '';
    const data = Object.fromEntries(new FormData(form));
    data.consent = document.getElementById('hp-consent').checked;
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
        ? 'The submission timed out and delivery could not be confirmed. Please contact Reliv or try again.'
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
