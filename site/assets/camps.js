/*
 * The "Visualised workspaces" picture: campfires laid out the way the app's
 * CampfirePresenter does it (src/characters/presenters/CampfirePresenter.ts).
 * Each camp is a 112×68 art-pixel scene, goblins' feet on the same ground line
 * as the fire's logs, sitting on the app's seats round it, in the app's tunic
 * colours, stepping through the app's sprite clips at their own timings.
 *
 * Markup: <div class="ws-camp" data-name="shop-api" data-fire="roaring"
 *   data-goblins="anvil:navy fidget:ochre" data-counts="active:3 thinking:1">
 */
(() => {
    const camps = [...document.querySelectorAll('.ws-camp')];
    if (!camps.length) {
        return;
    }

    // Frames [x, y, ms] in 1x sheet coordinates, from the app's sheet JSON.
    const CLIPS = {"goblin":{"fidget":[[0,0,100],[64,0,100],[128,0,100],[192,0,100],[256,0,100],[320,0,100],[384,0,100],[448,0,100]],"sleeping":[[0,64,100],[64,64,100],[128,64,100],[192,64,100]],"dead":[[256,64,100],[320,64,100],[384,64,100],[448,64,100]],"wave":[[0,192,120],[64,192,120],[128,192,120],[192,192,120],[256,192,120],[320,192,120],[384,192,120],[448,192,120]],"read":[[0,256,350],[64,256,300],[128,256,1000],[192,256,150],[256,256,150],[320,256,900],[384,256,900],[448,256,150],[512,256,150],[576,256,900],[0,320,350],[64,320,350],[128,320,300],[192,320,1000],[256,320,150],[320,320,150],[384,320,900],[448,320,900],[512,320,150],[576,320,150],[0,384,900],[64,384,350]],"chop":[[0,512,380],[64,512,260],[128,512,50],[192,512,50],[256,512,170],[320,512,140],[384,512,360],[448,512,260],[512,512,320],[576,512,260],[0,576,320],[64,576,220]],"anvil":[[0,640,170],[64,640,170],[128,640,170],[192,640,110],[256,640,110],[320,640,170],[384,640,170],[448,640,170]],"weld":[[0,704,90],[64,704,90],[128,704,90],[192,704,90],[256,704,90],[320,704,90],[384,704,90],[448,704,90]],"write":[[0,768,200],[64,768,200],[128,768,200],[192,768,200],[256,768,900],[320,768,200],[384,768,200],[448,768,200],[512,768,450]],"idle":[[0,960,900],[64,960,110],[128,960,1300],[192,960,800],[256,960,1000],[320,960,160],[384,960,900],[448,960,110]],"pockets":[[0,1024,1600],[64,1024,700],[128,1024,220],[192,1024,100],[256,1024,110],[320,1024,140],[384,1024,110],[448,1024,800]],"whistle":[[0,1088,230],[64,1088,230],[128,1088,230],[192,1088,230],[256,1088,230],[320,1088,230],[384,1088,230],[448,1088,230]],"sit":[[0,1344,1300],[64,1344,110],[128,1344,1000],[192,1344,260],[256,1344,260],[320,1344,260],[384,1344,1200],[448,1344,900]]},"fire":{"roaring":[[0,0,90],[48,0,90],[96,0,90],[144,0,90],[192,0,90],[240,0,90]],"small":[[0,56,160],[48,56,160],[96,56,160],[144,56,160]],"smoking":[[192,56,220],[240,56,220],[0,112,220],[48,112,220],[96,112,220],[144,112,220],[192,112,220],[240,112,220]],"charcoal":[[0,168,1000]]},"ramp":[[159,164,170],[132,136,142],[100,103,108],[55,57,60]]};

    // CampfirePresenter.ts
    const sceneWidth = 112;
    const sceneHeight = 68;
    const groundY = 58;
    const goblinFootX = 32;
    const goblinFootY = 40;
    /** [feet x, depth, faces left]; negative depth sits behind the fire. */
    const seats = [
        [28, 0, false],
        [84, 0, true],
        [42, -7, false],
        [70, -7, true],
        [100, -3, true],
    ];
    // GoblinTunics.ts
    const tunics = {
        grey: [132, 136, 142],
        black: [28, 28, 32],
        ochre: [148, 108, 32],
        oxblood: [96, 24, 32],
        navy: [32, 48, 92],
    };
    const countLabels = { active: 'active', thinking: 'think', idle: 'idle', sleeping: 'sleep', dead: 'dead' };

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const goblinSheet = '/assets/sprites/goblins.png';
    const fireSheet = '/assets/sprites/campfire.png';
    const animated = [];

    for (const camp of camps) {
        const fire = camp.dataset.fire;
        camp.classList.add(`fire-${fire}`);
        camp.innerHTML = `
            <div class="ws-scene-box">
                <div class="ws-scene">
                    <div class="ws-glow"></div>
                    <div class="ws-fire"></div>
                </div>
            </div>
            <div class="ws-label"></div>
            <div class="ws-counts"></div>`;
        const scene = camp.querySelector('.ws-scene');
        const glow = camp.querySelector('.ws-glow');
        const fireEl = camp.querySelector('.ws-fire');
        Object.assign(scene.style, { width: `${sceneWidth}px`, height: `${sceneHeight}px` });
        Object.assign(fireEl.style, {
            width: '48px',
            height: '56px',
            left: `${(sceneWidth - 48) / 2}px`,
            top: `${groundY - 54}px`,
            backgroundImage: `url(${fireSheet})`,
            backgroundSize: '288px 224px',
        });
        Object.assign(glow.style, { left: `${sceneWidth / 2}px`, top: `${groundY - 12}px` });
        animated.push({ el: fireEl, frames: CLIPS.fire[fire] });

        const goblins = (camp.dataset.goblins ?? '').split(/\s+/).filter(Boolean);
        goblins.slice(0, seats.length).forEach((spec, index) => {
            const [clip, tunic = 'grey'] = spec.split(':');
            const [footX, depth, facesLeft] = seats[index];
            const el = document.createElement('div');
            el.className = 'ws-goblin';
            el.dataset.tunic = tunic;
            Object.assign(el.style, {
                left: `${footX - goblinFootX}px`,
                top: `${groundY + depth - goblinFootY}px`,
                zIndex: depth < 0 ? '1' : '3',
                backgroundImage: `url(${goblinSheet})`,
                backgroundSize: '640px 1472px',
            });
            el.classList.toggle('faces-left', facesLeft);
            scene.appendChild(el);
            // The dead stay put on their first frame, as in the app.
            animated.push({ el, frames: clip === 'dead' ? CLIPS.goblin.dead.slice(0, 1) : CLIPS.goblin[clip] });
        });

        camp.querySelector('.ws-label').textContent = camp.dataset.name ?? '';
        const counts = camp.querySelector('.ws-counts');
        for (const pair of (camp.dataset.counts ?? '').split(/\s+/).filter(Boolean)) {
            const [kind, value] = pair.split(':');
            const chip = document.createElement('span');
            chip.className = `ws-count is-${kind}`;
            chip.textContent = `${value} ${countLabels[kind] ?? kind}`;
            counts.appendChild(chip);
        }
    }

    // Scale each scene up to fill its camp, as the app scales by 2.4.
    const fit = () => {
        for (const camp of camps) {
            const box = camp.querySelector('.ws-scene-box');
            const k = Math.min(3, box.offsetWidth / sceneWidth);
            box.style.height = `${sceneHeight * k}px`;
            camp.querySelector('.ws-scene').style.transform = `scale(${k})`;
        }
    };
    fit();
    new ResizeObserver(fit).observe(camps[0].parentElement);

    // Each sprite steps through its own clip at the clip's own timings.
    const show = (item) => {
        const [x, y] = item.frames[item.index];
        item.el.style.backgroundPosition = `-${x}px -${y}px`;
    };
    for (const item of animated) {
        item.index = Math.floor(Math.random() * item.frames.length);
        item.left = item.frames[item.index][2] * Math.random();
        show(item);
    }

    // Swap the grey tunics for the app's colours, the way GoblinTunics.ts does.
    const sheet = new Image();
    sheet.onload = () => {
        const urls = {};
        for (const [id, rgb] of Object.entries(tunics)) {
            urls[id] = tint(sheet, rgb);
        }
        for (const el of document.querySelectorAll('.ws-goblin')) {
            const url = urls[el.dataset.tunic];
            if (url) {
                el.style.backgroundImage = `url(${url})`;
            }
        }
    };
    sheet.src = goblinSheet;

    if (reduced) {
        return;
    }
    let last = performance.now();
    const tick = (now) => {
        const delta = Math.min(200, now - last);
        last = now;
        for (const item of animated) {
            if (item.frames.length < 2) {
                continue;
            }
            item.left -= delta;
            while (item.left <= 0) {
                item.index = (item.index + 1) % item.frames.length;
                item.left += item.frames[item.index][2];
                show(item);
            }
        }
        requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);

    function tint(image, base) {
        const tone = (scale, add = 0) => base.map((v) => Math.min(255, Math.round(v * scale + add)));
        const target = [tone(1.1, 14), base, tone(0.76), tone(0.42)];
        const swaps = new Map(CLIPS.ramp.map(([r, g, b], i) => [(r << 16) | (g << 8) | b, target[i]]));
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(image, 0, 0);
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const px = data.data;
        for (let i = 0; i < px.length; i += 4) {
            if (px[i + 3] !== 255) {
                continue;
            }
            const swap = swaps.get((px[i] << 16) | (px[i + 1] << 8) | px[i + 2]);
            if (swap) {
                [px[i], px[i + 1], px[i + 2]] = swap;
            }
        }
        ctx.putImageData(data, 0, 0);
        return canvas.toDataURL('image/png');
    }
})();
