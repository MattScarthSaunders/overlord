import { campfireLargeSheet } from '../assets/campfire/CampfireSheet.js';
import { goblinSheet, type SpriteClip } from '../assets/goblin-scout/GoblinSheet.js';
import { loadGoblinTunics, type GoblinTunic } from '../assets/goblin-scout/GoblinTunics.js';
import { fireRingHalfWidth, fireRingRowsUp } from '../forest/backdropFire.js';

/**
 * The startup screen: goblins dancing round a fire on black, shown from the
 * page's first paint (src/loading/boot.ts, before the app's own code has even
 * loaded) until the app says it has something to show (dismissLoadingScreen).
 *
 * Plain DOM on purpose: it must not wait for Vue.
 */

const fireScale = 2;
const goblinScale = 4;
// The goblin's feet in its 64px frame: what sits on the ellipse.
const goblinFoot = { x: 32, y: 40 };
const dancers: Array<{ tunic: GoblinTunic; speed: number }> = [
    { tunic: 'grey', speed: 1 },
    { tunic: 'ochre', speed: 1.07 },
    { tunic: 'navy', speed: 0.94 },
    { tunic: 'oxblood', speed: 1.03 },
    { tunic: 'black', speed: 0.97 },
];
// Once round the fire in this long.
const lapMs = 11000;
const fadeMs = 450;
// If the app never says it's ready, don't hide it forever.
const giveUpMs = 30000;

type Dancer = {
    el: HTMLDivElement;
    clip: SpriteClip;
    frame: number;
    elapsed: number;
    speed: number;
    angle: number;
};

let root: HTMLElement | null = null;
let raf = 0;
let giveUp = 0;

export function showLoadingScreen(host: HTMLElement) {
    if (root) {
        return;
    }
    root = host;
    host.classList.add('loading-screen');
    host.setAttribute('role', 'status');
    host.setAttribute('aria-label', 'Loading');

    const stage = document.createElement('div');
    stage.className = 'loading-stage';
    host.appendChild(stage);

    // Ring of stones is the middle of the stage; the dancers circle it.
    const ringX = 0;
    const ringY = 0;
    const radiusX = fireRingHalfWidth * fireScale + 70;
    const radiusY = 58;

    const glow = document.createElement('div');
    glow.className = 'loading-glow';
    stage.appendChild(glow);

    const fire = sprite(
        campfireLargeSheet.url,
        campfireLargeSheet.width,
        campfireLargeSheet.height,
        campfireLargeSheet.frameWidth,
        campfireLargeSheet.frameHeight,
    );
    const fireClip = campfireLargeSheet.clips.roaring;
    const fireLeft = ringX - (campfireLargeSheet.frameWidth / 2) * fireScale;
    const fireTop = ringY - (campfireLargeSheet.frameHeight - fireRingRowsUp) * fireScale;
    fire.style.transform = `translate(${fireLeft}px, ${fireTop}px) scale(${fireScale})`;
    fire.style.transformOrigin = '0 0';
    fire.style.zIndex = '100';
    stage.appendChild(fire);
    const fireState = { frame: 0, elapsed: 0 };

    const list: Dancer[] = dancers.map((dancer, index) => {
        const el = sprite(goblinSheet.url, goblinSheet.width, goblinSheet.height, 64, 64);
        el.style.transformOrigin = `${goblinFoot.x}px ${goblinFoot.y}px`;
        stage.appendChild(el);
        const clip = goblinSheet.clips.dance;
        return {
            el,
            clip,
            // Out of step with each other.
            frame: (index * 3) % clip.frames.length,
            elapsed: index * 37,
            speed: dancer.speed,
            angle: (index / dancers.length) * Math.PI * 2,
        };
    });

    // Tunics are re-tinted on a canvas; until then they all wear grey.
    void loadGoblinTunics().then((urls) => {
        list.forEach((dancer, index) => {
            dancer.el.style.backgroundImage = `url(${urls[dancers[index]!.tunic]})`;
        });
    }).catch(() => undefined);

    const place = (dancer: Dancer) => {
        const x = ringX + Math.cos(dancer.angle) * radiusX;
        const y = ringY + Math.sin(dancer.angle) * radiusY;
        // 0 at the back of the ring, 1 at the front.
        const near = (Math.sin(dancer.angle) + 1) / 2;
        const scale = goblinScale * (0.84 + 0.16 * near);
        // Going round with angle increasing: across the front they head left.
        const facing = Math.sin(dancer.angle) > 0 ? -1 : 1;
        const frame = dancer.clip.frames[dancer.frame]!;
        dancer.el.style.backgroundPosition = `-${frame.x}px -${frame.y}px`;
        dancer.el.style.transform = `translate(${x - goblinFoot.x}px, ${y - goblinFoot.y}px) `
            + `scale(${facing * scale}, ${scale})`;
        dancer.el.style.zIndex = String(Math.round(near * 200));
        dancer.el.style.filter = `brightness(${(0.62 + 0.38 * near).toFixed(2)})`;
    };

    let last = 0;
    const tick = (now: number) => {
        raf = requestAnimationFrame(tick);
        const delta = last ? Math.min(now - last, 100) : 0;
        last = now;
        fireState.elapsed += delta;
        const fireFrame = fireClip.frames[fireState.frame]!;
        if (fireState.elapsed >= fireFrame.duration) {
            fireState.elapsed = 0;
            fireState.frame = (fireState.frame + 1) % fireClip.frames.length;
        }
        const shown = fireClip.frames[fireState.frame]!;
        fire.style.backgroundPosition = `-${shown.x}px -${shown.y}px`;
        for (const dancer of list) {
            dancer.elapsed += delta * dancer.speed;
            const current = dancer.clip.frames[dancer.frame]!;
            if (dancer.elapsed >= current.duration) {
                dancer.elapsed -= current.duration;
                dancer.frame = (dancer.frame + 1) % dancer.clip.frames.length;
            }
            dancer.angle += (delta / lapMs) * Math.PI * 2 * dancer.speed;
            place(dancer);
        }
    };
    list.forEach(place);
    raf = requestAnimationFrame(tick);
    giveUp = window.setTimeout(dismissLoadingScreen, giveUpMs);
}

/** The app has its first scene ready: fade the dance out and take it away. */
export function dismissLoadingScreen() {
    const host = root;
    if (!host || host.classList.contains('is-leaving')) {
        return;
    }
    window.clearTimeout(giveUp);
    host.classList.add('is-leaving');
    window.setTimeout(() => {
        cancelAnimationFrame(raf);
        host.remove();
        root = null;
    }, fadeMs);
}

function sprite(url: string, sheetWidth: number, sheetHeight: number, width: number, height: number) {
    const el = document.createElement('div');
    el.className = 'loading-sprite';
    el.style.width = `${width}px`;
    el.style.height = `${height}px`;
    el.style.backgroundImage = `url(${url})`;
    el.style.backgroundSize = `${sheetWidth}px ${sheetHeight}px`;
    return el;
}
