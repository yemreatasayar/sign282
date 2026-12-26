'use strict';

const output = document.getElementById('output');
const relay = new URLSearchParams(location.search).get('relay') === '1';
const channel = relay ? null : new BroadcastChannel('sign282-stage');
const events = relay ? new EventSource('/projection/events') : null;
let renderer = null;
let latest = null;
let lastFrame = 0;
let connected = false;
let rendererError = false;
const title = document.title;

function receive(data) {
  if (data.type !== 'frame') return;
  latest = data;
  lastFrame = performance.now();
}

if (channel) {
  channel.onmessage = ({data}) => receive(data);
}
if (events) {
  events.addEventListener('frame', event => {
    try {
      receive(JSON.parse(event.data));
    } catch (error) {
      console.error(error);
    }
  });
  events.onopen = () => { connected = true; };
  events.onerror = () => { connected = false; };
}

function draw() {
  if (renderer) {
    // Relay output goes dark if the controller or its local server stops sending frames.
    const stale = relay && (!connected || performance.now() - lastFrame > 3500);
    if (!latest || stale) renderer.draw(null, null, null, true);
    else renderer.draw(latest.strengths, latest.hues, latest.motion, latest.blackout, latest.flow);
    const nextTitle = latest && !stale ? title : title + ' · Waiting for signal';
    if (document.title !== nextTitle) document.title = nextTitle;
  } else if (rendererError) {
    document.title = title + ' · WebGL unavailable';
  }
  requestAnimationFrame(draw);
}

function initialize() {
  createStageRenderer(output).then(stage => {
    renderer = stage;
    channel?.postMessage({type:'ready'});
  }).catch(error => {
    rendererError = true;
    console.error(error);
  });
}

output.addEventListener('webglcontextlost', event => {
  event.preventDefault();
  renderer = null;
});
output.addEventListener('webglcontextrestored', initialize);

async function fullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await output.requestFullscreen();
  } catch (error) {
    console.error(error);
  }
}

output.addEventListener('dblclick', fullscreen);
document.addEventListener('keydown', event => {
  if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.key.toLowerCase() === 'f') fullscreen();
  if (event.key.toLowerCase() === 'b') {
    if (relay) fetch('/projection/blackout', {method:'POST'}).catch(error => console.error(error));
    else channel.postMessage({type:'blackout'});
  }
});
window.addEventListener('pagehide', () => {
  channel?.postMessage({type:'closed'});
  channel?.close();
  events?.close();
});

initialize();
requestAnimationFrame(draw);
