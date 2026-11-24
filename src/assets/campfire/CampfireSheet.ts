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
    frames: Record<string, {
        frame: {
            x: number;
            y: number;
            w: number;
            h: number;
        };
        duration: number;
    }>;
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
        throw new Error(`Missing campfire clip: ${name}`);
    }
    return {
        name,
        frames: frameList.slice(tag.from - 1, tag.to),
    };
}

// Drawn by scripts/build-campfire-sheet.py.
export const campfireSheet = {
    url: sheetUrl,
    width: aseprite.meta.size.w,
    height: aseprite.meta.size.h,
    frameWidth: 48,
    frameHeight: 56,
    clips: {
        roaring: clipFromTag('roaring'),
        small: clipFromTag('small'),
        smoking: clipFromTag('smoking'),
        charcoal: clipFromTag('charcoal'),
    },
};

export type CampfireClipId = keyof typeof campfireSheet.clips;
