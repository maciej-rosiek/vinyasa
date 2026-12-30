export function swallowClick(): () => void {
  window.addEventListener('click', swallow, { capture: true, once: true });
  return () => window.removeEventListener('click', swallow, true);
}

function swallow(event: Event): void {
  event.stopPropagation();
  event.preventDefault();
}
