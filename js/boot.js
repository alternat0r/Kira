// Apply the saved theme before first paint.
document.documentElement.dataset.theme =
  localStorage.getItem('kira.theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
