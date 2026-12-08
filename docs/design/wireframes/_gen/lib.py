from xml.sax.saxutils import escape

FONT = "-apple-system, 'SF Pro Text', 'Segoe UI Variable Text', 'Segoe UI', 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif"

C = dict(
    chassis='#26272A', plate='#2E3033', stage='#34363A', stage2='#2E3034', panel='#2A2C2F', display='#15181A',
    floor='#222326', side='#2B2D30', line='#3E4145', ctl='#4A4E53', ctl2='#5A5F65', photo='#6B6F74', photo2='#7C8187',
    t1='#ECEAE4', t2='#A9ABAD', t3='#7C8084', sel='#F4F1E8', edited='#FF5D4A', clip='#FF3B30', ok='#5BD16B',
    focus='#6FA8FF', note='#FF4FA3', drive='#F3B23A', dyn='#C6D44A', filt='#B27FF0', pitch='#F07CC0', mod='#4FA6F5',
    delay='#46C873', reverb='#3FCFC6', tone='#D9D2C2', amp='#EF5A43', cab='#C08A5A', capture='#FF8A3A', util='#8D969C',
    scrim='rgba(10,11,12,0.62)', pop='#3A3C40', white='#FFFFFF', winbar='#1F2023',
)


class S:
    def __init__(self, w, h, title=''):
        self.w, self.h = w, h
        self.el = []
        self.title = title

    def add(self, s):
        self.el.append(s)
        return self

    def rect(self, x, y, w, h, fill=None, stroke=None, r=0, sw=1, dash=None, op=None):
        a = f'<rect x="{x:.1f}" y="{y:.1f}" width="{max(w,0):.1f}" height="{max(h,0):.1f}"'
        if r:
            a += f' rx="{r}"'
        a += f' fill="{fill or "none"}"'
        if stroke:
            a += f' stroke="{stroke}" stroke-width="{sw}"'
        if dash:
            a += f' stroke-dasharray="{dash}"'
        if op is not None:
            a += f' opacity="{op}"'
        return self.add(a + '/>')

    def line(self, x1, y1, x2, y2, stroke=None, sw=1, dash=None):
        a = f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" stroke="{stroke or C["line"]}" stroke-width="{sw}"'
        if dash:
            a += f' stroke-dasharray="{dash}"'
        return self.add(a + '/>')

    def circle(self, cx, cy, r, fill=None, stroke=None, sw=1, op=None):
        a = f'<circle cx="{cx:.1f}" cy="{cy:.1f}" r="{r:.1f}" fill="{fill or "none"}"'
        if stroke:
            a += f' stroke="{stroke}" stroke-width="{sw}"'
        if op is not None:
            a += f' opacity="{op}"'
        return self.add(a + '/>')

    def text(self, x, y, s, size=13, fill=None, weight=400, anchor='start', op=None, mono_nums=False):
        a = f'<text x="{x:.1f}" y="{y:.1f}" font-size="{size}" fill="{fill or C["t1"]}" font-weight="{weight}" text-anchor="{anchor}"'
        if op is not None:
            a += f' opacity="{op}"'
        if mono_nums:
            a += ' style="font-variant-numeric: tabular-nums"'
        return self.add(a + f'>{escape(str(s))}</text>')

    def path(self, d, fill='none', stroke=None, sw=1, dash=None):
        a = f'<path d="{d}" fill="{fill}" stroke="{stroke or C["line"]}" stroke-width="{sw}"'
        if dash:
            a += f' stroke-dasharray="{dash}"'
        return self.add(a + '/>')

    # --- composite ---
    def photo(self, x, y, w, h, label='사진', sel=False, off=False, knobs=0, dashed=False):
        fill = C['photo'] if not off else '#4C4F53'
        self.rect(x, y + h + 1, w, 3, fill='#000', op=0.35)
        self.rect(x, y, w, h, fill=fill, r=3, dash='5 4' if dashed else None, stroke=C['sel'] if dashed else None)
        self.line(x, y, x + w, y + h, stroke='#5D6166')
        self.line(x + w, y, x, y + h, stroke='#5D6166')
        if knobs:
            n = knobs
            kr = max(3, min(w / (n * 3.2), 9))
            for i in range(n):
                cx = x + w * (i + 1) / (n + 1)
                self.circle(cx, y + h * 0.2, kr, fill='#2C2E31', stroke='#8A8F95')
        if label and w > 34:
            self.text(x + w / 2, y + h / 2 + 4, label, size=11 if w > 60 else 9, fill='#E2E2E2', anchor='middle')
        if sel:
            self.rect(x - 6, y - 6, w + 12, h + 12, stroke=C['sel'], sw=2, r=6)

    def led(self, cx, cy, color, on=True, r=4):
        if on:
            self.circle(cx, cy, r + 3, fill=color, op=0.25)
            self.circle(cx, cy, r, fill=color)
        else:
            self.circle(cx, cy, r, fill='#3A3D41', stroke='#2A2C2F')

    def knob(self, cx, cy, r, label=None, value=None, val=0.5, focus=False, lsize=11):
        self.circle(cx, cy, r, fill='#1E2022', stroke=C['ctl2'], sw=1.5)
        import math
        a = math.radians(-135 + 270 * val)
        self.line(cx, cy, cx + math.sin(a) * r * 0.8, cy - math.cos(a) * r * 0.8, stroke=C['t1'], sw=2)
        # arc ticks
        if focus:
            self.circle(cx, cy, r + 4, stroke=C['focus'], sw=2)
        if label:
            self.text(cx, cy - r - 8, label, size=lsize, fill=C['t2'], anchor='middle', weight=600)
        if value is not None:
            self.rect(cx - 30, cy + r + 6, 60, 20, fill=C['display'], r=3)
            self.text(cx, cy + r + 20, value, size=12, fill=C['t1'], anchor='middle', mono_nums=True)

    def btn(self, x, y, w, h, label, fill=None, color=None, size=12, stroke=None, r=4, weight=500):
        self.rect(x, y, w, h, fill=fill or C['ctl'], r=r, stroke=stroke)
        self.text(x + w / 2, y + h / 2 + size * 0.36, label, size=size, fill=color or C['t1'], anchor='middle', weight=weight)

    def seg(self, x, y, items, active=0, h=24, size=12, pad=12):
        cx = x
        ws = [len(i) * size * 0.75 + pad * 2 for i in items]
        tot = sum(ws)
        self.rect(x, y, tot, h, fill=C['display'], r=4)
        for i, (it, w) in enumerate(zip(items, ws)):
            if i == active:
                self.rect(cx + 2, y + 2, w - 4, h - 4, fill=C['ctl2'], r=3)
            self.text(cx + w / 2, y + h / 2 + size * 0.36, it, size=size, fill=C['t1'] if i == active else C['t2'], anchor='middle')
            cx += w
        return tot

    def meter(self, x, y, w, h, level=0.6, label=None, clip=False):
        if label:
            self.text(x - 6, y + h, label, size=10, fill=C['t3'], anchor='end')
        self.rect(x, y, w, h, fill=C['display'], r=2)
        g = min(level, 0.8)
        self.rect(x + 1, y + 1, (w - 2) * g, h - 2, fill=C['ok'], r=1)
        if level > 0.8:
            self.rect(x + 1 + (w - 2) * 0.8, y + 1, (w - 2) * (min(level, 0.95) - 0.8), h - 2, fill=C['drive'])
        self.circle(x + w + 7, y + h / 2, 3, fill=C['clip'] if clip else '#3A3D41')

    def dim(self, x1, y1, x2, y2, label, side='h'):
        col = C['note']
        if side == 'h':
            self.line(x1, y1, x2, y1, stroke=col, sw=1)
            self.line(x1, y1 - 4, x1, y1 + 4, stroke=col)
            self.line(x2, y1 - 4, x2, y1 + 4, stroke=col)
            self.rect((x1 + x2) / 2 - len(label) * 3.4 - 4, y1 - 8, len(label) * 6.8 + 8, 15, fill='#FFFFFF')
            self.text((x1 + x2) / 2, y1 + 4, label, size=11, fill=col, anchor='middle')
        else:
            self.line(x1, y1, x1, y2, stroke=col, sw=1)
            self.line(x1 - 4, y1, x1 + 4, y1, stroke=col)
            self.line(x1 - 4, y2, x1 + 4, y2, stroke=col)
            self.rect(x1 - len(label) * 4.2 - 4, (y1 + y2) / 2 - 8, len(label) * 8.4 + 8, 15, fill='#FFFFFF')
            self.text(x1, (y1 + y2) / 2 + 4, label, size=11, fill=col, anchor='middle')

    def note(self, x, y, s, anchor='start', size=11):
        self.text(x, y, s, size=size, fill=C['note'], anchor=anchor)

    def callout(self, n, x, y):
        self.circle(x, y, 9, fill=C['note'])
        self.text(x, y + 4, str(n), size=11, fill='#fff', anchor='middle', weight=700)

    def svg(self):
        head = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{self.w}" height="{self.h}" viewBox="0 0 {self.w} {self.h}" '
                f'font-family="{FONT}">')
        if self.title:
            head += f'<title>{escape(self.title)}</title>'
        return head + '\n' + '\n'.join(self.el) + '\n</svg>\n'
