"""Preview goblin clips from the built sheet, the way the app plays them.

    uv run --with pillow python scripts/preview-goblin.py <out dir> [clip ...] [--tunic navy]

For each clip writes <clip>.gif (real frame timings) and <clip>.png (every
frame side by side, numbered, with its duration), plus all.png: every chosen
clip as one row. With no clips named, previews them all.
"""

import argparse
import json
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1] / 'src/assets/goblin-scout'
BG = (30, 34, 31, 255)
ZOOM = 3
# Same tints as src/assets/goblin-scout/GoblinTunics.ts
TUNICS = {
    'grey': (132, 136, 142),
    'black': (28, 28, 32),
    'ochre': (148, 108, 32),
    'oxblood': (96, 24, 32),
    'navy': (32, 48, 92),
}


def tone(rgb, k, add=0):
    return tuple(min(255, round(c * k + add)) for c in rgb)


def tint(sheet, ramp, rgb):
    target = [tone(rgb, 1.1, 14), rgb, tone(rgb, 0.76), tone(rgb, 0.42)]
    swaps = {tuple(src): dst for src, dst in zip(ramp, target)}
    px = sheet.load()
    for y in range(sheet.height):
        for x in range(sheet.width):
            r, g, b, a = px[x, y]
            if a == 255 and (r, g, b) in swaps:
                px[x, y] = swaps[(r, g, b)] + (255,)
    return sheet


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('out', type=Path)
    ap.add_argument('clips', nargs='*')
    ap.add_argument('--tunic', default='grey', choices=TUNICS)
    args = ap.parse_args()

    meta = json.loads((ROOT / 'sheet.json').read_text())
    scale = meta['meta'].get('pixelScale', 1)
    sheet = Image.open(ROOT / 'sheet.png').convert('RGBA')
    if args.tunic != 'grey':
        sheet = tint(sheet, meta['meta']['tunicRamp'], TUNICS[args.tunic])
    entries = list(meta['frames'].values())
    tags = {t['name']: t for t in meta['meta']['frameTags']}
    names = args.clips or list(tags)
    args.out.mkdir(parents=True, exist_ok=True)

    clips = {}
    for name in names:
        frames = []
        for e in entries[tags[name]['from'] - 1:tags[name]['to']]:
            f = e['frame']
            x, y, w, h = (f[k] * scale for k in ('x', 'y', 'w', 'h'))
            frames.append((sheet.crop((x, y, x + w, y + h)), e['duration']))
        # crop every frame to the clip's overall bounds (plus a margin)
        boxes = [tile.getbbox() for tile, _ in frames if tile.getbbox()]
        m = 4
        box = (max(0, min(b[0] for b in boxes) - m), max(0, min(b[1] for b in boxes) - m),
               max(b[2] for b in boxes) + m, max(b[3] for b in boxes) + m)
        clips[name] = [(tile.crop(box), d) for tile, d in frames]

    def on_bg(tile):
        img = Image.new('RGBA', tile.size, BG)
        img.alpha_composite(tile)
        return img.resize((tile.width * ZOOM, tile.height * ZOOM), Image.NEAREST)

    label_h = 14
    rows = []
    for name, frames in clips.items():
        shots = [on_bg(t) for t, _ in frames]
        shots[0].save(args.out / f'{name}.gif', save_all=True, append_images=shots[1:],
                      duration=[d for _, d in frames], loop=0, disposal=2)
        w, h = shots[0].size
        strip = Image.new('RGBA', (w * len(shots) + 2 * (len(shots) - 1), h + label_h), (12, 14, 13, 255))
        draw = ImageDraw.Draw(strip)
        for i, (shot, (_, d)) in enumerate(zip(shots, frames)):
            x = i * (w + 2)
            strip.paste(shot, (x, label_h))
            draw.text((x + 3, 1), f'{i}  {d}ms', fill=(200, 200, 190, 255))
        strip.save(args.out / f'{name}.png')
        rows.append((name, strip))

    width = max(s.width for _, s in rows) + 70
    sheet_img = Image.new('RGBA', (width, sum(s.height + 6 for _, s in rows)), (12, 14, 13, 255))
    draw = ImageDraw.Draw(sheet_img)
    y = 0
    for name, strip in rows:
        draw.text((4, y + strip.height // 2), name, fill=(220, 220, 210, 255))
        sheet_img.paste(strip, (70, y))
        y += strip.height + 6
    sheet_img.save(args.out / 'all.png')
    print('wrote', args.out, ', '.join(clips))


if __name__ == '__main__':
    main()
