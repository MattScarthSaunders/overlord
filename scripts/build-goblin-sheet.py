"""Build the extended goblin sprite sheet.

Reads the original reduced sheet (base.png / base.json) and writes sheet.png /
sheet.json with:
  * the original clips (idle -> 'fidget', sleeping, dead, rolling, wave)
  * the drawn clips: work (read, think, chop, anvil, weld, write) and idle
    pastimes (idle, pockets, whistle, gum, sit), and being handled (dangle,
    fall, land), see goblin_sheet/clips.py
  * walk and run, lifted from the full original sheet (full/) with its
    red-eyed, dagger-holding look turned back into ours

    uv run --with pillow python scripts/build-goblin-sheet.py
    uv run --with pillow python scripts/preview-goblin.py <out dir> [clip ...]

Drawn clips are posed on a rig (goblin_sheet/rig.py) at 1x and remastered to
RES x layer by layer (goblin_sheet/remaster.py). sheet.json keeps 1x
coordinates: the app draws the sheet at its 1x size and the extra pixels show
up as finer detail. A clip longer than COLS frames wraps onto the next row.
"""

import json
import sys
from pathlib import Path

from PIL import Image

from goblin_sheet.clips import HANDLED, IDLE, WORK
from goblin_sheet.palette import COLS, FS, PAL, RES
from goblin_sheet.remaster import RAMPS, TUNIC, grid_of, render
from goblin_sheet.rig import Frame

ROOT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / 'src/assets/goblin-scout'


# Clips taken from the full original sheet: (our name, its tag).
FULL_CLIPS = [('walk', 'walk weapon'), ('run', 'run weapon')]
FULL_EYE = (210, 42, 42)       # its red eyes -> our white ones
FULL_DAGGER = (165, 165, 165)  # its dagger -> dropped


def full_clip_frames(tag_name):
    """Frames of one clip from the full sheet, recoloured to match ours."""
    full_dir = ROOT / 'full'
    full = Image.open(full_dir / 'sheet.png').convert('RGBA')
    full_meta = json.loads((full_dir / 'sheet.json').read_text())
    entries = list(full_meta['frames'].values())
    tag = next(t for t in full_meta['meta']['frameTags'] if t['name'] == tag_name)
    out = []
    for entry in entries[tag['from'] - 1:tag['to']]:
        f = entry['frame']
        tile = full.crop((f['x'], f['y'], f['x'] + f['w'], f['y'] + f['h']))
        px = tile.load()
        for y in range(tile.height):
            for x in range(tile.width):
                r, g, b, a = px[x, y]
                if a and (r, g, b) == FULL_EYE:
                    px[x, y] = PAL['W'] + (255,)
                elif a and (r, g, b) == FULL_DAGGER:
                    px[x, y] = (0, 0, 0, 0)
        out.append((tile, entry['duration']))
    return out


def add_frame(frames, ox, oy, name, c, duration):
    frames[f'goblin_scout #{name} {c}.aseprite'] = {
        'frame': {'x': ox, 'y': oy, 'w': FS, 'h': FS},
        'rotated': False,
        'trimmed': False,
        'spriteSourceSize': {'x': 0, 'y': 0, 'w': FS, 'h': FS},
        'sourceSize': {'w': FS, 'h': FS},
        'duration': duration,
    }


def render_art(art, sleeping=False):
    if isinstance(art, Frame):
        return render(art.grids(), art.lights)
    return render([grid_of(art)], sleeping=sleeping)


def main():
    base = Image.open(ROOT / 'base.png').convert('RGBA')
    meta = json.loads((ROOT / 'base.json').read_text())
    base_rows = base.height // FS

    # Every new clip as (name, [Frame or (tile, duration)]).
    clips = [(name, fn()) for name, fn in WORK]
    clips += [(name, full_clip_frames(tag_name)) for name, tag_name in FULL_CLIPS]
    clips += [(name, fn()) for name, fn in IDLE]
    # After every other clip, so their frames keep their places on the sheet.
    clips += [(name, fn()) for name, fn in HANDLED]
    rows = base_rows + sum(-(-len(made) // COLS) for _, made in clips)
    sheet = Image.new('RGBA', (COLS * FS * RES, rows * FS * RES), (0, 0, 0, 0))

    frames = {key.replace('#idle ', '#fidget '): value for key, value in meta['frames'].items()}
    # The original bouncy idle is kept as 'fidget' (busy goblins); 'idle' is redrawn.
    tags = [dict(t, name='fidget') if t['name'] == 'idle' else t for t in meta['meta']['frameTags']]

    entries = list(frames.values())
    sleep_tag = next(t for t in tags if t['name'] == 'sleeping')
    sleeping = {(e['frame']['x'], e['frame']['y']) for e in entries[sleep_tag['from'] - 1:sleep_tag['to']]}
    for oy in range(0, base.height, FS):
        for ox in range(0, base.width, FS):
            tile = base.crop((ox, oy, ox + FS, oy + FS))
            if tile.getbbox():
                sheet.paste(render_art(tile, (ox, oy) in sleeping), (ox * RES, oy * RES))

    count = len(frames)
    row = base_rows
    for name, made in clips:
        start = count + 1
        for c, art in enumerate(made):
            ox, oy = (c % COLS) * FS, (row + c // COLS) * FS
            duration = art.duration if isinstance(art, Frame) else art[1]
            sheet.paste(render_art(art if isinstance(art, Frame) else art[0]), (ox * RES, oy * RES))
            add_frame(frames, ox, oy, name, c, duration)
            count += 1
        row += -(-len(made) // COLS)
        tags.append({'name': name, 'from': start, 'to': count, 'direction': 'forward', 'color': '#000000ff'})

    sheet.save(ROOT / 'sheet.png', optimize=True)
    meta['frames'] = frames
    meta['meta']['frameTags'] = tags
    meta['meta']['size'] = {'w': COLS * FS, 'h': rows * FS}   # 1x: the app's units
    meta['meta']['pixelScale'] = RES   # PNG pixels per frame unit
    meta['meta']['tunicRamp'] = [list(c) for c in RAMPS[TUNIC]]
    (ROOT / 'sheet.json').write_text(json.dumps(meta, indent=1))
    print('wrote', sheet.size, 'tags', [t['name'] for t in tags])


if __name__ == '__main__':
    main()
