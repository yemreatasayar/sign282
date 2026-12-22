if ('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const observer = new IntersectionObserver(entries => {
    entries.forEach(entry => entry.target.classList.toggle('in-view', entry.isIntersecting));
  }, { rootMargin: '-15% 0px -15% 0px', threshold: 0 });
  document.querySelectorAll('.manifesto-copy p').forEach(p => observer.observe(p));
} else {
  document.querySelectorAll('.manifesto-copy p').forEach(p => p.classList.add('in-view'));
}

// A small movement inside each frame follows the reader's scroll position.
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
const artworkFrames = [...document.querySelectorAll('.art-stack figure')];
let artworkFrameRequested = false;
function updateArtwork() {
  artworkFrameRequested = false;
  if (motionPreference.matches) return;
  const viewportHeight = window.innerHeight;
  artworkFrames.forEach(frame => {
    const rect = frame.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > viewportHeight) return;
    const progress = (viewportHeight / 2 - (rect.top + rect.height / 2)) / (viewportHeight + rect.height);
    const shift = Math.max(-1.5, Math.min(1.5, progress * 3));
    frame.querySelector('img').style.setProperty('--image-shift', `${shift.toFixed(2)}%`);
  });
}
function requestArtworkUpdate() {
  if (!artworkFrameRequested) {
    artworkFrameRequested = true;
    requestAnimationFrame(updateArtwork);
  }
}
if (!motionPreference.matches) {
  document.body.classList.add('motion-ready');
  window.addEventListener('scroll', requestArtworkUpdate, { passive: true });
  window.addEventListener('resize', requestArtworkUpdate, { passive: true });
  requestArtworkUpdate();
}

// Keep the real end of the page as a stopping point. A separate gesture
// reveals a visual copy and carries it upward to the top of the viewport.
const main = document.querySelector('main');
const loopCopy = document.createElement('div');
loopCopy.className = 'loop-copy';
loopCopy.setAttribute('aria-hidden', 'true');
loopCopy.inert = true;
loopCopy.hidden = true;
Array.from(main.children).forEach(section => {
  const copy = section.cloneNode(true);
  copy.querySelectorAll('[id]').forEach(element => element.removeAttribute('id'));
  if (copy.hasAttribute('id')) copy.removeAttribute('id');
  loopCopy.appendChild(copy);
});
main.appendChild(loopCopy);
const reverseCopy = loopCopy.cloneNode(true);
reverseCopy.hidden = true;
main.insertBefore(reverseCopy, main.firstChild);

let looping = false;
let lastWheelTime = 0;
let suppressMomentumUntil = 0;
let previousWheelDelta = 0;
let touchStart = null;
const atPageEnd = () => window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;

function loopToStart() {
  if (looping) return;
  looping = true;
  loopCopy.hidden = false;
  const start = window.scrollY;
  const destination = loopCopy.getBoundingClientRect().top + start;
  const duration = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 700;
  const started = performance.now();
  function animate(now) {
    const progress = duration ? Math.min((now - started) / duration, 1) : 1;
    const eased = 1 - Math.pow(1 - progress, 3);
    window.scrollTo({ top: start + (destination - start) * eased, behavior: 'instant' });
    if (progress < 1) {
      requestAnimationFrame(animate);
    } else {
      window.scrollTo({ top: 0, behavior: 'instant' });
      loopCopy.hidden = true;
      lastWheelTime = performance.now();
      suppressMomentumUntil = performance.now() + 180;
      previousWheelDelta = 0;
      looping = false;
    }
  }
  requestAnimationFrame(animate);
}

function loopToEnd() {
  if (looping) return;
  looping = true;
  reverseCopy.hidden = false;
  const copyHeight = reverseCopy.getBoundingClientRect().height;
  // Keep the original header stationary while the copy is inserted above it.
  window.scrollTo({ top: copyHeight, behavior: 'instant' });
  const destination = Math.max(0, copyHeight - window.innerHeight);
  const duration = motionPreference.matches ? 0 : 700;
  const started = performance.now();
  function animate(now) {
    const progress = duration ? Math.min((now - started) / duration, 1) : 1;
    const eased = 1 - Math.pow(1 - progress, 3);
    window.scrollTo({ top: copyHeight + (destination - copyHeight) * eased, behavior: 'instant' });
    if (progress < 1) {
      requestAnimationFrame(animate);
    } else {
      reverseCopy.hidden = true;
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
      lastWheelTime = performance.now();
      suppressMomentumUntil = performance.now() + 180;
      previousWheelDelta = 0;
      looping = false;
    }
  }
  requestAnimationFrame(animate);
}

window.addEventListener('wheel', event => {
  const now = performance.now();
  const delta = event.deltaY;
  if (Math.abs(delta) <= Math.abs(event.deltaX) || delta === 0) return;

  const gap = now - lastWheelTime;
  const freshGesture = gap > 80 || (Math.abs(delta) > 4 && Math.abs(delta) > previousWheelDelta * 1.7 + 4);
  lastWheelTime = now;
  previousWheelDelta = Math.abs(delta);
  if (looping) {
    event.preventDefault();
    return;
  }
  if (now < suppressMomentumUntil) {
    event.preventDefault();
    return;
  }
  if (atPageEnd() && delta > 0) {
    event.preventDefault();
    if (freshGesture) loopToStart();
  } else if (window.scrollY <= 2 && delta < 0) {
    event.preventDefault();
    if (freshGesture) loopToEnd();
  }
}, { passive: false });

window.addEventListener('touchstart', event => {
  if (event.touches.length !== 1) return;
  const touch = event.touches[0];
  touchStart = { x: touch.clientX, y: touch.clientY, atEnd: atPageEnd(), atTop: window.scrollY <= 2 };
}, { passive: true });
window.addEventListener('touchend', event => {
  if (!touchStart || !event.changedTouches.length) return;
  const touch = event.changedTouches[0];
  const dx = touch.clientX - touchStart.x;
  const dy = touch.clientY - touchStart.y;
  if (touchStart.atEnd && dy < -45 && Math.abs(dy) > Math.abs(dx)) loopToStart();
  else if (touchStart.atTop && dy > 45 && Math.abs(dy) > Math.abs(dx)) loopToEnd();
  touchStart = null;
}, { passive: true });
window.addEventListener('touchmove', event => {
  if (looping) event.preventDefault();
}, { passive: false });
