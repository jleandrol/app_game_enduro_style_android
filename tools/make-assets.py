#!/usr/bin/env python3
"""Gera assets/icon.png (1024) e assets/splash.png (2732) no estilo do jogo."""
from PIL import Image, ImageDraw, ImageFont
import os

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets')
os.makedirs(OUT, exist_ok=True)
MONO = '/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf'

YELLOW = (255, 204, 0)
SHADOW = (204, 68, 0)
GREEN = (102, 255, 102)
RED = (216, 35, 42)
DARKRED = (160, 20, 28)
GRAY = (110, 110, 110)
BLACK = (0, 0, 0)
WHITE = (245, 245, 245)

def checker(draw, y0, h, s):
    for r in range(2):
        for x in range(0, W, s):
            if ((x // s) + r) % 2 == 0:
                draw.rectangle([x, y0 + r * s, x + s - 1, y0 + (r + 1) * s - 1], fill=WHITE)

def car_rear(draw, cx, bottom, w):
    h = w * 0.68
    top = bottom - h
    # sombra
    draw.ellipse([cx - w * 0.55, bottom - h * 0.1, cx + w * 0.55, bottom + h * 0.02], fill=(0, 0, 0, 90))
    # rodas
    draw.rectangle([cx - w * 0.5, bottom - h * 0.28, cx - w * 0.34, bottom], fill=(20, 20, 20))
    draw.rectangle([cx + w * 0.34, bottom - h * 0.28, cx + w * 0.5, bottom], fill=(20, 20, 20))
    # corpo
    draw.rounded_rectangle([cx - w * 0.48, bottom - h * 0.72, cx + w * 0.48, bottom - h * 0.22],
                           radius=int(w * 0.08), fill=RED)
    # faixas
    draw.rectangle([cx - w * 0.1, bottom - h * 0.72, cx - w * 0.02, bottom - h * 0.22], fill=WHITE)
    draw.rectangle([cx + w * 0.02, bottom - h * 0.72, cx + w * 0.1, bottom - h * 0.22], fill=WHITE)
    # cabine + vidro
    draw.rounded_rectangle([cx - w * 0.34, top, cx + w * 0.34, top + h * 0.42],
                           radius=int(w * 0.07), fill=DARKRED)
    draw.rectangle([cx - w * 0.27, top + h * 0.07, cx + w * 0.27, top + h * 0.29], fill=(26, 42, 58))
    # lanternas + parachoque
    draw.rectangle([cx - w * 0.42, bottom - h * 0.44, cx - w * 0.28, bottom - h * 0.34], fill=(255, 34, 34))
    draw.rectangle([cx + w * 0.28, bottom - h * 0.44, cx + w * 0.42, bottom - h * 0.34], fill=(255, 34, 34))
    draw.rectangle([cx - w * 0.46, bottom - h * 0.24, cx + w * 0.46, bottom - h * 0.17], fill=(204, 204, 204))

def title(draw, cx, y, text, size):
    f = ImageFont.truetype(MONO, size)
    bb = draw.textbbox((0, 0), text, font=f)
    tw = bb[2] - bb[0]
    draw.text((cx - tw / 2 + size * 0.06, y), text, font=f, fill=SHADOW)
    draw.text((cx - tw / 2, y), text, font=f, fill=YELLOW)

# ---------- ícone 1024 ----------
W = H = 1024
img = Image.new('RGB', (W, H), BLACK)
d = ImageDraw.Draw(img)
# estrada em perspectiva simples
d.polygon([(W * 0.5 - 60, 560), (W * 0.5 + 60, 560), (W + 40, H), (-40, H)], fill=GRAY)
d.polygon([(W * 0.5 - 60, 560), (W * 0.5 - 14, 560), (W * 0.32, H), (W * 0.18, H)], fill=WHITE)
d.polygon([(W * 0.5 + 14, 560), (W * 0.5 + 60, 560), (W * 0.82, H), (W * 0.68, H)], fill=WHITE)
car_rear(d, W / 2, 830, 460)
title(d, W / 2, 120, 'ENDURO', 150)
checker(d, H - 64, 64, 32)
img.save(os.path.join(OUT, 'icon.png'))
print('icon.png ok')

# ---------- splash 2732 ----------
W = H = 2732
img = Image.new('RGB', (W, H), BLACK)
d = ImageDraw.Draw(img)
title(d, W / 2, 700, 'ENDURO', 340)
f2 = ImageFont.truetype(MONO, 110)
sub = 'ATARI STYLE RACING'
bb = d.textbbox((0, 0), sub, font=f2)
d.text((W / 2 - (bb[2] - bb[0]) / 2, 1150), sub, font=f2, fill=GREEN)
car_rear(d, W / 2, 2050, 1100)
checker(d, H - 170, 170, 85)
img.save(os.path.join(OUT, 'splash.png'))
print('splash.png ok')
