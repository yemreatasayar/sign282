const touchLayout = matchMedia('(max-width: 700px), (pointer: coarse)');
if (touchLayout.matches) {
  setupTouchLoop();
} else {
  setupDesktopScroll();
}

function createLoopCopy(main) {
  const loopCopy = document.createElement('div');
  loopCopy.className = 'loop-copy';
  loopCopy.setAttribute('aria-hidden', 'true');
  loopCopy.inert = true;
  Array.from(main.children).forEach(section => {
    const copy = section.cloneNode(true);
    copy.querySelectorAll('[id]').forEach(element => element.removeAttribute('id'));
    if (copy.hasAttribute('id')) copy.removeAttribute('id');
    loopCopy.appendChild(copy);
  });
  return loopCopy;
}

function setupTouchLoop() {
  const main = document.querySelector('main');
  const firstSection = main.firstElementChild;
  const next = createLoopCopy(main);
  const previous = next.cloneNode(true);
  main.prepend(previous);
  main.append(next);

  const pageTop = element => element.getBoundingClientRect().top + window.scrollY;
  if (!location.hash) {
    window.scrollTo({ top: pageTop(firstSection), behavior: 'instant' });
  }

  let touching = false;
  let settleTimer;
  function settle() {
    clearTimeout(settleTimer);
    if (touching) return;
    settleTimer = setTimeout(() => {
      const current = window.scrollY;
      const start = pageTop(firstSection);
      const end = pageTop(next);
      const pageHeight = end - start;

      // Swap identical views once the swipe and its momentum have finished.
      if (current < start) {
        window.scrollTo({ top: current + pageHeight, behavior: 'instant' });
      } else if (current >= end) {
        window.scrollTo({ top: current - pageHeight, behavior: 'instant' });
      }
    }, 160);
  }

  window.addEventListener('scroll', settle, { passive: true });
  window.addEventListener('touchstart', () => {
    touching = true;
    clearTimeout(settleTimer);
  }, { passive: true });
  const endTouch = event => {
    touching = event.touches.length > 0;
    settle();
  };
  window.addEventListener('touchend', endTouch, { passive: true });
  window.addEventListener('touchcancel', endTouch, { passive: true });
}

function setupDesktopScroll() {
  const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
  if ('IntersectionObserver' in window && !motionPreference.matches) {
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => entry.target.classList.toggle('in-view', entry.isIntersecting));
    }, { rootMargin: '-15% 0px -15% 0px', threshold: 0 });
    document.querySelectorAll('.manifesto-copy p').forEach(p => observer.observe(p));
  } else {
    document.querySelectorAll('.manifesto-copy p').forEach(p => p.classList.add('in-view'));
  }

  // A small movement inside each frame follows the reader's scroll position.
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
  const loopCopy = createLoopCopy(main);
  loopCopy.hidden = true;
  main.appendChild(loopCopy);
  const reverseCopy = loopCopy.cloneNode(true);
  reverseCopy.hidden = true;
  main.insertBefore(reverseCopy, main.firstChild);

  let looping = false;
  let lastWheelTime = 0;
  let suppressMomentumUntil = 0;
  let previousWheelDelta = 0;
  const atPageEnd = () => window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;

  function loopToStart() {
    if (looping) return;
    looping = true;
    loopCopy.hidden = false;
    const start = window.scrollY;
    const destination = loopCopy.getBoundingClientRect().top + start;
    const duration = motionPreference.matches ? 0 : 700;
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
}
