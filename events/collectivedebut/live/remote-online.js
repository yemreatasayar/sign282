'use strict';

const room = location.hash.slice(1);
const status = document.getElementById('status');
const controls = document.getElementById('controls');
const stage = document.querySelector('[data-setting="version"]');
const color = document.querySelector('[data-setting="color"]');
const storm = color.querySelector('[value="storm"]');
let socket;
let reconnectTimer;
let adjusting = false;

function updateModes() {
  document.getElementById('remote-color').hidden = stage.value === 'v4';
  document.getElementById('tv-controls').hidden = stage.value !== 'v4';
  const available = stage.value === 'v3';
  if (available && !storm.isConnected) color.add(storm, color.options[2]);
  if (!available && storm.isConnected) storm.remove();
  storm.hidden = storm.disabled = false;
  if (!available && color.value === 'storm') color.value = 'auto';
}

function send(settings) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(settings));
}

function connect() {
  socket = new WebSocket('wss://sign282-phone-remote.highlevelsocial.workers.dev/room/' + room);
  socket.onopen = () => {
    controls.disabled = false;
    status.textContent = 'Connected to Sign282';
  };
  socket.onmessage = event => {
    let current;
    try { current = JSON.parse(event.data); } catch { return; }
    if (current.version) stage.value = current.version;
    updateModes();
    for (const input of document.querySelectorAll('[data-setting]')) {
      if (input.dataset.setting in current && !(adjusting && input.type === 'range')) {
        if (input.type === 'checkbox') input.checked = current[input.dataset.setting];
        else input.value = current[input.dataset.setting];
      }
    }
  };
  socket.onclose = event => {
    controls.disabled = true;
    if (event.code === 4001) {
      status.textContent = 'Session ended. Scan a new QR code to reconnect.';
      return;
    }
    status.textContent = 'Connection lost. Reconnecting…';
    reconnectTimer = setTimeout(connect, 2000);
  };
}

for (const input of document.querySelectorAll('[data-setting]')) {
  input.addEventListener('change', () => {
    if (input === stage) {
      const previousColor = color.value;
      updateModes();
      send(previousColor !== color.value ? {version:stage.value, color:color.value} : {version:stage.value});
    } else send({[input.dataset.setting]: input.type === 'checkbox' ? input.checked : input.value});
  });
}
for (const button of document.querySelectorAll('[data-blackout]')) {
  button.onclick = () => send({blackout:button.dataset.blackout === 'true'});
}
controls.addEventListener('pointerdown', event => {
  if (event.target.type === 'range') adjusting = true;
});
window.addEventListener('pointerup', () => { adjusting = false; });
window.addEventListener('pointercancel', () => { adjusting = false; });
updateModes();
if (/^[A-Za-z0-9_-]{32,64}$/.test(room)) connect();
else status.textContent = 'Open this panel using the QR code on the computer.';
window.addEventListener('pagehide', () => {
  clearTimeout(reconnectTimer);
  socket?.close();
}, {once:true});
