// Light or dark theme. Follows the device until the person chooses; the choice stays in this browser.
// Loaded in <head>, so the page opens in the right color from the start.
// Earlier versions kept these preferences under Portuguese names.
if (localStorage.getItem('jaEntrouEdicao')) {
  const moved = { idioma: ['language', localStorage.getItem('idioma') || 'pt'], tema: ['theme', { claro: 'light', escuro: 'dark' }[localStorage.getItem('tema')]], jaEntrouEdicao: ['signedInBefore', '1'] };
  Object.entries(moved).forEach(([old, [name, value]]) => {
    if (value) localStorage.setItem(name, value);
    localStorage.removeItem(old);
  });
}

const Theme = {
  device: matchMedia('(prefers-color-scheme: dark)'),
  current: () => localStorage.getItem('theme') || (Theme.device.matches ? 'dark' : 'light'),
  apply() {
    document.documentElement.dataset.theme = Theme.current();
    const b = document.getElementById('theme');
    if (!b) return;
    b.title = t(Theme.current() === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
    b.setAttribute('aria-label', b.title);
  },
  toggle() {
    localStorage.setItem('theme', Theme.current() === 'dark' ? 'light' : 'dark');
    Theme.apply();
  },
};
Theme.apply();
Theme.device.addEventListener('change', Theme.apply);
