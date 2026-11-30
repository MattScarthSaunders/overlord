// Docs: mark the section being read in the contents list.
(() => {
    const links = new Map(
        [...document.querySelectorAll('.docs-nav a[href^="#"]')].map((a) => [a.getAttribute('href').slice(1), a]),
    );
    const sections = [...links.keys()].map((id) => document.getElementById(id)).filter(Boolean);
    const mark = () => {
        let current = sections[0];
        for (const h of sections) {
            if (h.getBoundingClientRect().top < 140) {
                current = h;
            }
        }
        for (const [id, a] of links) {
            a.classList.toggle('is-here', id === current?.id);
        }
    };
    document.addEventListener('scroll', mark, { passive: true });
    mark();
})();
