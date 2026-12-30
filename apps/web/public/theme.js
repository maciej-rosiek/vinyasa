(() => {
  let choice = 'system';
  try {
    choice = localStorage.getItem('vinyasa.theme') ?? 'system';
  } catch {}
  const isDark = choice === 'dark' || (choice === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', isDark);
})();
