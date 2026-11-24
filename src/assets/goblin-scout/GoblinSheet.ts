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
        hatOffsetY?: number;
        frameTags: Array<{
            name: string;
            from: number;
            to: number;
        }>;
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
export const goblinWorkClipIds = ['read', 'think', 'saw', 'anvil', 'weld', 'write'] as const;
export type GoblinWorkClipId = (typeof goblinWorkClipIds)[number];

export const goblinSheet = {
    url: sheetUrl,
    width: aseprite.meta.size.w,
    height: aseprite.meta.size.h,
    frameSize: 64,
    // Every frame is repeated this many pixels lower with a purple hat on.
    hatOffsetY: aseprite.meta.hatOffsetY ?? 0,
    clips: {
        idle: clipFromTag('idle'),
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
        saw: clipFromTag('saw'),
        anvil: clipFromTag('anvil'),
        weld: clipFromTag('weld'),
        write: clipFromTag('write'),
    },
};

export type GoblinClipId = keyof typeof goblinSheet.clips;
