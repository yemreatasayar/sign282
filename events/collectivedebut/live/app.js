'use strict';
// Five independently rendered fluorescent sources. WebGL composites physical lighting in scene-linear space.
const $=id=>document.getElementById(id);
const canvas=$('stage'), status=$('status'), device=$('device'), inputButton=$('input');
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const PALETTE=['#ff2c2c','#ce20e8','#00f0ff','#2dfa1d','#ff943e'];
const linear=c=>c<=0.04045?c/12.92:Math.pow((c+0.055)/1.055,2.4);
const rgb=h=>[1,3,5].map(i=>linear(parseInt(h.slice(i,i+2),16)/255));
const colors=PALETTE.map(rgb);
const white = [1, 1, 1];
const PATTERNS=[
 [1,1,1,1,1],[1,.035,.035,.035,1],[.06,.78,1,.78,.06],[1,1,.04,1,1],
 [1,.15,.035,.15,1],[.035,1,.75,1,.035],[1,1,1,.04,.04],[.04,.04,1,1,1],
 [1,.04,1,.04,1],[.04,1,.04,1,.04],[.04,.08,1,.08,.04],[1,1,1,1,1],
 [1,1,.06,.04,.04],[.04,1,1,1,.04],[.04,.04,.06,1,1],[1,1,1,1,1]
];
let renderer, ready=false;
const panel = $('panel');
const computerButton = $('computer');
const spectrum = new LightSpectrum();
const autoColor = new LightColor(colors);
const levels = new Float32Array(5);
const strengths = new Float32Array(5);
const hues = new Float32Array(15);
const flow = new Float32Array(20);
let capture = null;
let pendingCapture = null;
let sourceMode = 'idle';
let beat = -1;
let lastBeat = -Infinity;
let lastFrame = performance.now() / 1000;

const percussion = new LightPercussion();
let signalSilent = true;
let hidden = false;
let blackout = false;
let clipUntil = -Infinity;
let sensitivity = Number($('sensitivity').value);
let brightness = Number($('brightness').value);

function message(s,err=false){status.textContent=s;status.classList.toggle('error',err);}
async function initStage() {
  renderer = await createStageRenderer(canvas);
  ready = true;
  inputButton.disabled = false;
  computerButton.disabled = !navigator.mediaDevices?.getDisplayMedia;
  message('Ready · choose an audio source');
  requestAnimationFrame(frame);
}

function resetRhythm() {
  spectrum.reset();
  autoColor.reset();
  beat = -1;
  lastBeat = -Infinity;
  percussion.reset();
  signalSilent = true;
  clipUntil = -Infinity;
  $('db').textContent = '— dBFS';
  $('level').style.width = '0%';
  $('bpm').textContent = '— BPM';
  $('confidence').textContent = '— lock';
  $('clip').hidden = true;
}

function advanceBeat(time, steps, freshPhrase = false) {
  beat = freshPhrase ? 0 : beat + steps;
  lastBeat = time;
  signalSilent = false;
}

function handleAudio(active, data) {
  if (capture !== active) return;
  const now = performance.now() / 1000;
  if (data.type === 'spectrum') {
    spectrum.update(data.bands);
    return;
  }
  const time = now - Math.max(0, active.context.currentTime - data.time);
  if (data.type === 'kick') {
    advanceBeat(time, data.steps, data.freshPhrase);
    return;
  }
  if (data.type === 'accent') {
    percussion.hit(data.band, time, beat);
    return;
  }
  if (data.type !== 'meter') return;
  signalSilent = data.silent;
  const db = 20 * Math.log10(Math.max(data.rms, 1e-8));
  $('db').textContent = db < -80 ? '−∞ dBFS' : Math.round(db) + ' dBFS';
  $('level').style.width = clamp((db + 65) / 65 * 100, 0, 100) + '%';
  $('bpm').textContent = data.bpm ? data.bpm + ' BPM' : '— BPM';
  $('confidence').textContent = data.bpm ? Math.round(data.confidence * 100) + '% lock' : '— lock';
  if (data.clipped) clipUntil = now + 1.2;
  $('clip').hidden = now >= clipUntil;
}

function updateStageControls() {
  const tv = $('version').value === 'v4';
  $('tv-controls').hidden = !tv;
  $('color').hidden = tv;
}
$('version').addEventListener('input', updateStageControls);
updateStageControls();

const idleFronts = new Float32Array(20);

function frame(ms, schedule = true) {
  const now = ms / 1000;
  const dt = clamp(now - lastFrame, 0, 0.1);
  lastFrame = now;
  const mode = $('mode').value;
  const age = Math.max(0, now - lastBeat);
  const active = beat >= 0 && sourceMode !== 'idle' && !signalSilent;
  const hold = active ? clamp((1.30 - age) / 0.40, 0, 1) : 0;
  const movementMix = clamp((sensitivity - 0.5) / 1.5, 0, 1);
  const version = $('version').value;
  const stormOption = $('color').querySelector('[value="storm"]');
  const stormAvailable = version === 'v3';
  if (stormOption.disabled === stormAvailable) {
    stormOption.hidden = stormOption.disabled = !stormAvailable;
    if (!stormAvailable && $('color').value === 'storm') $('color').value = 'auto';
  }
  const stormMode = stormAvailable && $('color').value === 'storm';
  const color = stormMode ? 'auto' : $('color').value;
  const pattern = PATTERNS[Math.max(0, beat) % PATTERNS.length];

  const audible = sourceMode !== 'idle' && !signalSilent;
  const motion = spectrum.step({dt, sensitivity, active:audible});
  autoColor.step(spectrum.input, dt, now, lastBeat, audible);
  const whiteAccent = color === 'auto' ? autoColor.white : 0;
  const storm = stormMode ? 1 : 0;
  const counterflow = color === 'flow' && audible;
  const idlePreview = sourceMode === 'idle' && version !== 'v4';
  for (let i = 0; i < 5; i++) {
    if (idlePreview) {
      const breathing = .5+.5*Math.sin(now*.72+i*1.41);
      const drift = .5+.5*Math.sin(now*.39+i*2.15);
      const front = 4*i;
      idleFronts[front] = .11+.16*breathing+.07*drift;
      idleFronts[front+2] = .82;
      strengths[i] = Math.min(.25, (.14+.085*breathing)*brightness);
      const tint = color === 'auto' ? colors[version === 'v2' ? 0 : 2]
        : color === 'flow' ? colors[i]
        : color === 'white' ? white : colors[Number(color)];
      hues.set(tint,3*i);
      continue;
    }
    const edge = i === 0 || i === 4;
    const bass = spectrum.energy[0];
    const weight = [0.12, 0.72, 1, 0.72, 0.12][i];
    const detail = audible ? percussion.apply(i, now, lastBeat, beat, movementMix, mode, motion) : 0;
    const barShape = 0.63 + 0.37 * pattern[i];
    const bed = audible ? bass ** 1.65 * weight * barShape : 0;
    const tail = audible && !edge ? (1 - hold) * 0.08 * bass * weight : 0;
    const value = counterflow
      ? flowTube(i, age, beat, movementMix, mode, spectrum.energy, detail, autoColor.white, flow, hues, colors)
      : (bed + detail + tail) * (1 - whiteAccent) + 1.08 * whiteAccent;
    const response = value > levels[i] ? 0.026 - 0.015 * movementMix : 0.105 - 0.054 * movementMix;
    const speed = 1 - Math.exp(-dt / response);
    levels[i] += (value - levels[i]) * speed;
    strengths[i] = clamp(levels[i] * brightness, 0, 1.65);
    if (color === 'auto') {
      for (let channel = 0; channel < 3; channel++) {
        hues[i * 3 + channel] = autoColor.tint[channel] * (1 - whiteAccent) + whiteAccent;
      }
    } else if (color !== 'flow') {
      hues.set(color === 'white' ? white : colors[Number(color)], i * 3);
    }
  }

  const tv = version === 'v4' ? distortedTVFrame(now, dt, lastBeat, beat, spectrum.energy, sensitivity, audible, capture?.waveform) : undefined;
  const fronts = idlePreview ? idleFronts : color === 'flow' ? flow : null;
  if (ready && !document.hidden) renderer.draw(strengths, hues, motion, blackout, fronts, version, storm, tv);
  if (schedule) requestAnimationFrame(frame);
}

let deviceRefresh = 0;

async function refreshDevices() {
  if (!navigator.mediaDevices?.enumerateDevices) return;
  const request = ++deviceRefresh;
  const list = (await navigator.mediaDevices.enumerateDevices()).filter(item => item.kind === 'audioinput');
  if (request !== deviceRefresh) return;
  const before = device.value;
  device.replaceChildren(new Option('Default audio input', ''));
  list.forEach((item, index) => {
    if (item.deviceId && item.deviceId !== 'default') {
      device.add(new Option(item.label || 'Audio input ' + (index + 1), item.deviceId));
    }
  });
  if ([...device.options].some(option => option.value === before)) device.value = before;
  if (capture?.kind === 'device' && capture.deviceId
    && !list.some(item => item.deviceId === capture.deviceId)
    && list.some(item => item.deviceId && item.deviceId !== 'default')) {
    stop('Input disconnected. Select an audio input and restart.', true);
  }
}

function release(active) {
  if (!active) return;
  active.processor?.port.close();
  active.processor?.disconnect();
  active.source?.disconnect();
  active.stream?.getTracks().forEach(track => track.stop());
  if (active.context && active.context.state !== 'closed') active.context.close().catch(() => {});
}

function stop(text = 'Ready · choose an audio source', isError = false) {
  const previous = capture;
  const pending = pendingCapture;
  capture = pendingCapture = null;
  sourceMode = 'idle';
  release(previous);
  release(pending);
  resetRhythm();
  inputButton.textContent = 'Start input';
  inputButton.disabled = !ready;
  computerButton.textContent = 'Computer audio';
  computerButton.classList.remove('compact');
  computerButton.disabled = !ready || !navigator.mediaDevices?.getDisplayMedia;
  message(text, isError);
}

const inputErrors = {
  NotAllowedError: 'Audio permission denied. Allow microphone access in browser and macOS settings.',
  NotFoundError: 'No audio input found. Connect a microphone or USB audio interface.',
  OverconstrainedError: 'The selected audio input is unavailable. Select another device.',
  NotReadableError: 'The audio input could not be opened. Check the device or close other audio apps.'
};

function getInputStream(kind, selected) {
  if (kind === 'computer') {
    return navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: { suppressLocalAudioPlayback: false },
      systemAudio: 'include',
      windowAudio: 'system',
      selfBrowserSurface: 'exclude'
    });
  }

  const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 } };
  if (selected) audio.deviceId = { exact: selected };
  return navigator.mediaDevices.getUserMedia({ audio, video: false });
}

async function startInput(kind) {
  const isComputer = kind === 'computer';
  const selected = isComputer ? '' : device.value;
  stop();
  if (!window.AudioContext || !(isComputer ? navigator.mediaDevices?.getDisplayMedia : navigator.mediaDevices?.getUserMedia)) {
    message('This audio source requires a supported browser and the local server.', true);
    return;
  }

  const active = { deviceId: selected, kind };
  pendingCapture = active;
  const button = isComputer ? computerButton : inputButton;
  button.textContent = isComputer ? 'Cancel sharing' : 'Cancel input';
  message(isComputer ? 'Choose a screen with system audio or a Chrome tab with tab audio.' : 'Waiting for audio input…');
  try {
    active.context = new AudioContext({ latencyHint: 'interactive' });
    // Resume during the user gesture, before waiting for device permission.
    const startGraph = Promise.all([
      active.context.resume(),
      active.context.audioWorklet.addModule('audio-worklet.js')
    ]);
    const openStream = getInputStream(kind, selected).then(stream => {
      active.stream = stream;
      if (pendingCapture !== active) release(active);
    });
    await Promise.all([startGraph, openStream]);
    if (pendingCapture !== active) return;

    const track = active.stream.getAudioTracks()[0];
    if (!track && isComputer) {
      stop('Sharing started without audio. Select a screen and enable system audio, or share a Chrome tab with audio.', true);
      return;
    }
    if (!track || track.readyState !== 'live') throw new DOMException('Input disconnected', 'NotReadableError');
    if (!isComputer) active.deviceId = track.getSettings().deviceId || selected;
    active.processor = new AudioWorkletNode(active.context, 'sign282-audio', {
      processorOptions: { sensitivity }
    });
    active.processor.port.onmessage = ({ data }) => handleAudio(active, data);
    for (const mediaTrack of active.stream.getTracks()) {
      mediaTrack.addEventListener('ended', () => {
        if (capture !== active) return;
        if (isComputer) stop('Computer audio sharing ended.');
        else stop('Input disconnected. Select an audio input and restart.', true);
      });
    }
    active.processor.onprocessorerror = () => {
      if (capture === active) stop('Live analysis stopped. Restart the audio input.', true);
    };
    // The browser requires a screen or tab selection. Only its audio enters the app's graph.
    active.source = active.context.createMediaStreamSource(new MediaStream([track]));
    active.waveform = active.context.createAnalyser();
    active.waveform.fftSize = 256;
    active.source.connect(active.waveform).connect(active.processor).connect(active.context.destination);
    capture = active;
    pendingCapture = null;
    sourceMode = 'live';
    button.textContent = isComputer ? 'Stop sharing' : 'Stop input';
    button.classList.toggle('compact', isComputer);
    message(isComputer ? 'Live input · Computer audio' : 'Live input · ' + (track.label || 'Audio input'));
    if (!isComputer) refreshDevices().catch(() => {});
  } catch (error) {
    if (pendingCapture !== active) return;
    if (isComputer && error.name === 'NotAllowedError') {
      stop('Audio sharing was cancelled or denied. Check Chrome and macOS sharing permissions.', true);
    } else {
      stop(inputErrors[error.name] || 'Unable to start live input: ' + error.message, true);
    }
  }
}

function toggleInput(kind) {
  if ((capture ?? pendingCapture)?.kind === kind) stop();
  else startInput(kind);
}
inputButton.onclick = () => toggleInput('device');
computerButton.onclick = () => toggleInput('computer');
device.onchange = () => { if ((capture ?? pendingCapture)?.kind === 'device') startInput('device'); };
$('sensitivity').oninput = event => {
  sensitivity = Number(event.target.value);
  $('sensitivityValue').textContent = sensitivity.toFixed(2);
  capture?.processor.port.postMessage(sensitivity);
};
$('brightness').oninput = event => {
  brightness = Number(event.target.value);
  $('brightnessValue').textContent = brightness.toFixed(2);
};

function toggleControls() {
  if (document.fullscreenElement) return;
  hidden = !hidden;
  panel.hidden = hidden;
}

function toggleBlackout() {
  blackout = !blackout;
}

async function fullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await canvas.requestFullscreen({ navigationUI: 'hide' });
  } catch {
    message('Stage fullscreen unavailable. Use browser fullscreen and H to hide controls.', true);
  }
}

$('fullscreen').onclick = fullscreen;
$('hide').onclick = toggleControls;
document.addEventListener('fullscreenchange', () => {
  panel.hidden = Boolean(document.fullscreenElement) || hidden;
});
document.addEventListener('keydown', event => {
  if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return;
  const key = event.key.toLowerCase();
  if (key === 'h') toggleControls();
  if (key === 'f') fullscreen();
  if (key === 'b') toggleBlackout();
});
window.addEventListener('pagehide', () => stop());
navigator.mediaDevices?.addEventListener?.('devicechange', () => refreshDevices().catch(() => {}));
canvas.addEventListener('webglcontextlost', event => {
  event.preventDefault();
  ready = false;
  stop('WebGL context lost — reload the page.', true);
  if (document.fullscreenElement === canvas) document.exitFullscreen().catch(() => {});
});
enablePhoneRemote();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
initStage().then(() => refreshDevices().catch(() => {})).catch(error => message(error.message, true));
