// Click (or Enter/Space on) a capture to see it full size; click or Esc to close.
(() => {
    const box = document.querySelector('.lightbox');
    if (!box) {
        return;
    }
    const big = box.querySelector('img');
    const open = (shot) => {
        const img = shot.querySelector('img:not(.phone-shot)');
        big.src = img.currentSrc || img.src;
        big.alt = img.alt;
        box.showModal();
    };
    for (const shot of document.querySelectorAll('.scene.shot')) {
        shot.addEventListener('click', () => open(shot));
        shot.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                open(shot);
            }
        });
    }
    box.addEventListener('click', () => box.close());
})();
