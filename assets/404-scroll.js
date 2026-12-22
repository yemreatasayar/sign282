// A new downward gesture at the end returns to the real home page.
let lastWheelTime = 0;
let lastWheelDelta = 0;
let touchStart = null;
let returningHome = false;
const atEnd = () => window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
function goHome() {
  if (returningHome) return;
  returningHome = true;
  window.location.assign('/');
}
window.addEventListener('wheel', event => {
  if (Math.abs(event.deltaY) <= Math.abs(event.deltaX) || event.deltaY === 0) return;
  const now = performance.now();
  const delta = event.deltaY;
  const freshGesture = now - lastWheelTime > 80 || (delta > 4 && delta > lastWheelDelta * 1.7 + 4);
  lastWheelTime = now;
  lastWheelDelta = Math.abs(delta);
  if (atEnd() && delta > 0) {
    event.preventDefault();
    if (freshGesture) goHome();
  }
}, { passive: false });
window.addEventListener('touchstart', event => {
  if (event.touches.length !== 1) return;
  touchStart = { x: event.touches[0].clientX, y: event.touches[0].clientY, atEnd: atEnd() };
}, { passive: true });
window.addEventListener('touchend', event => {
  if (!touchStart || !event.changedTouches.length) return;
  const dx = event.changedTouches[0].clientX - touchStart.x;
  const dy = event.changedTouches[0].clientY - touchStart.y;
  if (touchStart.atEnd && dy < -45 && Math.abs(dy) > Math.abs(dx)) goHome();
  touchStart = null;
}, { passive: true });
