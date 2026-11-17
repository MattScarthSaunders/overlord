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
        throw new Error(`Missing skeleton pile clip: ${name}`);
    }
    const frames = frameList.slice(tag.from - 1, tag.to);
    return {
        name,
        frames,
    };
}

export const skeletonPileSheet = {
    url: sheetUrl,
    width: aseprite.meta.size.w,
    height: aseprite.meta.size.h,
    frameWidth: 150,
    frameHeight: 116,
    clips: {
        one: clipFromTag('one'),
        few: clipFromTag('few'),
        many: clipFromTag('many'),
        huge: clipFromTag('huge'),
    },
};

export type SkeletonPileClipId = keyof typeof skeletonPileSheet.clips;

export function skeletonPileForDeadCount(dead: number): SkeletonPileClipId | null {
    if (dead <= 0) {
        return null;
    }
    if (dead === 1) {
        return 'one';
    }
    if (dead < 15) {
        return 'few';
    }
    if (dead < 30) {
        return 'many';
    }
    return 'huge';
}
