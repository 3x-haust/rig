import os
from lib import S, C
from main import main_window, chain_items, layout, editor, stage, floor, plate

OUT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def save(name, s):
    open(os.path.join(OUT, name), 'w').write(s.svg())


def sidebar_gear(s, x, y, w, h, audition=True, ctx='+ 자리: 앰프 뒤 3번째'):
    s.rect(x, y, w, h, fill=C['side'])
    s.line(x + w, y, x + w, y + h, stroke='#1B1C1E')
    s.seg(x + 12, y + 10, ['프리셋', '장비'], 1, h=28, size=13, pad=int((w - 24) / 4 - 13))
    # context banner
    s.rect(x + 12, y + 46, w - 24, 26, fill=C['display'], r=4)
    s.circle(x + 24, y + 59, 3.5, fill=C['sel'])
    s.text(x + 34, y + 63, ctx, size=12, fill=C['t1'])
    s.text(x + w - 22, y + 63, '✕', size=11, fill=C['t2'], anchor='middle')
    s.rect(x + 12, y + 80, w - 24, 28, fill=C['display'], r=4, stroke=C['focus'], sw=2)
    s.text(x + 22, y + 98, '⌕  delay', size=12, fill=C['t1'])
    s.text(x + w - 24, y + 98, '⌘F', size=10, fill=C['t3'], anchor='end')
    s.seg(x + 12, y + 116, ['기타', '베이스', '전체'], 0, h=24, size=11, pad=10)
    s.btn(x + w - 96, y + 116, 84, 24, '필터 2 ▾', size=11, fill=C['ctl'])
    # chips
    cx = x + 12
    for chip in ['★ 즐겨찾기', '최근', '실제 캡처', '사진 노브']:
        cw = len(chip) * 11 + 16
        s.rect(cx, y + 148, cw, 22, r=11, fill=C['ctl'] if chip == '실제 캡처' else None, stroke=C['ctl'])
        s.text(cx + cw / 2, y + 163, chip, size=11, fill=C['t1'] if chip == '실제 캡처' else C['t2'], anchor='middle')
        cx += cw + 6
    # category column + list
    ty = y + 180
    s.line(x, ty, x + w, ty)
    cw = 104
    cats = [('전부', 412, None), ('공간계', None, 'h'), ('딜레이', 286, C['delay']), ('리버브', 97, C['reverb']), ('루퍼', 29, C['delay']),
            ('드라이브', None, 'h'), ('부스트', 0, C['drive']), ('오버드라이브', 0, C['drive']), ('모듈레이션', None, 'h'), ('코러스', 0, C['mod'])]
    cy = ty + 8
    for name, n, col in cats:
        if col == 'h':
            s.text(x + 12, cy + 14, name, size=10, fill=C['t3'], weight=600)
            cy += 22
            continue
        if name == '딜레이':
            s.rect(x + 4, cy, cw - 8, 24, fill=C['ctl'], r=3)
        if col:
            s.circle(x + 14, cy + 12, 3, fill=col)
        s.text(x + 22, cy + 16, name, size=12, fill=C['t1'] if n else C['t3'])
        if n is not None:
            s.text(x + cw - 10, cy + 16, str(n), size=10, fill=C['t3'], anchor='end', mono_nums=True)
        cy += 26
    s.line(x + cw, ty, x + cw, y + h - 120)
    lx = x + cw + 6
    lw = w - cw - 12
    rows = [('BOSS', 'DD-3 Digital Delay', '캡처 2', True), ('MXR', 'Carbon Copy', '캡처 4', False), ('Strymon', 'TimeLine', '', False),
            ('Electro-Harmonix', 'Memory Man', '캡처 1', False), ('TC Electronic', 'Flashback 2', '', False), ('Way Huge', 'Supa-Puss', '', False),
            ('Catalinbread', 'Echorec', '캡처 1', False)]
    ry = ty + 6
    for i, (br, nm, cap, sel) in enumerate(rows):
        if ry > y + h - 176:
            break
        if sel:
            s.rect(lx - 2, ry, lw + 4, 48, fill=C['ctl'], r=4)
        s.photo(lx + 4, ry + 6, 26, 36, label='')
        s.text(lx + 38, ry + 20, br, size=10, fill=C['t3'])
        s.text(lx + 38, ry + 36, nm, size=12, fill=C['t1'])
        if cap:
            s.text(lx + lw - 4, ry + 20, cap, size=10, fill=C['capture'], anchor='end')
        if i == 1:
            s.text(lx + lw - 4, ry + 38, '★', size=11, fill=C['t2'], anchor='end')
        ry += 52
    # preview card
    py = y + h - 120
    s.line(x, py, x + w, py)
    s.photo(x + 12, py + 12, 54, 80, label='')
    s.text(x + 76, py + 26, 'BOSS DD-3 Digital Delay', size=12, fill=C['t1'], weight=600)
    s.text(x + 76, py + 44, '딜레이 · 디지털 · 사진 노브', size=11, fill=C['t2'])
    s.text(x + 76, py + 60, '소리: 회로 + 캡처 2개', size=11, fill=C['t2'])
    s.btn(x + 76, py + 72, 96, 26, '넣기  ↵', fill=C['sel'], color='#1A1B1D', size=12, weight=600)
    s.btn(x + 178, py + 72, 64, 26, '취소  esc', size=11, fill=None, stroke=C['ctl'])


def gear_browser():
    def side(s, x, y, w, h):
        sidebar_gear(s, x, y, w, h)
    items = chain_items(3, 3)
    s, L = main_window(1440, 900, 'mac', side_tab=side, items=items, sel=7, title='장비 브라우저 · 들어 보기',
                       kind='pedal', edited=True)
    # audition marker
    s.note(L['x0'] + 16, L['top'] + L['stage'] - 28, '들어 보는 중: 고른 자리에 임시로 들어가 소리가 바로 바뀜 · ↵ 넣기 · esc 원래대로', size=12)
    s.callout(1, 160, 70 + 52)
    s.callout(2, 296, 150 + 52)
    s.callout(3, 220, 600 + 52 + 160)
    save('07-gear-browser.svg', s)


def sheet(s, W, H, top, w, h):
    s.rect(0, top, W, H - top, fill=C['scrim'])
    x = (W - w) / 2
    y = top + 40
    s.rect(x + 2, y + 6, w, h, fill='#000', r=10, op=0.35)
    s.rect(x, y, w, h, fill=C['panel'], r=10, stroke='#45484D')
    return x, y


def first_run():
    W, H = 1440, 900
    s = S(W, H, '첫 실행 · 소리 나게 하기')
    s.rect(0, 0, W, H, fill=C['chassis'])
    L = layout(W, H)
    plate(s, W, 0, 'mac', L, edited=False)
    stage(s, L['x0'], L['top'], L['mw'], L['stage'])
    editor(s, L['x0'], L['top'] + L['stage'], L['mw'], L['editor'])
    floor(s, H - L['floor'], W, L['floor'])
    x, y = sheet(s, W, H, 52, 720, 560)
    # steps
    steps = ['장치', '기타 단자', '입력 크기', '소리 확인']
    sx = x + 32
    for i, st in enumerate(steps):
        on = i == 2
        done = i < 2
        s.circle(sx + 10, y + 36, 10, fill=C['sel'] if on else (C['ctl2'] if done else None), stroke=C['ctl2'])
        s.text(sx + 10, y + 40, '✓' if done else str(i + 1), size=11, fill='#1A1B1D' if on else C['t1'], anchor='middle', weight=700)
        s.text(sx + 26, y + 41, st, size=13, fill=C['t1'] if on else C['t2'], weight=600 if on else 400)
        sx += 160
    s.line(x, y + 64, x + 720, y + 64)
    s.text(x + 32, y + 104, '기타를 가장 세게 쳐 보세요', size=22, fill=C['t1'], weight=600)
    s.text(x + 32, y + 130, '미터가 초록 칸 안에 들어오면 돼요. 빨간 칸까지 가면 인터페이스의 게인을 줄여 주세요.', size=13, fill=C['t2'])
    # big meter
    mx, my, mw = x + 32, y + 170, 656
    s.rect(mx, my, mw, 28, fill=C['display'], r=4)
    s.rect(mx + mw * 0.55, my, mw * 0.25, 28, fill=C['ok'], op=0.18)
    s.rect(mx + 2, my + 2, mw * 0.68, 24, fill=C['ok'], r=3)
    s.line(mx + mw * 0.72, my - 4, mx + mw * 0.72, my + 32, stroke=C['t1'], sw=2)
    for db, f in (('-48', 0.1), ('-24', 0.4), ('-12', 0.55), ('-6', 0.8), ('0 dBFS', 1.0)):
        s.text(mx + mw * f, my + 46, db, size=10, fill=C['t3'], anchor='middle')
    s.text(mx + mw * 0.675, my - 10, '좋아요', size=12, fill=C['ok'], anchor='middle', weight=600)
    s.circle(mx + mw + 12, my + 14, 5, fill='#3A3D41')
    # trim
    s.knob(x + 80, y + 300, 26, '입력 트림', '+4.5 dB', 0.6)
    s.btn(x + 140, y + 286, 170, 30, '자동으로 맞추기 (5초)', size=12)
    s.text(x + 324, y + 306, '5초 동안 쳐 주면 트림을 맞춰 줘요', size=12, fill=C['t2'])
    # info rows
    s.rect(x + 32, y + 370, 656, 70, fill=C['display'], r=4)
    s.text(x + 48, y + 396, '장치  Scarlett 2i2 4th Gen · 입력 1 (Inst) · 48 kHz · 버퍼 128', size=12, fill=C['t2'])
    s.text(x + 48, y + 420, '지연  왕복 약 6.1 ms', size=12, fill=C['t2'])
    s.btn(x + 32, y + 500, 120, 32, '기타 없이 둘러보기', size=12, fill=None, stroke=C['ctl'])
    s.btn(x + 720 - 32 - 200, y + 500, 90, 32, '이전', size=13, fill=C['ctl'])
    s.btn(x + 720 - 32 - 100, y + 500, 100, 32, '다음', size=13, fill=C['sel'], color='#1A1B1D', weight=600)
    # step thumbnails as notes
    nx = 40
    s.note(nx, H - 30, '1 장치: 드라이버(Win)·입력/출력 장치·샘플레이트·버퍼 → 시험음   2 기타 단자: 채널별 미터, 튕기면 움직이는 칸을 고름   3 입력 크기   4 소리 확인: 첫 프리셋으로 치기·헤드폰 경고·악기 고르기', size=12)
    save('06-first-run.svg', s)


def editors():
    W = 1140
    blocks = [('pedal', '페달 · 사진 노브 있음'), ('amp', '앰프 · 사진 노브 + 캡처 섞기'), ('cab', '캐비닛 · IR 고르기'), ('capture', '캡처 파일 (NAM·AIDA-X·Proteus)')]
    H = 40 + len(blocks) * (354 + 40) + 400
    s = S(W + 40, H, '편집 패널 변형')
    s.rect(0, 0, s.w, H, fill='#FFFFFF')
    y = 20
    for kind, lab in blocks:
        s.text(20, y + 14, lab, size=14, fill='#222', weight=600)
        editor(s, 20, y + 24, W, 354, kind=kind)
        y += 354 + 40
    # multi-select
    s.text(20, y + 14, '여러 블록 골랐을 때', size=14, fill='#222', weight=600)
    s.rect(20, y + 24, W, 120, fill=C['panel'])
    s.text(40, y + 64, '블록 3개 골라짐', size=15, fill=C['t1'], weight=600)
    s.text(40, y + 88, 'SP 컴프 · TS9 · 와우', size=12, fill=C['t2'])
    bx = 40
    for b in ['모두 켜기', '모두 끄기', '복사', '복제', '빼기']:
        bw = len(b) * 12 + 24
        s.btn(bx, y + 104, bw, 26, b, size=12)
        bx += bw + 8
    s.text(W - 10, y + 64, '노브는 하나만 고르면 다시 보여요', size=12, fill=C['t3'], anchor='end')
    # compact
    y += 160
    s.text(20, y + 14, '짧은 창 (높이 < 760): 큰 사진 없이 노브만', size=14, fill='#222', weight=600)
    editor(s, 20, y + 24, W, 120 + 80, compact=True)
    save('08-editors.svg', s)


def tuner_etc():
    W, H = 1440, 900
    L = layout(W, H)
    s = S(W, H, '튜너 · 메트로놈 · 루퍼')
    s.rect(0, 0, W, H, fill=C['chassis'])
    plate(s, W, 0, 'mac', L, edited=False)
    from main import sidebar_presets
    sidebar_presets(s, 0, L['top'], L['side'], L['avail'], edited=False)
    # tuner overlay on stage
    x0, y0, mw, sh = L['x0'], L['top'], L['mw'], L['stage']
    s.rect(x0, y0, mw, sh, fill=C['display'])
    cx = x0 + mw / 2
    s.text(cx, y0 + 150, 'A', size=110, fill=C['t1'], anchor='middle', weight=600)
    s.text(cx + 52, y0 + 110, '2', size=26, fill=C['t2'])
    # cents bar
    bw = 720
    bx = cx - bw / 2
    by = y0 + 200
    for i in range(-50, 51, 5):
        tx = bx + (i + 50) / 100 * bw
        s.line(tx, by, tx, by + (22 if i % 25 == 0 else 12), stroke=C['t3'], sw=1.5 if i % 25 == 0 else 1)
    s.rect(cx - 0.02 * bw, by - 6, 0.04 * bw, 36, fill=C['ok'], op=0.18)
    s.rect(bx + 0.47 * bw - 3, by - 10, 6, 44, fill=C['drive'], r=2)
    s.text(bx, by + 46, '−50', size=11, fill=C['t3'], anchor='middle')
    s.text(cx, by + 46, '0', size=11, fill=C['t3'], anchor='middle')
    s.text(bx + bw, by + 46, '+50', size=11, fill=C['t3'], anchor='middle')
    s.text(cx, by + 76, '−3 센트 · 109.8 Hz', size=14, fill=C['t2'], anchor='middle', mono_nums=True)
    # strings
    sx = cx - 3 * 56
    for i, n in enumerate(['E', 'A', 'D', 'G', 'B', 'E']):
        s.rect(sx + i * 56, y0 + sh - 50, 44, 28, fill=C['ctl'] if n == 'A' and i == 1 else None, stroke=C['ctl'], r=4)
        s.text(sx + i * 56 + 22, y0 + sh - 31, n, size=13, fill=C['t1'], anchor='middle')
    s.text(x0 + 20, y0 + 28, '튜너', size=15, fill=C['t1'], weight=600)
    s.text(x0 + 70, y0 + 28, '소리 꺼짐 (튜닝 중)', size=12, fill=C['t2'])
    s.btn(x0 + mw - 230, y0 + 12, 100, 26, '기준 A 440', size=12)
    s.btn(x0 + mw - 120, y0 + 12, 100, 26, '닫기  T', size=12)
    # editor area: looper panel
    ey = y0 + sh
    s.rect(x0, ey, mw, L['editor'], fill=C['panel'])
    s.line(x0, ey, x0 + mw, ey, stroke='#1B1C1E')
    s.text(x0 + 20, ey + 28, '루퍼', size=15, fill=C['t1'], weight=600)
    s.text(x0 + 70, ey + 28, '앰프 뒤 · 최대 60초 · v1.1', size=12, fill=C['t2'])
    s.rect(x0 + 20, ey + 56, mw - 40, 120, fill=C['display'], r=4)
    import math
    for i in range(0, int(mw - 60), 4):
        a = 30 * abs(math.sin(i / 23.0)) * (0.6 + 0.4 * math.sin(i / 97.0))
        s.line(x0 + 30 + i, ey + 116 - a, x0 + 30 + i, ey + 116 + a, stroke='#5E6E66')
    s.line(x0 + 20 + (mw - 40) * 0.42, ey + 56, x0 + 20 + (mw - 40) * 0.42, ey + 176, stroke=C['t1'], sw=2)
    s.text(x0 + 30, ey + 200, '0:07.4 / 0:16.0 · 4마디 · ♩120', size=13, fill=C['t2'], mono_nums=True)
    # metronome popover from TAP strip
    pf = H - L['floor']
    px, py = W - 16 - 2 * ((W - 32 - 48) / 10) - 24 - 150, pf - 250
    s.rect(px + 2, py + 6, 300, 236, fill='#000', r=8, op=0.35)
    s.rect(px, py, 300, 236, fill=C['pop'], r=8, stroke='#4A4D52')
    s.text(px + 16, py + 28, '메트로놈', size=14, fill=C['t1'], weight=600)
    s.rect(px + 230, py + 14, 54, 22, r=11, fill=C['ok'])
    s.circle(px + 272, py + 25, 8, fill=C['t1'])
    s.rect(px + 16, py + 46, 268, 56, fill=C['display'], r=4)
    s.text(px + 30, py + 86, '120', size=36, fill=C['t1'], weight=600, mono_nums=True)
    s.text(px + 104, py + 86, 'BPM', size=12, fill=C['t2'])
    s.btn(px + 196, py + 60, 76, 28, '탭  T', size=12)
    s.text(px + 16, py + 128, '박자', size=12, fill=C['t2'])
    s.seg(px + 70, py + 112, ['4/4', '3/4', '6/8', '…'], 0, h=24, size=11, pad=10)
    s.text(px + 16, py + 160, '강세', size=12, fill=C['t2'])
    for i in range(4):
        s.rect(px + 70 + i * 34, py + 146, 28, 22, fill=C['sel'] if i == 0 else C['ctl2'], r=3)
    s.text(px + 16, py + 194, '소리', size=12, fill=C['t2'])
    s.seg(px + 70, py + 178, ['클릭', '우드', '하이햇'], 0, h=24, size=11, pad=10)
    s.text(px + 16, py + 224, '음량', size=12, fill=C['t2'])
    s.rect(px + 70, py + 216, 200, 4, fill=C['ctl2'], r=2)
    s.circle(px + 190, py + 218, 7, fill=C['t1'])
    floor(s, pf, W, L['floor'], mode='looper')
    s.note(x0 + 20, pf - 12, '발판 MODE → 루퍼: 스위치 6개가 녹음·재생·되돌리기·반 속도·거꾸로·지우기로 바뀜', size=12)
    save('09-tuner-metronome-looper.svg', s)


def settings_window(s, x, y, w, h, plat, tab, body):
    s.rect(x + 3, y + 8, w, h, fill='#000', r=10, op=0.3)
    s.rect(x, y, w, h, fill=C['panel'], r=10, stroke='#45484D')
    if plat == 'mac':
        for i, col in enumerate(['#ED6A5E', '#5A5D61', '#5A5D61']):
            s.circle(x + 20 + i * 20, y + 18, 6, fill=col)
        s.text(x + w / 2, y + 22, tab, size=13, fill=C['t1'], anchor='middle', weight=600)
        ty = y + 36
    else:
        s.text(x + 14, y + 21, f'설정 — {tab}', size=12, fill=C['t2'])
        s.text(x + w - 23, y + 21, '✕', size=12, fill=C['t2'], anchor='middle')
        s.text(x + w - 69, y + 21, '—', size=12, fill=C['t3'], anchor='middle')
        ty = y + 32
    tabs = ['오디오', 'MIDI', '화면', '라이브러리', '계정']
    tw = 84
    tx = x + (w - tw * len(tabs)) / 2
    for t in tabs:
        if t == tab:
            s.rect(tx + 4, ty + 4, tw - 8, 48, fill=C['ctl'], r=6)
        s.rect(tx + tw / 2 - 9, ty + 12, 18, 16, stroke=C['t2'], r=3)
        s.text(tx + tw / 2, ty + 44, t, size=11, fill=C['t1'] if t == tab else C['t2'], anchor='middle')
        tx += tw
    s.line(x, ty + 58, x + w, ty + 58)
    body(s, x, ty + 58, w, h - (ty + 58 - y))


def row(s, x, y, label, ctrl_w=300, value='', note=None, lw=170, kind='pop'):
    s.text(x + lw - 12, y + 17, label, size=13, fill=C['t2'], anchor='end')
    if kind == 'pop':
        s.rect(x + lw, y, ctrl_w, 26, fill=C['ctl'], r=5)
        s.text(x + lw + 10, y + 17, value, size=13, fill=C['t1'])
        s.text(x + lw + ctrl_w - 14, y + 17, '⌄', size=12, fill=C['t2'], anchor='middle')
    elif kind == 'text':
        s.text(x + lw, y + 17, value, size=13, fill=C['t1'])
    if note:
        s.text(x + lw, y + 42, note, size=11, fill=C['t3'])


def settings():
    s = S(1640, 1310, '설정 창')
    s.rect(0, 0, s.w, s.h, fill='#FFFFFF')

    def audio_mac(s, x, y, w, h):
        cy = y + 24
        row(s, x + 20, cy, '입력 장치', value='Scarlett 2i2 4th Gen'); cy += 38
        row(s, x + 20, cy, '기타 단자', ctrl_w=180, value='입력 1 (Inst)')
        s.meter(x + 20 + 170 + 194, cy + 10, 120, 6, 0.5); cy += 38
        row(s, x + 20, cy, '출력 장치', value='Scarlett 2i2 4th Gen'); cy += 38
        row(s, x + 20, cy, '출력 단자', ctrl_w=180, value='출력 1·2'); cy += 38
        row(s, x + 20, cy, '샘플레이트', ctrl_w=180, value='48 kHz (권장)'); cy += 38
        row(s, x + 20, cy, '버퍼', ctrl_w=180, value='128 샘플 (권장)', note='끊기면 256으로 올려요'); cy += 56
        s.line(x + 20, cy, x + w - 20, cy); cy += 16
        row(s, x + 20, cy, '지연', kind='text', value='왕복 약 6.1 ms  (입력 2.9 + 출력 2.9 + 처리 0.3)'); cy += 30
        s.btn(x + 190, cy, 110, 26, '실제로 재기', size=12)
        s.text(x + 312, cy + 17, '출력을 케이블로 입력에 이으면 딸깍 소리로 재요', size=11, fill=C['t3']); cy += 40
        row(s, x + 20, cy, '입력 트림', kind='text', value='')
        s.rect(x + 190, cy + 10, 200, 4, fill=C['ctl2'], r=2); s.circle(x + 300, cy + 12, 7, fill=C['t1'])
        s.text(x + 404, cy + 17, '+4.5 dB', size=12, fill=C['t1'], mono_nums=True)
        s.btn(x + 470, cy, 110, 26, '자동으로 맞추기', size=12); cy += 40
        s.btn(x + 190, cy, 90, 26, '시험음', size=12)
        s.text(x + 292, cy + 17, '1초 · 440 Hz · −20 dBFS', size=11, fill=C['t3'])

    def audio_win(s, x, y, w, h):
        cy = y + 24
        row(s, x + 20, cy, '드라이버', ctrl_w=180, value='ASIO (권장)'); cy += 38
        row(s, x + 20, cy, 'ASIO 장치', value='Focusrite USB ASIO')
        s.btn(x + 20 + 170 + 308, cy, 120, 26, 'ASIO 제어판 열기', size=12); cy += 38
        row(s, x + 20, cy, '기타 단자', ctrl_w=180, value='입력 1 (Inst)')
        s.meter(x + 20 + 170 + 194, cy + 10, 120, 6, 0.5); cy += 38
        row(s, x + 20, cy, '출력 단자', ctrl_w=180, value='출력 1·2'); cy += 38
        row(s, x + 20, cy, '샘플레이트', ctrl_w=180, value='48 kHz (권장)'); cy += 38
        row(s, x + 20, cy, '버퍼', ctrl_w=180, value='128 샘플', note='ASIO 제어판에서 정해요 (여기선 바꿀 수 없음)'); cy += 56
        s.line(x + 20, cy, x + w - 20, cy); cy += 16
        row(s, x + 20, cy, '지연', kind='text', value='왕복 약 7.3 ms  (입력 2.9 + 출력 4.1 + 처리 0.3)'); cy += 40
        s.rect(x + 20, cy, w - 40, 54, fill='#3A3220', r=6)
        s.circle(x + 36, cy + 18, 4, fill=C['drive'])
        s.text(x + 48, cy + 22, 'WASAPI는 지연이 커요(보통 20 ms 넘음). ASIO 드라이버가 있으면 ASIO를 쓰세요.', size=12, fill=C['t1'])
        s.text(x + 48, cy + 42, '드라이버·장치·샘플레이트를 바꾸면 소리가 잠깐 끊겨요.', size=11, fill=C['t2'])

    def midi(s, x, y, w, h):
        cy = y + 24
        s.text(x + 20, cy + 6, '장치', size=13, fill=C['t1'], weight=600); cy += 18
        for nm, on in (('FC-50 MIDI 풋스위치', True), ('nanoKONTROL2', True), ('IAC 버스 1', False)):
            s.rect(x + 20, cy, 16, 16, fill=C['sel'] if on else None, stroke=C['ctl2'], r=3)
            s.text(x + 44, cy + 13, nm, size=13, fill=C['t1'] if on else C['t2'])
            s.circle(x + w - 40, cy + 8, 4, fill=C['ok'] if on else '#3A3D41')
            cy += 26
        cy += 10
        s.text(x + 20, cy + 6, '연결', size=13, fill=C['t1'], weight=600)
        s.btn(x + w - 150, cy - 10, 130, 24, '연결 모드 켜기', size=12); cy += 22
        s.rect(x + 20, cy, w - 40, 26, fill=C['display'], r=3)
        for i, hd in enumerate(['받는 것', '대상', '범위', '']):
            s.text(x + 30 + [0, 160, 420, 520][i], cy + 17, hd, size=11, fill=C['t3'])
        cy += 30
        maps = [('Ch1 CC 80', '발 스위치 A', '누름'), ('Ch1 CC 81', '발 스위치 B', '누름'), ('Ch1 PC', '프리셋 고르기', '1–128'),
                ('Ch1 CC 11', '익스프레션 → 와우 위치 (이 프리셋)', '0–100%'), ('Ch1 CC 14–21', '편집 노브 1–8 (고른 블록 따라감)', '0–100%')]
        for a, b, r in maps:
            s.text(x + 30, cy + 17, a, size=12, fill=C['t1'], mono_nums=True)
            s.text(x + 190, cy + 17, b, size=12, fill=C['t1'])
            s.text(x + 450, cy + 17, r, size=12, fill=C['t2'])
            s.text(x + w - 36, cy + 17, '✕', size=11, fill=C['t3'])
            s.line(x + 20, cy + 26, x + w - 20, cy + 26, stroke='#34363A')
            cy += 28

    def library(s, x, y, w, h):
        cy = y + 24
        row(s, x + 20, cy, '저장 위치', kind='text', value='~/Library/Application Support/RIG'); cy += 26
        s.btn(x + 190, cy, 110, 24, 'Finder에서 보기', size=12); cy += 40
        row(s, x + 20, cy, '받아 둔 장비', kind='text', value='사진 1.2 GB · 소리 640 MB · IR 80 MB'); cy += 26
        s.btn(x + 190, cy, 130, 24, '오프라인용 모두 받기', size=12)
        s.btn(x + 330, cy, 110, 24, '캐시 지우기', size=12); cy += 40
        row(s, x + 20, cy, '라이브러리', kind='text', value='rig-library 2026-12-07 · 페달 8,951 · 앰프 141 · 캐비닛 49 · 소리 1,202'); cy += 26
        s.btn(x + 190, cy, 110, 24, '업데이트 확인', size=12); cy += 40
        row(s, x + 20, cy, '내 파일', kind='text', value='NAM·AIDA-X·Proteus·IR 34개 (끌어 넣은 것)')

    def account(s, x, y, w, h):
        cy = y + 30
        s.rect(x + 20, cy, w - 40, 120, fill=C['display'], r=6)
        s.text(x + 40, cy + 34, 'TONE3000', size=16, fill=C['t1'], weight=600)
        s.text(x + 40, cy + 58, '로그인하면 TONE3000의 톤을 블록 소리로 고를 수 있어요.', size=12, fill=C['t2'])
        s.text(x + 40, cy + 78, '파일은 내 계정으로 받아 이 컴퓨터에서만 써요.', size=12, fill=C['t2'])
        s.btn(x + 40, cy + 88, 150, 24, '브라우저에서 로그인', size=12, fill=C['sel'], color='#1A1B1D', weight=600)
        cy += 150
        s.text(x + 20, cy, '로그인 후', size=12, fill=C['t3'])
        s.text(x + 20, cy + 22, '● 로그인됨 · 연결된 장비 12개 · 받은 톤 31개', size=12, fill=C['t1'])
        s.btn(x + 20, cy + 34, 90, 24, '로그아웃', size=12)
        s.btn(x + 118, cy + 34, 150, 24, '연결 목록 내보내기', size=12)
        s.text(x + 20, cy + 84, 'Powered by TONE3000', size=11, fill=C['t3'])

    settings_window(s, 20, 20, 760, 560, 'mac', '오디오', audio_mac)
    settings_window(s, 840, 20, 760, 560, 'win', '오디오', audio_win)
    settings_window(s, 20, 640, 760, 470, 'mac', 'MIDI', midi)
    settings_window(s, 840, 640, 760, 300, 'mac', '라이브러리', library)
    settings_window(s, 840, 960, 760, 330, 'mac', '계정', account)
    s.note(20, 1150, '화면 탭: 화면 배율(80–150%, 자동) · 노브 감도(200px 기본) · 휠로 노브 돌리기 켜기 · 움직임 줄이기는 시스템 설정을 따름', size=12)
    s.note(20, 1170, '설정은 바꾸는 즉시 반영(확인 버튼 없음). 창 크기 760×560 고정 폭, 높이는 탭 내용에 맞춤. 마지막 탭 기억.', size=12)
    save('10-settings.svg', s)


def states():
    s = S(1480, 1370, '상태들')
    s.rect(0, 0, s.w, s.h, fill='#FFFFFF')
    L = layout(1440, 900)
    y = 20
    # device lost (plate)
    s.text(20, y + 14, '오디오 장치가 빠짐 (위 막대 바로 아래 띠, 36px, 무대가 그만큼 줄어듦)', size=14, fill='#222', weight=600)
    plate(s, 1440, y + 24, 'mac', L, edited=False)
    by = y + 24 + 52
    s.rect(0 + 300, by, 1140, 36, fill='#4A2320')
    s.circle(316, by + 18, 4, fill=C['clip'])
    s.text(328, by + 23, 'Scarlett 2i2가 빠졌어요. 다시 꽂으면 이어서 켜요. 소리는 멈췄어요.', size=13, fill=C['t1'])
    s.btn(1440 - 16 - 130, by + 5, 130, 26, '다른 장치 고르기', size=12)
    s.rect(0, by, 300, 36, fill=C['side'])
    y += 130
    s.text(20, y + 14, '입력이 너무 큼 (클립)', size=14, fill='#222', weight=600)
    s.rect(20, y + 24, 520, 52, fill=C['plate'])
    s.meter(80, y + 47, 104, 6, 0.97, '입력', clip=True)
    s.rect(220, y + 34, 300, 30, fill=C['pop'], r=6)
    s.text(232, y + 54, '입력이 너무 커요. 인터페이스 게인을 줄이세요.', size=12, fill=C['t1'])
    s.note(20, y + 92, '빨간 점은 눌러야 꺼짐 · 안내는 세션마다 처음 한 번만 · 출력 클립은 마스터 리미터가 막고 출력 점만 켬', size=12)
    y += 110
    # empty chain
    s.text(20, y + 14, '빈 프리셋 (페달 없음)', size=14, fill='#222', weight=600)
    stg_items = [it for it in chain_items(0, 0)]
    stage(s, 20, y + 24, 1140, 300, items=stg_items, sel=-1)
    s.rect(20 + 60, y + 24 + 110, 170, 60, stroke=C['t3'], dash='5 4', r=6)
    s.text(20 + 145, y + 24 + 136, '+ 페달 넣기', size=13, fill=C['t1'], anchor='middle')
    s.text(20 + 145, y + 24 + 156, '또는 장비를 끌어 놓기', size=11, fill=C['t2'], anchor='middle')
    y += 340
    # loading / error blocks
    s.text(20, y + 14, '블록 상태: 불러오는 중 · 못 불러옴 · 꺼짐 · 오프라인', size=14, fill='#222', weight=600)
    s.rect(20, y + 24, 1140, 230, fill=C['stage'])
    bx = 80
    for lab, mode in (('불러오는 중', 'load'), ('못 불러옴', 'err'), ('꺼짐', 'off'), ('받지 않은 장비', 'cloud')):
        if mode == 'load':
            s.photo(bx, y + 54, 90, 150, label='', off=False)
            s.rect(bx, y + 54, 90, 150, fill=C['stage'], op=0.5)
            s.rect(bx, y + 214, 90 * 0.4, 3, fill=C['t1'])
            s.rect(bx, y + 214, 90, 3, fill=C['ctl'], op=0.6)
        elif mode == 'err':
            s.photo(bx, y + 54, 90, 150, label='')
            s.circle(bx + 8, y + 232, 3.5, fill=C['clip'])
            s.text(bx + 16, y + 236, '못 불러옴 · 다시', size=11, fill=C['clip'])
        elif mode == 'off':
            s.photo(bx, y + 54, 90, 150, label='', off=True)
        else:
            s.rect(bx, y + 54, 90, 150, stroke=C['ctl2'], dash='4 4', r=4)
            s.text(bx + 45, y + 134, '사진 없음', size=11, fill=C['t2'], anchor='middle')
        s.text(bx + 45, y + 250 if mode != 'err' else y + 250, lab, size=12, fill=C['t2'], anchor='middle')
        bx += 260
    y += 270
    # offline sidebar + no results
    s.text(20, y + 14, '오프라인 · 찾는 결과 없음', size=14, fill='#222', weight=600)
    s.rect(20, y + 24, 300, 300, fill=C['side'])
    s.rect(32, y + 36, 276, 40, fill=C['display'], r=4)
    s.circle(46, y + 56, 4, fill=C['drive'])
    s.text(58, y + 52, '오프라인이에요', size=12, fill=C['t1'])
    s.text(58, y + 68, '받아 둔 장비만 보여요 (2,140개)', size=11, fill=C['t2'])
    s.rect(32, y + 88, 276, 28, fill=C['display'], r=4)
    s.text(42, y + 106, '⌕  mesa mk v', size=12, fill=C['t1'])
    s.text(170, y + 180, '‘mesa mk v’ 없음', size=14, fill=C['t1'], anchor='middle')
    s.text(170, y + 202, '기타/베이스 필터를 ‘전체’로 바꾸거나', size=12, fill=C['t2'], anchor='middle')
    s.text(170, y + 220, '철자를 줄여 보세요.', size=12, fill=C['t2'], anchor='middle')
    s.btn(110, y + 236, 120, 26, '필터 모두 끄기', size=12)
    # toast undo
    s.rect(360, y + 260, 330, 40, fill=C['pop'], r=8)
    s.text(376, y + 285, 'TS9를 뺐어요', size=13, fill=C['t1'])
    s.btn(560, y + 268, 116, 24, '되돌리기  ⌘Z', size=12)
    s.note(360, y + 320, '알림(토스트): 화면 아래 가운데, 발판 위 16px · 5초 · 한 번에 하나', size=12)
    # cpu overload
    s.rect(720, y + 24, 440, 52, fill=C['plate'])
    s.rect(740, y + 36, 180, 28, fill=C['display'], r=3)
    s.text(750, y + 55, '4.3 ms', size=12, fill=C['t1'])
    s.text(806, y + 55, 'DSP 91%', size=12, fill=C['drive'])
    s.circle(905, y + 50, 4, fill=C['clip'])
    s.text(934, y + 55, '끊김 3번 · 버퍼 키우기', size=12, fill=C['t1'])
    s.note(720, y + 96, 'DSP 75% 넘으면 노랑, 끊김이 생기면 빨간 점 + 바로가기(오디오 설정 버퍼)', size=12)
    save('11-states.svg', s)


def capture_t3k():
    s = S(1480, 1020, '내 장비 캡처 · TONE3000 고르기')
    s.rect(0, 0, s.w, s.h, fill='#FFFFFF')
    # capture window
    x, y, w, h = 20, 20, 900, 620
    s.rect(x, y, w, h, fill=C['panel'], r=10, stroke='#45484D')
    for i, col in enumerate(['#ED6A5E', '#F5BF4F', '#61C554']):
        s.circle(x + 20 + i * 20, y + 18, 6, fill=col)
    s.text(x + w / 2, y + 22, '내 장비 캡처', size=13, fill=C['t1'], anchor='middle', weight=600)
    steps = ['준비', '레벨', '지연', '녹음', '학습', '저장']
    sx = x + 24
    for i, st in enumerate(steps):
        on = i == 3
        done = i < 3
        s.circle(sx + 10, y + 60, 10, fill=C['sel'] if on else (C['ctl2'] if done else None), stroke=C['ctl2'])
        s.text(sx + 10, y + 64, '✓' if done else str(i + 1), size=11, fill='#1A1B1D' if on else C['t1'], anchor='middle', weight=700)
        s.text(sx + 26, y + 65, st, size=13, fill=C['t1'] if on else C['t2'])
        sx += 140
    s.line(x, y + 84, x + w, y + 84)
    # left: wiring diagram
    s.rect(x + 24, y + 104, 400, 220, fill=C['display'], r=6)
    for i, (lab, bx) in enumerate((('인터페이스 출력 1', 40), ('리앰프 박스', 170), ('내 앰프', 270), ('로드박스', 340))):
        s.rect(x + 24 + bx, y + 180, 70, 40, stroke=C['t2'], r=4)
        s.text(x + 24 + bx + 35, y + 236, lab, size=10, fill=C['t2'], anchor='middle')
    s.path(f'M{x+24+110} {y+200} L{x+24+170} {y+200} M{x+24+240} {y+200} L{x+24+270} {y+200} M{x+24+340} {y+200} L{x+24+340} {y+200}', stroke=C['t1'], sw=2)
    s.text(x + 44, y + 130, '연결', size=13, fill=C['t1'], weight=600)
    s.text(x + 44, y + 300, '앰프 출력은 꼭 로드박스로 받으세요.', size=12, fill=C['drive'])
    # right: record
    rx = x + 450
    s.text(rx, y + 124, '장비를 원하는 소리로 맞추고 녹음해요', size=16, fill=C['t1'], weight=600)
    s.text(rx, y + 146, '끝날 때까지 노브를 건드리지 마세요. 약 2분 40초.', size=12, fill=C['t2'])
    s.rect(rx, y + 170, 420, 60, fill=C['display'], r=4)
    s.rect(rx + 2, y + 172, 420 * 0.38, 56, fill=C['clip'], op=0.25)
    s.text(rx + 12, y + 206, '녹음 중 1:01 / 2:40', size=13, fill=C['t1'], mono_nums=True)
    s.meter(rx + 40, y + 250, 160, 6, 0.6, '보냄')
    s.meter(rx + 260, y + 250, 140, 6, 0.65, '받음')
    s.btn(rx, y + 290, 100, 30, '멈추기', size=13)
    s.text(x + 24, y + 360, '학습 단계는 창을 닫아도 계속돼요(메인 창 위 막대에 진행 점). 끝나면 알림 → “앰프 자리에 놓기 / 보드에 놓기”.', size=12, fill=C['t2'])
    s.text(x + 24, y + 384, '녹음하는 동안 메인 체인 소리는 꺼져요(같은 장치를 쓰므로). 위 막대에 “캡처 중 · 소리 꺼짐”.', size=12, fill=C['t2'])
    s.btn(x + w - 230, y + h - 50, 100, 30, '이전', size=13)
    s.btn(x + w - 120, y + h - 50, 100, 30, '다음', size=13, fill=C['sel'], color='#1A1B1D', weight=600)
    s.note(x, y + h + 20, '캡처 창: 따로 뜨는 창 900×620 (최소 820×560). 단계는 진짜 순서라 번호를 씀.', size=12)
    # TONE3000 flow
    tx, ty = 960, 20
    s.text(tx, ty + 14, 'TONE3000에서 고르기 (블록 메뉴 → TONE3000에서 고르기…)', size=14, fill='#222', weight=600)
    flow = [('1 앱', '블록 ⋯ → “TONE3000에서 고르기…”'), ('2 브라우저', '기본 브라우저가 TONE3000 고르기 화면을 엶 (로그인 포함)'),
            ('3 앱으로 돌아옴', 'rig:// 또는 127.0.0.1 콜백 → 앱이 앞으로 옴'), ('4 확인 시트', '톤 이름·만든 사람·형식 → “이 블록에 쓰기”'),
            ('5 블록', '소리 칩: “만든 사람 ○○ · Powered by TONE3000” (누르면 원래 페이지)')]
    fy = ty + 40
    for a, b in flow:
        s.rect(tx, fy, 500, 56, fill=C['panel'], r=6)
        s.text(tx + 16, fy + 24, a, size=13, fill=C['t1'], weight=600)
        s.text(tx + 16, fy + 44, b, size=12, fill=C['t2'])
        fy += 66
    # waiting sheet
    s.rect(tx, fy + 10, 500, 160, fill=C['panel'], r=10, stroke='#45484D')
    s.text(tx + 20, fy + 44, '브라우저에서 고르는 중…', size=15, fill=C['t1'], weight=600)
    s.text(tx + 20, fy + 68, 'TONE3000에서 톤 하나를 고르면 여기로 돌아와요.', size=12, fill=C['t2'])
    s.btn(tx + 20, fy + 90, 140, 28, '브라우저 다시 열기', size=12)
    s.btn(tx + 170, fy + 90, 70, 28, '취소', size=12)
    s.text(tx + 20, fy + 150, 'Powered by TONE3000', size=11, fill=C['t3'])
    # confirm sheet
    fy += 190
    s.rect(tx, fy, 500, 200, fill=C['panel'], r=10, stroke='#45484D')
    s.photo(tx + 20, fy + 20, 70, 110, label='')
    s.text(tx + 106, fy + 40, 'Klon Centaur · gain 11시', size=15, fill=C['t1'], weight=600)
    s.text(tx + 106, fy + 62, '만든 사람  ○○○  (TONE3000 프로필 열기)', size=12, fill=C['t2'])
    s.text(tx + 106, fy + 82, 'NAM · 48 kHz · 표준 크기', size=12, fill=C['t2'])
    s.text(tx + 106, fy + 102, '파일은 이 컴퓨터에만 둬요 · 나누지 않아요', size=11, fill=C['t3'])
    s.btn(tx + 280, fy + 150, 110, 30, '취소', size=13)
    s.btn(tx + 400, fy + 150, 80, 30, '쓰기', size=13, fill=C['sel'], color='#1A1B1D', weight=600)
    s.text(tx + 20, fy + 186, 'Powered by TONE3000', size=11, fill=C['t3'])
    save('12-capture-tone3000.svg', s)


def knob_interactions():
    s = S(1200, 560, '노브·스위치 조작')
    s.rect(0, 0, s.w, s.h, fill=C['panel'])
    # anatomy
    s.text(30, 36, '노브 한 칸 (편집 패널)', size=14, fill=C['t1'], weight=600)
    s.knob(110, 140, 26, 'DRIVE', '6.5', 0.62, focus=True)
    s.circle(140, 112, 3, fill=C['mod'])
    s.note(170, 92, '이름: 장비에 인쇄된 글자 그대로 (11px 굵게)')
    s.note(170, 112, '파란 점: MIDI 연결됨')
    s.note(170, 140, '노브 지름 52 · 칸 폭 88 · 끌기 200px = 전체')
    s.note(170, 160, '포커스 링: 2px, 4px 바깥')
    s.note(170, 186, '값 칸: 누르면 입력, ↵ 적용 · esc 취소')
    # drag bubble
    s.text(560, 36, '끄는 중', size=14, fill=C['t1'], weight=600)
    s.knob(640, 140, 26, 'DRIVE', None, 0.7)
    s.rect(605, 76, 70, 26, fill=C['pop'], r=5)
    s.text(640, 94, '7.1', size=13, fill=C['t1'], anchor='middle', mono_nums=True)
    s.note(690, 120, 'Shift = 10배 잘게 · 커서 숨김(되면)')
    s.note(690, 140, '두 번 클릭 / ⌥·Alt 클릭 = 처음 값')
    s.note(690, 160, '휠 1칸 = 1% (머문 지 0.2초 뒤부터)')
    s.note(690, 180, '↑→ +1% · ↓← −1% · PgUp/PgDn 10% · Home/End')
    # value entry
    s.text(30, 270, '값 입력', size=14, fill=C['t1'], weight=600)
    s.knob(110, 360, 26, 'TIME', None, 0.4)
    s.rect(70, 392, 80, 22, fill=C['display'], r=3, stroke=C['focus'], sw=2)
    s.text(78, 408, '350 ms|', size=12, fill=C['t1'])
    s.note(170, 380, '‘350’, ‘0.35s’, ‘1/8’ (박자 단위), ‘-6 dB’, ‘50%’ 받음')
    # context menu
    s.text(560, 270, '오른쪽 클릭', size=14, fill=C['t1'], weight=600)
    s.knob(600, 360, 26, 'LEVEL', '5.0', 0.5)
    mx, my = 650, 290
    items = ['처음 값으로', '값 입력…', '—', 'MIDI 연결…', 'MIDI 연결 지우기', '—', '익스프레션에 연결…']
    mh = sum(9 if i == '—' else 26 for i in items) + 12
    s.rect(mx + 2, my + 6, 220, mh, fill='#000', r=8, op=0.35)
    s.rect(mx, my, 220, mh, fill=C['pop'], r=8, stroke='#4A4D52')
    iy = my + 6
    for it in items:
        if it == '—':
            s.line(mx + 8, iy + 4, mx + 212, iy + 4, stroke='#4A4D52')
            iy += 9
            continue
        if it == 'MIDI 연결…':
            s.rect(mx + 5, iy, 210, 24, fill=C['focus'], r=4)
        s.text(mx + 16, iy + 17, it, size=13, fill=C['t1'] if it != 'MIDI 연결 지우기' else C['t3'])
        iy += 26
    # midi learn popover
    s.rect(900, 300, 260, 90, fill=C['pop'], r=8, stroke='#4A4D52')
    s.text(916, 326, '컨트롤러를 움직이세요', size=13, fill=C['t1'], weight=600)
    s.text(916, 348, '받으면 바로 연결돼요 · esc 취소', size=12, fill=C['t2'])
    s.text(916, 372, '받음: Ch1 CC 21 → LEVEL', size=12, fill=C['ok'])
    # switch types
    s.text(30, 470, '스위치·셀렉터', size=14, fill=C['t1'], weight=600)
    s.rect(40, 490, 14, 30, fill='#1E2022', r=3, stroke=C['ctl2'])
    s.rect(43, 492, 8, 12, fill=C['t1'], r=2)
    s.note(66, 504, '토글: 클릭 = 다음 칸 · 위아래 끌기 = 칸 고르기')
    s.knob(470, 505, 16, None, None, 0.25)
    s.note(496, 504, '셀렉터: 끌기 30px = 한 칸 · 휠 1칸 = 한 칸 · 클릭한 글자 칸으로 바로')
    save('13-knob-interactions.svg', s)


def footswitch_assign():
    W = 1440
    s = S(W, 520, '발 스위치 모드·연결')
    s.rect(0, 0, W, 520, fill='#FFFFFF')
    y = 10
    for mode, lab in (('stomp', '스톰프: 연결한 블록 켜기/끄기 (기본)'), ('scene', '장면: 이 프리셋의 장면 1–6'), ('preset', '프리셋: 이 뱅크의 프리셋 6개')):
        s.text(20, y + 14, lab, size=13, fill='#222', weight=600)
        floor(s, y + 22, W, 140, mode=mode)
        y += 170
    # assign popover over stomp mode
    px, py = 1040, 30
    # (drawn separately within note)
    s.note(20, 512, '스위치 칸 오른쪽 클릭 → 연결 바꾸기(블록 고르기, 여러 개면 MULTI) · 이름 쓰기 · LED 색 · 누르는 동안만(모멘터리) · 빈 칸 “+ 연결하기”는 체인에서 블록 고르는 모드로', size=12)
    save('14-footswitch-modes.svg', s)


if __name__ == '__main__':
    first_run()
    gear_browser()
    editors()
    tuner_etc()
    settings()
    states()
    capture_t3k()
    knob_interactions()
    footswitch_assign()
