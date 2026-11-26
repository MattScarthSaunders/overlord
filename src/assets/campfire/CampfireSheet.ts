import sheetUrl from './sheet.png';
import sheetMeta from './sheet.json';
import largeSheetUrl from './sheet-large.png';
import largeSheetMeta from './sheet-large.json';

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

function loadSheet(url: string, meta: unknown, frameWidth: number, frameHeight: number) {
    const aseprite = meta as AsepriteMeta;
    const frameList: SpriteFrame[] = Object.values(aseprite.frames).map((entry) => ({
        x: entry.frame.x,
        y: entry.frame.y,
        w: entry.frame.w,
        h: entry.frame.h,
        duration: entry.duration,
    }));
    const clipFromTag = (name: string): SpriteClip => {
        const tag = aseprite.meta.frameTags.find((entry) => entry.name === name);
        if (!tag) {
            throw new Error(`Missing campfire clip: ${name}`);
        }
        return {
            name,
            frames: frameList.slice(tag.from - 1, tag.to),
        };
    };
    return {
        url,
        width: aseprite.meta.size.w,
        height: aseprite.meta.size.h,
        frameWidth,
        frameHeight,
        clips: {
            roaring: clipFromTag('roaring'),
            small: clipFromTag('small'),
            smoking: clipFromTag('smoking'),
            charcoal: clipFromTag('charcoal'),
        },
    };
}

// Drawn by scripts/build-campfire-sheet.py (workspace row).
export const campfireSheet = loadSheet(sheetUrl, sheetMeta, 48, 56);

// Drawn by scripts/build-campfire-large-sheet.py (behind the goblins in the thread view).
export const campfireLargeSheet = loadSheet(largeSheetUrl, largeSheetMeta, 128, 128);

export type CampfireClipId = keyof typeof campfireSheet.clips;

type Counts = {
    active: number;
    thinking: number;
    idle: number;
    sleeping: number;
    dead: number;
};

/** Which fire a set of threads makes: the liveliest thread wins. */
export function campfireModeForCounts(counts: Counts): CampfireClipId {
    if (counts.active + counts.thinking > 0) {
        return 'roaring';
    }
    if (counts.idle > 0) {
        return 'small';
    }
    if (counts.sleeping > 0) {
        return 'smoking';
    }
    return 'charcoal';
}
