const themes = document.querySelector('.themes');
themes.hidden = false;
for (const input of themes.querySelectorAll('input')) {
  input.checked = input.value === document.documentElement.dataset.theme;
  input.addEventListener('change', () => {
    document.documentElement.dataset.theme = input.value;
    try {
      localStorage.setItem('vitepress-theme-appearance', input.value);
    } catch {
      return;
    }
  });
}

for (const button of navigator.clipboard ? document.querySelectorAll('.cmd button') : []) {
  button.hidden = false;
  button.addEventListener('click', async () => {
    await navigator.clipboard.writeText(button.parentElement.querySelector('code').textContent);
    button.textContent = 'Copied';
    setTimeout(() => {
      button.textContent = 'Copy';
    }, 1500);
  });
}
