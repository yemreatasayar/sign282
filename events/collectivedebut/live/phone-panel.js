'use strict';

function enablePhoneRemote() {
  const endpoint = 'wss://sign282-phone-remote.highlevelsocial.workers.dev/room/';
  const dialog = $('phone-dialog');
  const trigger = $('pair-phone');
  const qr = $('phone-qr');
  const copy = $('copy-phone');
  const revoke = $('revoke-phone');
  const status = $('phone-status');
  let socket;
  let pairingUrl;
  let room;
  let reconnectTimer;
  let paired = false;

  function settings() {
    const version = $('version').value;
    const color = $('color').value;
    const tv = Object.fromEntries(['tv-motion','tv-distortion','tv-noise','tv-bloom','tv-color-cadence','tv-reduced-flash'].map(key => {
      const input = $(key);
      return [key, input.type === 'checkbox' ? input.checked : input.value];
    }));
    return {version, color: version !== 'v3' && color === 'storm' ? 'auto' : color,
      brightness: $('brightness').value, sensitivity: $('sensitivity').value, blackout, ...tv};
  }

  function send() {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(settings()));
  }

  function connect() {
    if (!paired) return;
    socket = new WebSocket(endpoint + room);
    socket.onopen = () => {
      send();
      status.textContent = 'Scan the QR code with your phone.';
    };
    socket.onmessage = event => {
      let data;
      try { data = JSON.parse(event.data); } catch { return; }
      for (const key of ['version','color','brightness','sensitivity','blackout','tv-motion','tv-distortion','tv-noise','tv-bloom','tv-color-cadence','tv-reduced-flash']) {
        if (!(key in data)) continue;
        if (key === 'blackout') {
          if (blackout !== data[key]) toggleBlackout();
        } else {
          const input = $(key);
          const property = input.type === 'checkbox' ? 'checked' : 'value';
          if (input[property] === data[key]) continue;
          input[property] = data[key];
          input.dispatchEvent(new Event('input'));
        }
      }
    };
    socket.onclose = () => {
      if (!paired) return;
      status.textContent = 'Reconnecting…';
      reconnectTimer = setTimeout(connect, 2000);
    };
  }

  for (const key of ['version','color','brightness','sensitivity','tv-motion','tv-distortion','tv-noise','tv-bloom','tv-color-cadence','tv-reduced-flash']) {
    $(key).addEventListener('change', event => {
      if (paired && event.isTrusted) send();
    });
  }

  trigger.hidden = false;
  trigger.onclick = () => {
    dialog.showModal();
    if (paired) return;
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    room = btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
    pairingUrl = new URL('remote.html', location.href).href.split('#')[0] + '#' + room;
    const code = qrcode(0, 'M');
    code.addData(pairingUrl);
    code.make();
    qr.src = code.createDataURL(5, 0);
    qr.hidden = copy.hidden = revoke.hidden = false;
    copy.textContent = 'Copy link';
    paired = true;
    status.textContent = 'Connecting…';
    connect();
  };
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(pairingUrl);
      copy.textContent = 'Copied ✓';
    } catch { status.textContent = 'Could not copy the link. Try again.'; }
  };
  revoke.onclick = () => {
    paired = false;
    clearTimeout(reconnectTimer);
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({disconnect:true}));
    socket?.close();
    qr.hidden = copy.hidden = revoke.hidden = true;
    pairingUrl = room = undefined;
    dialog.close();
  };
  window.addEventListener('pagehide', () => {
    paired = false;
    clearTimeout(reconnectTimer);
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({disconnect:true}));
    socket?.close();
  }, {once:true});
}
