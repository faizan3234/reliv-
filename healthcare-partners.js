(() => {
  'use strict';
  const form = document.getElementById('hp-form');
  const submit = document.getElementById('hp-submit');
  const status = document.getElementById('hp-status');
  const preview = document.getElementById('hp-preview');
  const success = document.getElementById('hp-success');
  const ref = document.getElementById('hp-reference');
  const successMessage = document.getElementById('hp-success-message');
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
  const phoneRequired = document.getElementById('hp-phone-required');
  const summary = document.getElementById('hp-validation-summary');
  const saveCopy = document.getElementById('hp-save-copy');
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
  let attempted = false;
  let serverFieldError = null;
  form.noValidate = true;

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
    phoneRequired.hidden = !phone.required;
  }
  founderRole.addEventListener('change', updateFounderFields);
  paymentStructure.addEventListener('change', updatePaymentFields);
  contactMethod.addEventListener('change', updateContact);
  updateFounderFields();
  updatePaymentFields();
  updateContact();
  updatePreview();
  submit.disabled = false;


  function fieldLabel(control) {
    if (control.name === 'consent') return 'Contact consent';
    return (control.labels?.[0]?.textContent || control.name).replace(/\s*\*\s*$/, '').trim();
  }
  function validateControls() {
    updatePreview();
    const controls = Array.from(form.elements).filter(control => control.willValidate && control.name && control.name !== 'fax');
    for (const control of controls) {
      if (control === price) continue; // The purchase price has its own exact INR calculation.
      control.setCustomValidity('');
      if (control.required && control.type !== 'checkbox' && !control.value.trim()) {
        control.setCustomValidity('This field is required.');
      }
      if (control.name === 'email' && control.value.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(control.value.trim())) {
        control.setCustomValidity('Enter a valid email address.');
      }
      if (control === phone && phone.value.trim() && (!/^[+\d\s().-]+$/.test(phone.value.trim()) || phone.value.replace(/\D/g, '').length < 7 || phone.value.replace(/\D/g, '').length > 15)) {
        control.setCustomValidity('Enter a valid phone number, including the country code if applicable.');
      }
    }
    if (!independentRoles.has(founderRole.value) && founderRole.value && founderRole.value !== 'Open to discussion') {
      if (engagement.value === 'Not applicable — independent management') engagement.setCustomValidity('Choose an ongoing founder engagement consistent with the preferred founder role, or leave this optional answer blank.');
      if (founderCommitment.value === 'No ongoing commitment') founderCommitment.setCustomValidity('Choose a time commitment consistent with the preferred founder role, or leave this optional answer blank.');
    }
    if (serverFieldError) {
      const field = controls.find(control => control.name === serverFieldError.field);
      if (field) field.setCustomValidity(serverFieldError.message);
    }
    return controls.filter(control => !control.validity.valid);
  }
  function errorMessage(control) {
    if (control.validity.valueMissing) return control.type === 'checkbox' ? 'Please confirm before submitting.' : 'This field is required.';
    return control.validationMessage || 'Please check this answer.';
  }
  function showValidation(focusFirst = false) {
    const invalid = validateControls();
    for (const control of Array.from(form.elements)) {
      if (!control.id || !control.name || control.name === 'fax') continue;
      const id = control.id + '-error';
      let message = document.getElementById(id);
      const isInvalid = invalid.includes(control);
      const describedBy = (control.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean).filter(value => value !== id);
      if (isInvalid) {
        control.setAttribute('aria-invalid', 'true');
        if (!message) {
          message = document.createElement('p');
          message.id = id;
          message.className = 'hp-field-error';
          const wrapper = control.closest('.hp-field');
          if (wrapper) wrapper.append(message);
          else control.closest('.hp-consent')?.insertAdjacentElement('afterend', message);
        }
        message.textContent = errorMessage(control);
        describedBy.push(id);
      } else {
        control.removeAttribute('aria-invalid');
        message?.remove();
      }
      if (describedBy.length) control.setAttribute('aria-describedby', describedBy.join(' '));
      else control.removeAttribute('aria-describedby');
    }
    summary.replaceChildren();
    summary.hidden = invalid.length === 0;
    if (invalid.length) {
      const title = document.createElement('strong');
      title.textContent = 'Please complete or correct ' + invalid.length + (invalid.length === 1 ? ' field:' : ' fields:');
      const list = document.createElement('ul');
      for (const control of invalid) {
        const item = document.createElement('li');
        const link = document.createElement('a');
        link.href = '#' + control.id;
        link.textContent = fieldLabel(control) + ' — ' + errorMessage(control);
        link.addEventListener('click', event => { event.preventDefault(); control.focus(); control.scrollIntoView({ block: 'center' }); });
        item.append(link);
        list.append(item);
      }
      summary.append(title, list);
      if (focusFirst) {
        invalid[0].focus();
        invalid[0].scrollIntoView({ block: 'center' });
      }
    }
    return invalid.length === 0;
  }
  function refreshValidation(event) {
    if (serverFieldError && event.target?.name === serverFieldError.field) serverFieldError = null;
    if (attempted) showValidation();
  }
  form.addEventListener('input', refreshValidation);
  form.addEventListener('change', refreshValidation);
  saveCopy.addEventListener('click', () => {
    const lines = ['Reliv Medicare — acquisition proposal (personal copy, not a submitted receipt)', ''];
    for (const control of Array.from(form.elements)) {
      if (!control.name || control.name === 'fax' || control.disabled) continue;
      const value = control.type === 'checkbox' ? (control.checked ? 'Confirmed' : 'Not confirmed') : control.value;
      if (value) lines.push(fieldLabel(control) + ': ' + value);
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url; link.download = 'reliv-acquisition-proposal.txt'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submitting || complete) return;
    attempted = true;
    serverFieldError = null;
    status.hidden = true;
    status.textContent = '';
    if (!showValidation(true)) return;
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
        signal: typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(45000) : undefined
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.ok || !result.referenceId) {
        if (response.status === 400 && result?.field) {
          serverFieldError = { field: result.field, message: result.error };
          showValidation(true);
          return;
        }
        throw new Error(result?.error || 'The proposal could not be submitted. Please try again.');
      }
      complete = true;
      if (successMessage) successMessage.textContent = result.emailStatus === 'pending'
        ? 'Your proposal has been securely saved for the acquisition desk. Email notification is pending; there is no need to submit again. Please retain your reference.'
        : 'Your proposal has been accepted for delivery to the Reliv acquisition desk. The founders may contact you using the details provided.';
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
      saveCopy.hidden = false;
      status.focus();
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
