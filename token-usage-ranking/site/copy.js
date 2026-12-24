for (const button of document.querySelectorAll('[data-copy]')) {
  const label = button.textContent, text = button.previousElementSibling;
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(text.textContent.trim());
      button.textContent = button.dataset.copy;
      setTimeout(() => { button.textContent = label; }, 1800);
    } catch { getSelection().selectAllChildren(text); } // no access to the clipboard: select it, so that the reader can copy it
  });
}
