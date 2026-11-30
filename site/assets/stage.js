/*
 * The home page's stage. The scenery is painted flats hung from the fly loft:
 * when the page opens, each one is let down on its ropes and lands with a
 * bounce and a sway, then the title banner comes down with the overlord on his
 * swing beneath it. Scroll down and the stagehands reel it all back up by hand
 * winch, a ratchet click at a time, front first; scroll back to the top and
 * the scene is set again.
 */
(() => {
    const stage = document.querySelector('.stage');
    if (!stage) {
        return;
    }
    const flats = [...stage.querySelectorAll('.flat')];
    const board = stage.querySelector('.title-board');
    const fireAnchor = stage.querySelector('.fire-anchor');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

    drawTitleBanner();
    window.addEventListener('resize', drawTitleBanner);

    // The fire and goblins are drawn at the loading screen's scale: shrink them
    // to the painting's scale (the flats are 1800 art pixels wide).
    const sizeFire = () => {
        const flat = fireAnchor?.closest('.flat');
        if (flat) {
            fireAnchor.style.setProperty('--k', String((flat.offsetWidth / 1800) * 0.82));
        }
    };
    sizeFire();
    new ResizeObserver(sizeFire).observe(stage);

    if (reduced.matches) {
        return;
    }

    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    /** Far enough up that a piece is out of sight in the fly loft. */
    const hidden = () => -(stage.offsetHeight * 1.45);
    /** The banner is centred on the stage, so it moves with that offset kept. */
    const baseOf = (el) => (el === board ? 'translateX(-50%) ' : '');

    /** Let a piece down: it falls, the ropes catch it, it bounces and sways. */
    function lower(el, duration = 1500) {
        const top = hidden();
        const t = (y, r) => `${baseOf(el)}translateY(${y}px) rotate(${r}deg)`;
        return el.animate(
            [
                { transform: t(top, 0), easing: 'cubic-bezier(.45,0,.9,.6)' },
                { transform: t(0, 0), offset: 0.62, easing: 'ease-out' },
                { transform: t(14, 0.9), offset: 0.72, easing: 'ease-in-out' },
                { transform: t(-6, -0.6), offset: 0.83, easing: 'ease-in-out' },
                { transform: t(3, 0.25), offset: 0.92, easing: 'ease-in-out' },
                { transform: t(0, 0) },
            ],
            { duration, fill: 'forwards' },
        ).finished;
    }

    /**
     * Crank a piece back up. Each turn of the winch jerks it up a notch, then
     * the pawl holds it while the stagehand gets a fresh grip.
     */
    function raise(el, duration = 2200) {
        const top = hidden();
        const base = baseOf(el);
        const notches = 9;
        const frames = [{ transform: `${base}translateY(0) rotate(0deg)` }];
        for (let i = 1; i <= notches; i += 1) {
            // Slow to start (taking the weight), quicker once it's moving.
            const y = top * (i / notches) ** 1.35;
            const tilt = (i % 2 ? 0.5 : -0.5) * (1 - i / notches);
            const pull = (i - 1 + 0.55) / notches;
            frames.push({ transform: `${base}translateY(${y}px) rotate(${tilt}deg)`, offset: pull, easing: 'ease-out' });
            frames.push({ transform: `${base}translateY(${y}px) rotate(${tilt * 0.3}deg)`, offset: i / notches });
        }
        return el.animate(frames, { duration, fill: 'forwards', easing: 'linear' }).finished;
    }

    /** Backdrop first, then the trees, the fire, and the title over them. */
    async function setScene() {
        const drops = [];
        for (const flat of flats) {
            drops.push(lower(flat));
            await wait(420);
        }
        if (board) {
            drops.push(lower(board, 1900));
        }
        await Promise.all(drops);
    }

    /** Front first: the title, then the stagehands clear from the audience back. */
    async function strikeScene() {
        const lifts = [];
        for (const piece of [board, ...[...flats].reverse()].filter(Boolean)) {
            lifts.push(raise(piece));
            await wait(260);
        }
        await Promise.all(lifts);
    }

    // The scene follows the scroll: set at the top of the page, struck once
    // you've scrolled down. A change mid-way waits for the current one to end.
    let isSet = false;
    let busy = false;
    const wanted = () => window.scrollY < 60;
    async function follow() {
        if (busy) {
            return;
        }
        busy = true;
        while (wanted() !== isSet) {
            if (wanted()) {
                await setScene();
                isSet = true;
            } else {
                await strikeScene();
                isSet = false;
            }
        }
        busy = false;
    }

    window.addEventListener('scroll', follow, { passive: true });
    // A reload part-way down the page leaves the stage bare until you go back up.
    setTimeout(follow, 300);

    /**
     * The title on a pixel-art cloth banner hanging from a wooden pole, with
     * swallowtail ends: the app's TitleBanner, drawn bigger.
     */
    function drawTitleBanner() {
        const host = document.querySelector('.title-banner');
        const canvas = host?.querySelector('canvas');
        const title = host?.querySelector('h1');
        if (!canvas || !title) {
            return;
        }
        const scale = window.innerWidth < 560 ? 4 : window.innerWidth < 900 ? 5 : 6;
        const width = Math.min(150, Math.floor((window.innerWidth * 0.8) / scale));
        const poleRows = 4;
        const clothRows = 27;
        const tail = 8;
        const finial = 3;
        const height = poleRows + clothRows + 1;
        canvas.width = width;
        canvas.height = height;
        canvas.style.width = `${width * scale}px`;
        canvas.style.height = `${height * scale}px`;
        // Fit the lettering inside the swallowtails as well as the cloth's depth.
        const room = (width - 2 * (tail + finial + 2)) * scale;
        const size = Math.min(clothRows * scale * 0.72, room / (title.textContent.length * 0.62));
        title.style.setProperty('--title-size', `${Math.round(size)}px`);
        title.style.paddingTop = `${poleRows * scale}px`;

        const colors = {
            outline: '#2a1208',
            wood: '#83502a',
            woodLight: '#b0713f',
            woodDark: '#57321b',
            rope: '#c9a56a',
            cloth: '#8c2a1a',
            clothLight: '#a8402a',
            clothFold: '#6e1f13',
            trim: '#d9a441',
            trimLight: '#f2cf6b',
        };
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, width, height);
        const px = (x, y, color, w = 1, h = 1) => {
            ctx.fillStyle = color;
            ctx.fillRect(x, y, w, h);
        };

        const clothLeft = finial;
        const clothRight = width - finial - 1;
        const clothTop = poleRows - 1;
        const clothBottom = clothTop + clothRows - 1;
        const middle = (clothTop + clothBottom) / 2;

        for (let y = clothTop; y <= clothBottom; y += 1) {
            const notch = Math.max(0, Math.round(tail - Math.abs(y - middle) * (tail / (middle - clothTop))));
            const left = clothLeft + notch;
            const right = clothRight - notch;
            for (let x = left; x <= right; x += 1) {
                const fromEdge = Math.min(x - left, right - x);
                let color = colors.cloth;
                if (fromEdge === 0 || y === clothBottom) {
                    color = colors.outline;
                } else if (fromEdge === 1 || y === clothBottom - 1 || y === clothTop + 1) {
                    color = y === clothTop + 1 ? colors.trimLight : colors.trim;
                } else {
                    const fold = (x - clothLeft) % 14;
                    if (fold === 0 || fold === 1) {
                        color = colors.clothFold;
                    } else if (fold === 7) {
                        color = colors.clothLight;
                    }
                }
                px(x, y, color);
            }
        }
        for (const x of [clothLeft + tail + 3, clothRight - tail - 3]) {
            px(x, clothTop, colors.rope);
            px(x, clothTop + 1, colors.rope);
        }
        px(1, 0, colors.outline, width - 2, 1);
        px(1, 1, colors.woodLight, width - 2, 1);
        px(1, 2, colors.wood, width - 2, 1);
        px(1, 3, colors.woodDark, width - 2, 1);
        px(1, 4, colors.outline, width - 2, 1);
        for (const x of [0, width - 3]) {
            px(x, 0, colors.outline, 3, 5);
            px(x + 1, 1, colors.wood, 1, 3);
            px(x + 1, 1, colors.woodLight, 1, 1);
        }
    }
})();
