import sheetUrl from './sheet.png';
import sheetMeta from './sheet.json';

export type SpriteFrame = {
    x: number;
    y: number;
    w: number;
    h: number;
    duration: number;
};

export type SpriteClip = {
    name: string;
    frames: SpriteFrame[];
};

type AsepriteFrame = {
    frame: {
        x: number;
        y: number;
        w: number;
        h: number;
    };
    duration: number;
};

type AsepriteMeta = {
    meta: {
        size: {
            w: number;
            h: number;
        };
        frameTags: Array<{
            name: string;
            from: number;
            to: number;
        }>;
        // Highlight, base, shadow, outline of the grey tunic (re-tinted at runtime).
        tunicRamp: number[][];
    };
    frames: Record<string, AsepriteFrame>;
};

const aseprite = sheetMeta as AsepriteMeta;
const frameList: SpriteFrame[] = Object.values(aseprite.frames).map((entry) => ({
    x: entry.frame.x,
    y: entry.frame.y,
    w: entry.frame.w,
    h: entry.frame.h,
    duration: entry.duration,
}));

function clipFromTag(name: string): SpriteClip {
    const tag = aseprite.meta.frameTags.find((entry) => entry.name === name);
    if (!tag) {
        throw new Error(`Missing goblin clip: ${name}`);
    }
    const frames = frameList.slice(tag.from - 1, tag.to);
    return {
        name,
        frames,
    };
}

const sleeping = clipFromTag('sleeping');

// Jobs a goblin cycles through while 'active'. Drawn by scripts/build-goblin-sheet.py.
export const goblinWorkClipIds = ['read', 'think', 'chop', 'anvil', 'weld', 'write'] as const;
export type GoblinWorkClipId = (typeof goblinWorkClipIds)[number];

// Ways an idle goblin passes the time; it drifts between them.
export const goblinIdleClipIds = ['idle', 'pockets', 'whistle', 'gum', 'marshmallow', 'sit'] as const;
export type GoblinIdleClipId = (typeof goblinIdleClipIds)[number];

// sheet.png is drawn at 2x (scripts/build-goblin-sheet.py); frames and size here
// are 1x units, so set backgroundSize from width/height and the extra pixels
// show up as finer detail.
export const goblinSheet = {
    url: sheetUrl,
    tunicRamp: aseprite.meta.tunicRamp,
    width: aseprite.meta.size.w,
    height: aseprite.meta.size.h,
    frameSize: 64,
    clips: {
        // Calm standing about; pockets / whistle / gum / marshmallow / sit are the other idle pastimes.
        idle: clipFromTag('idle'),
        pockets: clipFromTag('pockets'),
        whistle: clipFromTag('whistle'),
        marshmallow: clipFromTag('marshmallow'),
        gum: clipFromTag('gum'),
        sit: clipFromTag('sit'),
        // The original bouncy idle, for goblins that are busy (thinking, or active round the fire).
        fidget: clipFromTag('fidget'),
        sleeping: {
            name: sleeping.name,
            frames: sleeping.frames.slice(0, 3).map((frame) => ({
                ...frame,
                duration: frame.duration * 2,
            })),
        },
        dead: clipFromTag('dead'),
        rolling: clipFromTag('rolling'),
        wave: clipFromTag('wave'),
        read: clipFromTag('read'),
        think: clipFromTag('think'),
        chop: clipFromTag('chop'),
        anvil: clipFromTag('anvil'),
        weld: clipFromTag('weld'),
        write: clipFromTag('write'),
        // Getting about the camp (thread view).
        walk: clipFromTag('walk'),
        run: clipFromTag('run'),
        // Picked up by the scruff, dropped, landing (thread view, GoblinGrab).
        dangle: clipFromTag('dangle'),
        fall: clipFromTag('fall'),
        land: clipFromTag('land'),
    },
};

/**
 * Where a goblin is held when picked up: the back of its tunic's collar, in
 * frame pixels (facing right; its feet stand on y = 40). The same in every frame.
 */
export const goblinScruff = { x: 29.5, y: 32 };

export type GoblinClipId = keyof typeof goblinSheet.clips;
