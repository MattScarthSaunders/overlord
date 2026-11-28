"""Palette, frame size and the base body every drawn goblin frame starts from."""

FS = 64
COLS = 10
RES = 2

PAL = {
    'G': (74, 148, 58),     # goblin skin
    't': (132, 136, 142),   # tunic (re-tinted at runtime)
    'b': (130, 84, 45),     # trousers / wood dark
    'W': (235, 237, 233),   # eyes / white
    'K': (150, 44, 44),     # book cover
    'k': (232, 222, 190),   # paper
    'n': (40, 34, 44),      # ink
    'o': (198, 152, 92),    # light wood
    's': (176, 182, 178),   # steel
    'A': (58, 60, 70),      # iron dark
    'a': (104, 108, 120),   # iron light
    'R': (236, 104, 36),    # hot metal
    'Y': (255, 216, 96),    # spark
    'C': (190, 232, 255),   # weld arc
    'L': (31, 71, 37),      # closed eyelid (drawn as a thin line by the remaster)
    'p': (33, 61, 35),      # pursed lips (no grin drawn)
    'e': (120, 118, 112),   # pebble
    'M': (24, 40, 34),      # welding mask lens
    'x': (60, 52, 66),      # a line of writing (drawn as a thin line by the remaster)
    'P': (236, 112, 170),   # bubblegum
    'q': (255, 178, 214),   # bubblegum shine
    'B': (70, 96, 170),     # book, blue
    'u': (60, 130, 110),    # book, teal
    'm': (196, 156, 64),    # book, mustard
    'v': (206, 212, 214),   # motion blur streak
}

# ---------------------------------------------------------------- body parts
# Body without arms, facing right. Origin (26, 25) matches idle frame 0.
BODY = [
    'G......G',
    'GGGG.GGGGGG',
    'GGGGGGGGGGGG',
    '.GGGGGWWGGGW',
    '...GGGWWGGGW',
    '..GGGGGGGGGG',
    '...tttttt',
    '...ttttttt',
    '....ttttt',
    '..ttttttt',
    '.bbbbbbbbb',
    '.bbbbbbbbbb',
    '.bbbb...bbb',
    '..GG.....GG',
    '..G.......G',
]
BODY_X, BODY_Y = 26, 25
