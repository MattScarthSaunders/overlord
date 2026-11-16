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
        throw new Error(`Missing hut clip: ${name}`);
    }
    const frames = frameList.slice(tag.from - 1, tag.to);
    return {
        name,
        frames,
    };
}

const sleeping = clipFromTag('sleeping');

export const hutSheet = {
    url: sheetUrl,
    width: aseprite.meta.size.w,
    height: aseprite.meta.size.h,
    frameWidth: 108,
    frameHeight: 144,
    clips: {
        active: clipFromTag('active'),
        idle: clipFromTag('idle'),
        sleeping: {
            name: sleeping.name,
            frames: sleeping.frames.map((frame) => ({
                ...frame,
                duration: frame.duration * 2,
            })),
        },
        dead: clipFromTag('dead'),
    },
};

export type HutClipId = keyof typeof hutSheet.clips;
