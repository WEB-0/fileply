(function updateCopyrightYear() {
  const now = new Date();
  const year = now.getFullYear();
  document.getElementById('copyright-year').textContent = year;

  // Keep long-running app windows current without exceeding the browser's timer limit.
  const nextYear = new Date(year + 1, 0, 1);
  setTimeout(updateCopyrightYear, Math.min(nextYear - now, 86_400_000));
})();
