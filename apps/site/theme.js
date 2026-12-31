try {
  document.documentElement.dataset.theme = localStorage.getItem('vitepress-theme-appearance') ?? 'auto';
} catch {
  document.documentElement.dataset.theme = 'auto';
}
