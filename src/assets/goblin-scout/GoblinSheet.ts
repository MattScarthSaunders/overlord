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
        throw new Error(`Missing goblin clip: ${name}`);
    }
    const frames = frameList.slice(tag.from - 1, tag.to);
    return {
        name,
        frames,
    };
}

function sliceClip(clip: SpriteClip, start: number, end: number): SpriteClip {
    return {
        name: clip.name,
        frames: clip.frames.slice(start, end),
    };
}

const idleWeapon = clipFromTag('idle weapon');
const sheatheDagger = clipFromTag('sheathe dagger');
const runWeapon = clipFromTag('run weapon');
const decay = clipFromTag('decay');
const juggleWeapon = clipFromTag('juggle weapon');
const forwardSlash = clipFromTag('forward slash');
const death1 = clipFromTag('death 1 weapon');

export const goblinSheet = {
    url: sheetUrl,
    width: aseprite.meta.size.w,
    height: aseprite.meta.size.h,
    frameSize: 64,
    clips: {
        idle: idleWeapon,
        thinking: sheatheDagger,
        active: runWeapon,
        sleeping: sliceClip(decay, Math.max(0, decay.frames.length - 3), decay.frames.length),
        dance: juggleWeapon,
        wave: forwardSlash,
        bow: sliceClip(death1, 0, Math.min(6, death1.frames.length)),
    },
};

export type GoblinClipId = keyof typeof goblinSheet.clips;
