try {
  document.documentElement.dataset.theme = localStorage.getItem('vinyasa.theme') ?? 'system';
} catch {
  document.documentElement.dataset.theme = 'system';
}
