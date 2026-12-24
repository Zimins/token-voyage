if (!/^ko\b/i.test(navigator.language)) {
  document.documentElement.lang = 'en';
  document.title = 'Sample report · Token Voyage';
  document.getElementById('what').textContent = 'Sample report. All numbers are made up.';
  const link = document.getElementById('make');
  link.textContent = 'Make your own';
  link.href = '/en#install';
  document.querySelector('iframe').title = 'Sample report';
}
