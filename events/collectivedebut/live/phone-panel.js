'use strict';

function enablePhoneRemote(base = location.origin) {
  const remoteUrl = path => new URL('/remote/' + path, base);
  const request = (path, options) => fetch(remoteUrl(path), {targetAddressSpace:'loopback', ...options});
  let events;
  const dialog = $('phone-dialog');
  const trigger = $('pair-phone');
  const qr = $('phone-qr');
  const link = $('phone-link');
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
      link.href = url;
      link.textContent = url;
      link.hidden = false;
      revoke.hidden = false;
      paired = true;
      if (!events) {
        events = new EventSource(remoteUrl('events'));
        events.addEventListener('control', applyControls);
      }
      status.textContent = image ? 'Scan the QR code on the same Wi-Fi.' : 'Open the link on your phone on the same Wi-Fi.';
    } catch {
      status.textContent = base === location.origin ? 'Could not pair. Check the Mac’s Wi-Fi and try again.'
        : 'Start the local Sign282 server with --remote and allow Chrome to connect to this device.';
    }
  };
  revoke.onclick = async () => {
    try {
      const response = await request('revoke', {method:'POST'});
      if (!response.ok) throw Error();
      qr.hidden = link.hidden = revoke.hidden = true;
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

