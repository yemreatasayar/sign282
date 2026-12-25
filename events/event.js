(() => {
  const status = document.querySelector('[data-event-date]');
  if (!status) return;

  const date = status.dataset.eventDate;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;

  // Compare calendar dates in Berlin so daylight-saving changes are handled.
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Berlin',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23'
  });

  function updateStatus() {
    const parts = Object.fromEntries(
      formatter.formatToParts(new Date()).map(({ type, value }) => [type, value])
    );
    const today = `${parts.year}-${parts.month}-${parts.day}`;
    const past = today > date && (Number(parts.hour) >= 6 || today > nextDay);
    status.textContent = past ? 'PAST EVENT' : 'UPCOMING EVENT';
    status.classList.toggle('is-past', past);
    status.hidden = false;
  }

  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  const nextDay = next.toISOString().slice(0, 10);
  updateStatus();
  setInterval(updateStatus, 60_000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) updateStatus();
  });
})();
