#!/usr/bin/env python3
"""weather.html PWA 아이콘 생성기 — 날씨(해·구름) + 드론 실루엣.

사용: python3 tools/make_wx_icons.py
출력: icons/wx-180.png, icons/wx-192.png, icons/wx-512.png
1024 마스터로 그린 뒤 고해상도 축소(antialias)합니다.
"""
import os
from PIL import Image, ImageDraw, ImageFilter

S = 1024
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "icons")


def lerp(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


def rounded_mask(size, radius, ss=4):
    m = Image.new("L", (size * ss, size * ss), 0)
    d = ImageDraw.Draw(m)
    d.rounded_rectangle([0, 0, size * ss - 1, size * ss - 1], radius=radius * ss, fill=255)
    return m.resize((size, size), Image.LANCZOS)


def build_master():
    # --- 배경: 위는 밝은 하늘, 아래는 깊은 남색 그라데이션 ---
    top = (56, 189, 248)      # #38bdf8
    mid = (37, 99, 235)       # #2563eb
    bot = (15, 43, 92)        # #0f2b5c
    bg = Image.new("RGB", (S, S), bot)
    d = ImageDraw.Draw(bg)
    for y in range(S):
        t = y / (S - 1)
        c = lerp(top, mid, t / 0.62) if t < 0.62 else lerp(mid, bot, (t - 0.62) / 0.38)
        d.line([(0, y), (S, y)], fill=c)

    # --- 해: 오른쪽 위, 은은한 광휘 ---
    sun_c = (718, 300)
    glow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    for r, a in [(250, 26), (200, 34), (160, 44), (120, 56)]:
        gd.ellipse([sun_c[0] - r, sun_c[1] - r, sun_c[0] + r, sun_c[1] + r], fill=(255, 224, 130, a))
    glow = glow.filter(ImageFilter.GaussianBlur(28))
    bg = bg.convert("RGBA")
    bg.alpha_composite(glow)
    d = ImageDraw.Draw(bg)
    d.ellipse([sun_c[0] - 112, sun_c[1] - 112, sun_c[0] + 112, sun_c[1] + 112], fill=(255, 214, 102))

    # --- 구름: 흰 원 3개 + 아래 둥근 사각형 ---
    cloud = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    cd = ImageDraw.Draw(cloud)
    white = (255, 255, 255, 255)
    cd.ellipse([196, 396, 452, 652], fill=white)   # 왼쪽 뭉치 r128
    cd.ellipse([330, 330, 660, 660], fill=white)   # 가운데 큰 뭉치 r165
    cd.ellipse([556, 430, 812, 686], fill=white)   # 오른쪽 뭉치 r128
    cd.rounded_rectangle([236, 520, 776, 690], radius=85, fill=white)

    # 구름 아래쪽 옅은 그림자로 입체감
    shade = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shade)
    sd.rounded_rectangle([250, 660, 762, 700], radius=20, fill=(13, 34, 66, 46))
    shade = shade.filter(ImageFilter.GaussianBlur(10))
    cloud.alpha_composite(subtract_alpha(shade, cloud))

    bg.alpha_composite(cloud)

    # --- 드론 실루엣 (구름 아래, 흰색으로 또렷하게) ---
    drone = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    dd = ImageDraw.Draw(drone)
    ink = (255, 255, 255, 242)
    cx0, cy0 = 512, 862               # 기체 중심
    body = [cx0 - 86, cy0 - 30, cx0 + 86, cy0 + 30]
    rotors = [(cx0 - 208, cy0 - 62), (cx0 + 208, cy0 - 62), (cx0 - 208, cy0 + 62), (cx0 + 208, cy0 + 62)]
    for rx, ry in rotors:
        dd.line([(cx0, cy0), (rx, ry)], fill=ink, width=24)
    for rx, ry in rotors:
        dd.ellipse([rx - 86, ry - 24, rx + 86, ry + 24], fill=ink)              # 프로펠러 디스크
        dd.ellipse([rx - 86, ry - 24, rx + 86, ry + 24], outline=(191, 232, 255, 255), width=5)
        dd.ellipse([rx - 15, ry - 15, rx + 15, ry + 15], fill=(37, 99, 235, 255))  # 모터 허브
    dd.rounded_rectangle(body, radius=30, fill=ink)
    dd.rounded_rectangle([cx0 - 46, cy0 - 14, cx0 + 46, cy0 + 14], radius=14, fill=(37, 99, 235, 255))
    dd.ellipse([cx0 - 12, cy0 + 8, cx0 + 12, cy0 + 32], fill=(56, 189, 248, 255))  # 짐벌 카메라
    bg.alpha_composite(drone)

    # --- 둥근 사각 마스크 ---
    out = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    out.paste(bg, (0, 0), rounded_mask(S, int(S * 0.225)))
    return out


def subtract_alpha(layer, keep):
    """구름 모양 안쪽에만 그림자가 남도록 알파를 곱한다."""
    a = layer.split()[3]
    b = keep.split()[3]
    from PIL import ImageChops
    layer.putalpha(ImageChops.multiply(a, b))
    return layer


def main():
    os.makedirs(OUT, exist_ok=True)
    master = build_master()
    master.save(os.path.join(OUT, "wx-master-1024.png"))
    for size in (180, 192, 512):
        img = master.resize((size, size), Image.LANCZOS)
        path = os.path.join(OUT, "wx-%d.png" % size)
        img.save(path, optimize=True)
        print(path, img.size)


if __name__ == "__main__":
    main()
