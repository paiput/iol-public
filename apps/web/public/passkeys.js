async function submitCredential(path, data) {
  const result = await fetch('/passkeys/' + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  });
  const body = await result.json();
  if (!result.ok) throw new Error(body.message || 'No pudimos verificar tu dispositivo.');
  return body;
}

if (window.isSecureContext && window.PublicKeyCredential?.parseCreationOptionsFromJSON &&
    PublicKeyCredential.parseRequestOptionsFromJSON && PublicKeyCredential.prototype.toJSON) {
  for (const form of document.querySelectorAll('[data-passkey]')) {
    form.hidden = false;
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const button = form.querySelector('button');
      if (button.disabled) return;
      const profileName = document.querySelector('#email-access')?.elements.namedItem('name');
      if (profileName && !profileName.reportValidity()) return;
      button.disabled = true;
      const status = form.querySelector('[role=status]');
      status.textContent = 'Confirmá el acceso en tu dispositivo.';
      try {
        const intent = form.dataset.passkey;
        const options = await submitCredential('options', {
          intent, name: profileName?.value, invite: form.dataset.invite || undefined,
        });
        const credential = intent === 'register'
          ? await navigator.credentials.create({publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(options)})
          : await navigator.credentials.get({publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(options)});
        if (!credential) throw new Error('Tu dispositivo no pudo confirmar el acceso.');
        const { next } = await submitCredential('verify', credential.toJSON());
        location.assign(next);
      } catch (error) {
        status.textContent = error instanceof DOMException
          ? 'No se completó el acceso con tu dispositivo. Podés volver a intentar o usar correo y contraseña.'
          : error.message;
        button.disabled = false;
      }
    });
  }
}
