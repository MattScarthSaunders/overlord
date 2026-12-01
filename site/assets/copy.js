// Copy buttons: copy their data-copy text, and say so for a moment.
document.addEventListener('click', async (event) => {
    const button = event.target instanceof Element ? event.target.closest('[data-copy]') : null;
    if (!button) {
        return;
    }
    const label = button.textContent;
    try {
        await navigator.clipboard.writeText(button.getAttribute('data-copy') || '');
        button.textContent = 'Copied';
    } catch {
        button.textContent = 'Select and copy it';
    }
    setTimeout(() => {
        button.textContent = label;
    }, 1600);
});
