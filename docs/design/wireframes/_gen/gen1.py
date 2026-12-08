import os
from lib import S, C
from main import main_window, chain_items
OUT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def save(name, s):
    open(os.path.join(OUT, name), 'w').write(s.svg())

s, L = main_window(1440, 900, 'mac', title='메인 · 1440×900 · macOS')
save('01-main-1440x900-mac.svg', s)
s, L = main_window(1440, 900, 'win', title='메인 · 1440×900 · Windows', hover_gap=5)
save('02-main-1440x900-win.svg', s)
s, L = main_window(1280, 800, 'mac', side_w=280, title='메인 · 1280×800', items=chain_items(5, 3), sel=4, kind='amp')
save('03-main-1280x800.svg', s)
s, L = main_window(1024, 640, 'win', title='최소 · 1024×640 (Windows 150% 노트북)', items=chain_items(4, 2))
save('04-main-1024x640-min.svg', s)
s, L = main_window(2560, 1440, 'mac', side_w=360, title='메인 · 2560×1440', items=chain_items(6, 3), wide=True, kind='amp', sel=6)
save('05-main-2560x1440.svg', s)
