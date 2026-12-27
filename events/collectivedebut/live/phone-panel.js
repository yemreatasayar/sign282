'use strict';

function enablePhoneRemote(base = location.origin) {
  const remoteUrl = path => new URL('/remote/' + path, base);
  const request = (path, options) => fetch(remoteUrl(path), {targetAddressSpace:'loopback', ...options});
  let events;
  const dialog = $('phone-dialog');
  const trigger = $('pair-phone');
  const qr = $('phone-qr');
  const copy = $('copy-phone');
  let pairingUrl;
  const revoke = $('revoke-phone');
  const status = $('phone-status');
  const applied = {};
  let paired = false;

  function applyControls(event) {
    if (!paired) return;
    for (const [key, [revision, value]] of Object.entries(JSON.parse(event.data))) {
      if (revision <= (applied[key] ?? 0)) continue;
      applied[key] = revision;
      if (key === 'blackout') {
        if (blackout !== value) toggleBlackout();
      } else {
        const input = $(key);
        input.value = value;
        input.dispatchEvent(new Event('input'));
      }
    }
  }

  for (const key of ['version', 'color', 'brightness', 'sensitivity']) {
    $(key).addEventListener('change', event => {
      if (!paired || !event.isTrusted) return;
      const settings = {version: $('version').value, color: $('color').value,
        brightness: $('brightness').value, sensitivity: $('sensitivity').value};
      if (settings.version !== 'v3' && settings.color === 'storm') settings.color = 'auto';
      request('sync', {method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify(settings)}).catch(() => {});
    });
  }

  trigger.hidden = false;
  trigger.onclick = async () => {
    dialog.showModal();
    if (paired) return;
    status.textContent = 'Preparing pairing link…';
    try {
      const response = await request('pair', {
        method: 'POST',
        headers: {'Content-Type':'application/json'},
        body: JSON.stringify({version:$('version').value, color:$('color').value,
          brightness:$('brightness').value, sensitivity:$('sensitivity').value, blackout})
      });
      if (!response.ok) throw Error();
      const {url, qr: image, revision} = await response.json();
      for (const key of ['version','color','brightness','sensitivity','blackout']) applied[key] = revision;
      if (image) qr.src = 'data:image/png;base64,' + image;
      qr.hidden = !image;
      pairingUrl = url;
      copy.hidden = false;
      copy.textContent = 'Copy link';
      revoke.hidden = false;
      paired = true;
      if (!events) {
        events = new EventSource(remoteUrl('events'));
        events.addEventListener('control', applyControls);
      }
      status.textContent = image ? 'Scan the QR code on the same Wi-Fi.' : 'Copy the link and open it on your phone on the same Wi-Fi.';
    } catch {
      status.textContent = base === location.origin ? 'Could not pair. Check the Mac’s Wi-Fi and try again.'
        : 'Start the local Sign282 server with --remote and allow Chrome to connect to this device.';
    }
  };
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(pairingUrl);
      copy.textContent = 'Copied ✓';
    } catch {
      status.textContent = 'Could not copy the link. Check clipboard permissions and try again.';
    }
  };
  revoke.onclick = async () => {
    try {
      const response = await request('revoke', {method:'POST'});
      if (!response.ok) throw Error();
      qr.hidden = copy.hidden = revoke.hidden = true;
      pairingUrl = undefined;
      paired = false;
      dialog.close();
    } catch {
      status.textContent = 'Could not disconnect the phone. Try again.';
    }
  };
  window.addEventListener('pagehide', () => {
    events?.close();
    if (paired) request('revoke', {method:'POST',keepalive:true}).catch(() => {});
  }, {once:true});
}

