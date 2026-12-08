import math
from lib import S, C

CHAIN = [
    # (w_in, h_in, label, zone, color, on, knobs)
    (2.6, 4.7, 'SP 컴프', 'pre', C['dyn'], True, 3),
    (2.9, 5.0, 'TS9', 'pre', C['drive'], True, 3),
    (2.4, 6.0, '와우', 'pre', C['filt'], False, 0),
    (10.0, 4.2, 'Deluxe Reverb', 'amp', C['amp'], True, 6),
    (5.4, 5.4, '2x12 캐비닛', 'cab', C['cab'], True, 0),
    (2.9, 5.0, 'DD-3', 'loop', C['delay'], True, 4),
    (3.3, 5.2, '리버브', 'loop', C['reverb'], True, 4),
]


def layout(W, H, plat='mac', fullscreen=False, side_w=300):
    L = {}
    L['winbar'] = 32 if plat == 'win' and not fullscreen else 0
    L['plate'] = 52
    L['floor'] = 168 if H >= 1000 else (140 if H >= 760 else 64)
    L['compact'] = H < 760
    L['top'] = L['winbar'] + L['plate']
    L['avail'] = H - L['top'] - L['floor']
    L['pinned'] = W >= 1280
    L['side'] = side_w if L['pinned'] else 0
    L['x0'] = L['side']
    L['mw'] = W - L['x0']
    L['editor'] = 200 if L['compact'] else max(280, min(640, round(0.5 * L['avail'])))
    L['stage'] = L['avail'] - L['editor']
    return L


def winbar(s, W, active_menu=None):
    s.rect(0, 0, W, 32, fill=C['winbar'])
    s.rect(12, 9, 14, 14, fill=C['ctl2'], r=3)
    s.text(19, 20, 'R', size=9, fill=C['t1'], anchor='middle', weight=700)
    x = 38
    for m in ['파일', '편집', '보기', '리그', '창', '도움말']:
        w = len(m) * 13 + 18
        if m == active_menu:
            s.rect(x, 4, w, 24, fill=C['ctl'], r=4)
        s.text(x + w / 2, 20, m, size=12, fill=C['t1'] if m == active_menu else C['t2'], anchor='middle')
        x += w
    s.text(W / 2, 20, 'RIG — 01-1 TEXAS BLUES ●', size=12, fill=C['t3'], anchor='middle')
    for i, g in enumerate(['—', '☐', '✕']):
        bx = W - 46 * (3 - i)
        if g == '✕':
            pass
        s.text(bx + 23, 21, g, size=12, fill=C['t2'], anchor='middle')
    return x


def plate(s, W, y, plat, L, edited=True, side_open=True, banner=None):
    s.rect(0, y, W, 52, fill=C['plate'])
    s.line(0, y + 52, W, y + 52, stroke='#1B1C1E')
    cy = y + 26
    if plat == 'mac':
        for i, col in enumerate(['#ED6A5E', '#F5BF4F', '#61C554']):
            s.circle(20 + 6 + i * 20, cy, 6, fill=col)
        x = 92
    else:
        x = 12
    # sidebar toggle
    s.rect(x, cy - 14, 28, 28, fill=C['ctl'] if side_open else None, r=4, stroke=None if side_open else C['ctl'])
    s.rect(x + 7, cy - 7, 5, 14, fill=C['t2'], r=1)
    s.rect(x + 13, cy - 7, 8, 14, stroke=C['t2'], r=1)
    x += 44
    # preset nav
    s.btn(x, cy - 14, 26, 28, '◀', fill=C['ctl'], size=10)
    s.btn(x + 28, cy - 14, 26, 28, '▶', fill=C['ctl'], size=10)
    x += 64
    s.rect(x, cy - 17, 300, 34, fill=C['display'], r=3)
    s.text(x + 12, cy + 7, '01-1', size=20, fill=C['edited'] if edited else C['t1'], weight=600, mono_nums=True)
    s.text(x + 70, cy + 6, 'TEXAS BLUES', size=17, fill=C['t1'], weight=600)
    if edited:
        s.circle(x + 200, cy, 4, fill=C['edited'])
    s.text(x + 284, cy + 5, '▾', size=13, fill=C['t2'], anchor='middle')
    s.text(x + 322, cy + 6, '☆', size=17, fill=C['t2'], anchor='middle')
    left_end = x + 340
    # right cluster
    rx = W - (138 if plat == 'win' and L['winbar'] == 0 else 0) - 16
    rx -= 126
    s.rect(rx, cy - 14, 126, 28, fill=C['display'], r=3)
    s.text(rx + 10, cy + 5, '4.3 ms', size=12, fill=C['t1'], mono_nums=True)
    s.text(rx + 66, cy + 5, 'DSP 12%', size=12, fill=C['t2'], mono_nums=True)
    rx -= 48
    s.knob(rx + 16, cy, 13)
    s.text(rx + 16, cy + 24, '마스터', size=9, fill=C['t3'], anchor='middle')
    rx -= 150
    s.meter(rx + 26, cy + 4, 104, 6, 0.55, '출력')
    rx -= 140
    s.meter(rx + 26, cy + 4, 104, 6, 0.72, '입력')
    rx -= 128
    s.seg(rx, cy - 12, ['기타', '베이스'], 0)
    if banner:
        bx = left_end + 16
        s.rect(bx, cy - 14, rx - bx - 16, 28, fill='#4A2320', r=4)
        s.circle(bx + 14, cy, 4, fill=C['clip'])
        s.text(bx + 26, cy + 5, banner, size=12, fill=C['t1'])
    return left_end, rx


def sidebar_presets(s, x, y, w, h, edited=True, compact=False):
    s.rect(x, y, w, h, fill=C['side'])
    s.line(x + w, y, x + w, y + h, stroke='#1B1C1E')
    s.seg(x + 12, y + 10, ['프리셋', '장비'], 0, h=28, size=13, pad=int((w - 24) / 4 - 13))
    s.rect(x + 12, y + 48, w - 24, 28, fill=C['display'], r=4)
    s.text(x + 22, y + 66, '⌕  프리셋 찾기', size=12, fill=C['t3'])
    s.seg(x + 12, y + 86, ['전부', '내 것', '공장', '★'], 0, h=24, size=11, pad=10)
    ry = y + 122
    rows = [('뱅크 01', None), ('01-1', 'TEXAS BLUES'), ('01-2', 'BRIT CRUNCH'), ('01-3', 'MODERN HIGH GAIN'), ('01-4', 'JAZZ CHORUS CLEAN'),
            ('01-5', 'FUZZ & SPRING'), ('01-6', 'DUMBLE LEAD'), ('뱅크 02', None), ('02-1', 'RAT & MUFF'), ('02-2', 'ORANGE CRUNCH'),
            ('02-3', 'FRIEDMAN + DS-1'), ('02-4', 'SWEDE HM-2'), ('02-5', '베이스 · DARKGLASS'), ('02-6', '베이스 · SVT CLEAN'), ('뱅크 03', None), ('03-1', '베이스 · SANSAMP'), ('03-2', '빈 칸')]
    for num, name in rows:
        if ry > y + h - 48:
            break
        if name is None:
            s.text(x + 16, ry + 18, num, size=11, fill=C['t3'], weight=600)
            ry += 26
            continue
        if num == '01-1':
            s.rect(x + 6, ry, w - 12, 28, fill=C['ctl'], r=4)
        s.text(x + 16, ry + 19, num, size=12, fill=(C['edited'] if (edited and num == '01-1') else C['t2']), mono_nums=True)
        s.text(x + 60, ry + 19, name, size=13, fill=C['t3'] if name == '빈 칸' else C['t1'])
        if edited and num == '01-1':
            s.circle(x + w - 40, ry + 14, 3.5, fill=C['edited'])
        if num in ('01-2', '02-1'):
            s.text(x + w - 22, ry + 19, '★', size=12, fill=C['t2'], anchor='middle')
        ry += 30
    s.line(x, y + h - 40, x + w, y + h - 40)
    s.btn(x + 12, y + h - 32, 96, 24, '새 프리셋', size=11)
    s.btn(x + 116, y + h - 32, 80, 24, '가져오기', size=11, fill=None, stroke=C['ctl'])


def chain_items(n_pre=3, n_loop=2):
    pre = [c for c in CHAIN if c[3] == 'pre']
    loop = [c for c in CHAIN if c[3] == 'loop']
    extra_pre = [(2.6, 4.7, f'페달 {i}', 'pre', C['mod'], True, 3) for i in range(max(0, n_pre - 3))]
    extra_loop = [(2.6, 4.7, f'FX {i}', 'loop', C['mod'], True, 3) for i in range(max(0, n_loop - 2))]
    p = (pre + extra_pre)[:n_pre]
    lp = (loop + extra_loop)[:n_loop]
    return p + [CHAIN[3], CHAIN[4]] + lp


def stage(s, x, y, w, h, items=None, sel=1, hover_gap=None, audition=None, max_ppi=90, show_dims=True):
    items = items or chain_items()
    s.rect(x, y, w, h, fill=C['stage'])
    # header labels
    GAP, END, PADX = 16, 40, 16
    cap_h = 30
    room = w - 2 * PADX - 2 * END - GAP * (len(items) + 1)
    ppi_w = room / sum(i[0] for i in items)
    ppi_h = (h - 28 - cap_h - 28) / max(i[1] for i in items)
    ppi = min(ppi_w, ppi_h, max_ppi)
    row_w = sum(i[0] for i in items) * ppi + GAP * (len(items) + 1) + 2 * END
    cx = x + (w - row_w) / 2
    base = y + 28 + (h - 28 - cap_h) / 2 + max(i[1] for i in items) * ppi / 2
    # IN
    s.rect(cx + 4, base - 40, 32, 22, fill=C['display'], r=3)
    s.text(cx + 20, base - 25, 'IN', size=10, fill=C['t2'], anchor='middle')
    cx += END
    zone_x = {}
    for gi, it in enumerate(items):
        # gap
        if hover_gap == gi:
            s.rect(cx + 1, base - 60, GAP + 12, 40, fill=C['ctl'], r=4)
            s.text(cx + GAP / 2 + 7, base - 35, '+', size=16, fill=C['t1'], anchor='middle')
            cx += 12
        else:
            s.line(cx, base - 30, cx + GAP, base - 30, stroke='#55595E', sw=2)
        cx += GAP
        bw, bh = it[0] * ppi, it[1] * ppi
        zone_x.setdefault(it[3], cx)
        is_aud = audition is not None and gi == audition
        s.photo(cx, base - bh, bw, bh, label=('들어 보는 중' if is_aud else ''), sel=(gi == sel), off=not it[5], knobs=it[6], dashed=is_aud)
        # caption
        s.led(cx + 6, base + 16, it[4], on=it[5], r=3.5)
        nm = it[2] if bw > 70 else it[2][:4]
        s.text(cx + 15, base + 20, nm, size=12 if bw > 56 else 10, fill=C['t1'] if gi == sel else C['t2'], weight=600 if gi == sel else 400)
        cx += bw
    s.line(cx, base - 30, cx + GAP, base - 30, stroke='#55595E', sw=2)
    cx += GAP
    s.rect(cx + 4, base - 40, 36, 22, fill=C['display'], r=3)
    s.text(cx + 22, base - 25, 'OUT', size=10, fill=C['t2'], anchor='middle')
    for z, lab in (('pre', '앰프 앞'), ('amp', '앰프 · 캐비닛'), ('loop', '앰프 뒤')):
        if z in zone_x:
            s.text(zone_x[z], y + 20, lab, size=11, fill=C['t3'])
    return ppi


def editor(s, x, y, w, h, compact=False, kind='pedal', n_params=9, wide=False, show_dims=False):
    s.rect(x, y, w, h, fill=C['panel'])
    s.line(x, y, x + w, y, stroke='#1B1C1E')
    hh = 40 if compact else 44
    cy = y + hh / 2
    # power switch
    s.rect(x + 16, cy - 10, 34, 20, fill=C['ok'] if True else C['ctl'], r=10, op=0.9)
    s.circle(x + 40, cy, 7, fill=C['t1'])
    names = {'pedal': ('Ibanez', 'TS9 Tube Screamer', '오버드라이브', C['drive'], '회로 · 캡처 3개 섞음'),
             'amp': ('Fender', "'65 Deluxe Reverb", '앰프', C['amp'], 'NAM 캡처 · 만든 사람 ○○ · Powered by TONE3000'),
             'cab': ('Marshall', '1960A 4x12', '캐비닛', C['cab'], 'IR · G12M 25 · SM57'),
             'capture': ('내 캡처', 'Klon 복각 · 12시', '캡처 파일', C['capture'], 'AIDA-X · 48 kHz · 지연 0 ms')}
    br, nm, cat, col, src = names[kind]
    s.led(x + 66, cy, col, r=4)
    s.text(x + 78, cy + 4, cat, size=12, fill=C['t2'])
    s.text(x + 78 + len(cat) * 13 + 10, cy + 5, br, size=13, fill=C['t2'])
    s.text(x + 78 + len(cat) * 13 + 10 + len(br) * 8 + 8, cy + 5, nm, size=15, fill=C['t1'], weight=600)
    sx = x + 78 + len(cat) * 13 + 10 + len(br) * 8 + 8 + len(nm) * 8.6 + 16
    s.rect(sx, cy - 11, len(src) * 7.2 + 20, 22, fill=C['display'], r=11)
    s.text(sx + 10, cy + 4, src, size=11, fill=C['t2'])
    bx = x + w - 16
    for lab in ['⋯', '장비 바꾸기', '소리 고르기']:
        bw = 28 if lab == '⋯' else len(lab) * 12 + 20
        bx -= bw
        s.btn(bx, cy - 12, bw, 24, lab, size=12)
        bx -= 8
    s.line(x, y + hh, x + w, y + hh, stroke=C['line'])
    by = y + hh
    bh = h - hh
    knob_x = x + 24
    if not compact:
        pw = min(0.4 * w, 760 if wide else 460)
        aspect = {'pedal': 2.9 / 5.0, 'amp': 2.4, 'cab': 1.0, 'capture': 2.9 / 5.0}[kind]
        ph = bh - 40
        pwid = ph * aspect
        if pwid > pw - 32:
            pwid = pw - 32
            ph = pwid / aspect
        px = x + 16 + (pw - pwid) / 2
        py = by + (bh - ph) / 2
        s.photo(px, py, pwid, ph, label='큰 사진 · 노브 직접 돌림', knobs=3 if kind != 'cab' else 0)
        s.line(x + pw, by + 16, x + pw, by + bh - 16)
        knob_x = x + pw + 24
    area = x + w - 24 - knob_x
    cell = 112 if wide else 88
    per = min(12 if wide else 8, int(area // cell))
    names_k = {'pedal': ['DRIVE', 'TONE', 'LEVEL', '모드', '입력', 'BASS', 'MID', 'TREBLE', '믹스'],
               'amp': ['GAIN', 'BASS', 'MID', 'TREBLE', 'PRESENCE', 'MASTER', '입력', '게이트'],
               'cab': ['로우컷', '하이컷', '레벨', '섞기'],
               'capture': ['입력', 'DRIVE', 'TONE', 'BASS', 'MID', 'TREBLE', '출력']}[kind]
    names_k = names_k[:n_params] if kind == 'pedal' else names_k
    shown = names_k[:per]
    ky = by + (bh) / 2 + (0 if compact else -6)
    if kind == 'cab' and not compact:
        # IR list
        s.rect(knob_x, by + 16, area * 0.42, bh - 32, fill=C['display'], r=4)
        for i, ir in enumerate(['G12M 25 · SM57 · 가운데', 'G12M 25 · SM57 · 가장자리', 'V30 · MD421', '내 IR 파일…']):
            if by + 40 + i * 28 > by + bh - 24:
                break
            if i == 0:
                s.rect(knob_x + 4, by + 22 + i * 28, area * 0.42 - 8, 26, fill=C['ctl'], r=3)
            s.text(knob_x + 14, by + 40 + i * 28, ir, size=12, fill=C['t1'] if i == 0 else C['t2'])
        knob_x2 = knob_x + area * 0.42 + 16
        cell = min(cell, (area * 0.58 - 24) / 4)
        for i, n in enumerate(shown):
            s.knob(knob_x2 + cell * i + cell / 2, ky, 24, n, ['80 Hz', '8.0 k', '0.0 dB', '0%'][i], val=0.3 + 0.1 * i)
        return
    for i, n in enumerate(shown):
        s.knob(knob_x + cell * i + cell / 2, ky, (36 if wide else 26) if not compact else 22, n, f'{(i * 1.3 + 3) % 10:.1f}', val=((i * 0.17 + 0.3) % 1), focus=(i == 0))
    if len(names_k) > per:
        pages = math.ceil(len(names_k) / per)
        for p in range(pages):
            s.circle(knob_x + per * cell / 2 - (pages - 1) * 7 + p * 14, by + bh - 14, 3.5, fill=C['t1'] if p == 0 else C['ctl2'])


def floor(s, y, W, h, mode='stomp', bpm=True, labels=None):
    s.rect(0, y, W, h, fill=C['floor'])
    s.line(0, y, W, y, stroke='#1B1C1E')
    pad, gg = 16, 24
    cw = (W - 2 * pad - 2 * gg) / 10
    stomp = [('SP 컴프', '컴프', C['dyn'], True), ('TS9', '오버드라이브', C['drive'], True), ('와우', '와우', C['filt'], False),
             ('DD-3', '딜레이', C['delay'], True), ('리버브', '리버브', C['reverb'], True), ('+', '연결하기', C['util'], False)]
    scene = [(f'장면 {i + 1}', ['클린', '크런치', '리드', '솔로', '앰비언트', '—'][i], C['tone'], i == 1) for i in range(6)]
    preset = [(f'01-{i + 1}', ['TEXAS BLUES', 'BRIT CRUNCH', 'MODERN HIGH', 'JAZZ CLEAN', 'FUZZ & SPRING', 'DUMBLE LEAD'][i], C['tone'], i == 0) for i in range(6)]
    looper = [('녹음', '덧녹음', C['clip'], True), ('재생', '정지', C['ok'], True), ('되돌리기', '', C['util'], False), ('반 속도', '', C['util'], False), ('거꾸로', '', C['util'], False), ('지우기', '길게', C['util'], False)]
    mid = labels or {'stomp': stomp, 'scene': scene, 'preset': preset, 'looper': looper}[mode]
    modes = {'stomp': '스톰프', 'scene': '장면', 'preset': '프리셋', 'looper': '루퍼'}
    cells = [('뱅크 ▼', '', C['util'], False), ('뱅크 ▲', '', C['util'], False)] + mid + [('♩ 120' if bpm else 'TAP', '길게 누르면 튜너', C['clip'], True), (modes[mode], '모드 바꾸기', C['util'], False)]
    keys = ['', '', '1', '2', '3', '4', '5', '6', 'T', '']
    compact = h < 100
    for i, (a, b, col, on) in enumerate(cells):
        gx = pad + i * cw + (gg if i >= 2 else 0) + (gg if i >= 8 else 0)
        stw = cw - 12
        sh = 48 if h >= 168 else 40
        sy = y + (8 if compact else 12)
        s.rect(gx + 6, sy, stw, sh, fill=C['display'], r=3)
        if on and i >= 2:
            s.rect(gx + 6, sy, stw, sh, stroke=col, r=3, sw=1, op=0.55)
        s.text(gx + 14, sy + 19, a, size=15 if h >= 168 else 14, fill=C['t1'] if (on or i < 2 or i == 9) else C['t3'], weight=600)
        if b:
            s.text(gx + 14, sy + sh - 9, b, size=11, fill=C['t2'])
        if keys[i]:
            s.text(gx + stw, sy + 16, keys[i], size=10, fill=C['t3'], anchor='end')
        if compact:
            continue
        ly = sy + sh + 12
        s.led(gx + 6 + stw / 2, ly, col, on=on, r=4)
        cr = 28 if h >= 168 else 22
        ccy = y + h - cr - 12
        s.circle(gx + 6 + stw / 2, ccy, cr, fill='#8E9399', stroke='#5A5F65', sw=2)
        s.circle(gx + 6 + stw / 2, ccy, cr * 0.62, fill='#B3B8BE')
    # group separators
    for gx in (pad + 2 * cw + gg / 2, pad + 8 * cw + gg * 1.5):
        s.line(gx, y + 12, gx, y + h - 12, stroke='#34363A')


def main_window(W, H, plat='mac', side_tab='presets', edited=True, items=None, sel=1, hover_gap=None, kind='pedal', mode='stomp',
                side_w=300, dims=True, title='', banner=None, wide=False, overlay=None):
    L = layout(W, H, plat, side_w=side_w)
    s = S(W + (150 if dims else 0), H, title)
    s.rect(0, 0, s.w, H, fill='#FFFFFF')
    s.rect(0, 0, W, H, fill=C['chassis'])
    if L['winbar']:
        winbar(s, W)
    plate(s, W, L['winbar'], plat, L, edited=edited, side_open=L['pinned'], banner=banner)
    top = L['top']
    if L['pinned']:
        if side_tab == 'presets':
            sidebar_presets(s, 0, top, L['side'], L['avail'], edited=edited)
        elif callable(side_tab):
            side_tab(s, 0, top, L['side'], L['avail'])
    ppi = stage(s, L['x0'], top, L['mw'], L['stage'], items=items, sel=sel, hover_gap=hover_gap)
    editor(s, L['x0'], top + L['stage'], L['mw'], L['editor'], compact=L['compact'], kind=kind, wide=wide)
    floor(s, H - L['floor'], W, L['floor'], mode=mode)
    if overlay:
        overlay(s, L)
    if dims:
        x = W + 50
        s.dim(x, L['winbar'], x, top, f"{L['plate']}", side='v')
        s.dim(x, top, x, top + L['stage'], f"무대 {L['stage']}", side='v')
        s.dim(x, top + L['stage'], x, top + L['stage'] + L['editor'], f"편집 {L['editor']}", side='v')
        s.dim(x, H - L['floor'], x, H, f"발판 {L['floor']}", side='v')
        if L['pinned']:
            s.dim(0, top + L['avail'] - 6, L['side'], 0, f"사이드바 {L['side']}")
        s.note(L['x0'] + 12, top + L['stage'] - 10, f"사진 배율 {ppi:.0f} px/인치 · 블록 {len(items or chain_items())}개")
        if L['winbar']:
            s.dim(x + 50, 0, x + 50, 32, '32', side='v')
    return s, L
