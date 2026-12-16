"""
Cinephile Vault — icon generator.

Draws the app icon from scratch with Pillow (no external SVG tooling), at high
supersampling, then exports:
    build/icon.ico   (16,24,32,48,64,128,256)
    build/icon.png   (1024, transparent corners)
    build/icon-512.png, build/icon-256.png  (store / README)
    public/icon.png  (favicon source, 256)

Design: dark cinematic squircle + amber film-reel disc with a play cut-out and
a thin "vault dial" hairline ring.

Run:  python tools/make-icon.py
"""

from __future__ import annotations

import math
import os
import sys

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter

# ── output paths ───────────────────────────────────────────────────────────
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
BUILD = os.path.join(ROOT, "build")
PUBLIC = os.path.join(ROOT, "public")

S = 1024          # final canvas size (px)
SS = 2            # supersampling factor while drawing
W = S * SS

# ── palette ────────────────────────────────────────────────────────────────
BG_TOP = (24, 21, 32)
BG_BOT = (7, 6, 11)
AMBER_TOP = (255, 220, 145)
AMBER_MID = (243, 166, 55)
AMBER_BOT = (188, 108, 24)
HALO = (255, 158, 63)


def lerp(a, b, t):
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))


def gradient_rgb(size: int, stops) -> np.ndarray:
    """Vertical multi-stop gradient as float32 HxWx3 array in 0..1."""
    h = size
    ys = np.linspace(0.0, 1.0, h, dtype=np.float32)
    # piecewise-linear between stops [(pos, colour), ...]
    out = np.zeros((h, 3), dtype=np.float32)
    for i in range(len(stops) - 1):
        p0, c0 = stops[i]
        p1, c1 = stops[i + 1]
        seg = (ys >= p0) & (ys <= p1)
        t = np.zeros_like(ys)
        t[seg] = (ys[seg] - p0) / max(p1 - p0, 1e-6)
        for ch in range(3):
            out[seg, ch] = c0[ch] / 255.0 + (c1[ch] / 255.0 - c0[ch] / 255.0) * t[seg]
    out[:] = out  # keep
    return np.repeat(out[:, None, :], size, axis=1)


def radial_glow(size: int, cx: float, cy: float, radius: float, colour, strength: float) -> np.ndarray:
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    nx = (xx / (size - 1) - cx)
    ny = (yy / (size - 1) - cy)
    d = np.sqrt(nx * nx + ny * ny) / radius
    falloff = np.clip(1.0 - d, 0.0, 1.0) ** 2.2
    col = np.array(colour, dtype=np.float32) / 255.0
    return falloff[:, :, None] * col[None, None, :] * strength


def squircle_mask(size: int, radius_ratio: float = 0.225) -> Image.Image:
    m = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(m)
    r = int(size * radius_ratio)
    d.rounded_rectangle((0, 0, size - 1, size - 1), radius=r, fill=255)
    return m


def disc_mask(size: int, cx: float, cy: float, r: float, ss: int) -> Image.Image:
    m = Image.new("L", (size * ss, size * ss), 0)
    d = ImageDraw.Draw(m)
    c = size * ss
    d.ellipse((cx * c - r * c, cy * c - r * c, cx * c + r * c, cy * c + r * c), fill=255)
    return m.resize((size, size), Image.LANCZOS)


def build_icon(with_holes: bool = True, zoom: float = 1.0) -> Image.Image:
    # 1) background: vertical gradient + warm halo behind the reel
    bg = gradient_rgb(W, [(0.0, BG_TOP), (0.62, (14, 12, 19)), (1.0, BG_BOT)])
    bg = bg + radial_glow(W, 0.5, 0.60, 0.62, (255, 150, 60), 0.22)
    bg = np.clip(bg, 0.0, 1.0)
    bg_img = Image.fromarray((bg * 255).astype(np.uint8), "RGB")

    # 2) amber disc gradient (top light -> bottom deep amber)
    amber = gradient_rgb(W, [(0.0, AMBER_TOP), (0.45, AMBER_MID), (1.0, AMBER_BOT)])
    # subtle diagonal highlight, top-left
    amber = amber + radial_glow(W, 0.36, 0.28, 0.55, (255, 245, 200), 0.30)
    amber = np.clip(amber, 0.0, 1.0)
    amber_img = Image.fromarray((amber * 255).astype(np.uint8), "RGB")

    # 3) geometry (all ratios of the canvas)
    cx = cy = 0.5
    r_disc = 0.335 * zoom
    r_hole = 0.060 * zoom
    hole_ring = 0.208 * zoom
    tri_half = 0.100 * zoom      # play-triangle half-height
    tri_shift = 0.014 * zoom     # optical centring
    hair_r = 0.392 * zoom
    hair_w = 0.010

    # masks (drawn supersampled, downscaled with LANCZOS for clean edges)
    def mask_from(draw_fn) -> Image.Image:
        m = Image.new("L", (W, W), 0)
        d = ImageDraw.Draw(m)
        draw_fn(d)
        return m

    def px(v: float) -> float:
        return v * W

    def draw_disc(d, r, fill=255):
        d.ellipse((px(cx - r), px(cy - r), px(cx + r), px(cy + r)), fill=fill)

    disc = mask_from(lambda d: draw_disc(d, r_disc))

    # holes + play cut-out are removed from the disc
    cuts = mask_from(lambda d: None)
    cd = ImageDraw.Draw(cuts)
    if with_holes:
        for i in range(6):
            ang = math.radians(-90 + i * 60)
            hx = cx + hole_ring * math.cos(ang)
            hy = cy + hole_ring * math.sin(ang)
            cd.ellipse((px(hx - r_hole), px(hy - r_hole), px(hx + r_hole), px(hy + r_hole)), fill=255)
    # play triangle (pointing right), rounded corners approximated by outline
    tx0 = px(cx - tri_half * 0.78)
    ty0 = px(cy - tri_half)
    tx1 = px(cx + tri_half * 0.95 + tri_shift)
    ty1 = px(cy)
    tx2 = px(cx - tri_half * 0.78)
    ty2 = px(cy + tri_half)
    cd.polygon([(tx0, ty0), (tx1, ty1), (tx2, ty2)], fill=255)
    # soften the triangle a touch so it doesn't look knife-sharp at 16px
    cuts = Image.composite(cuts, cuts, cuts)

    disc_final = ImageChops.subtract(disc, cuts)

    # hairline "vault dial" ring — kept extremely subtle so it reads as a lens
    hair = mask_from(lambda d: d.ellipse(
        (px(cx - hair_r), px(cy - hair_r), px(cx + hair_r), px(cy + hair_r)),
        outline=255, width=int(px(hair_w)) or 1))

    # 4) composite reel onto background
    canvas = bg_img.copy()

    # soft drop shadow so the reel sits above the plate
    sh = Image.new("L", (W, W), 0)
    ImageDraw.Draw(sh).ellipse(
        (px(cx - r_disc * 1.04), px(cy - r_disc * 1.0 + 0.035),
         px(cx + r_disc * 1.04), px(cy + r_disc * 1.04 + 0.035)), fill=255)
    sh = sh.filter(ImageFilter.GaussianBlur(px(0.055)))
    canvas = Image.composite(Image.new("RGB", (W, W), (0, 0, 0)), canvas,
                             sh.point(lambda v: int(v * 0.62)))

    canvas.paste(amber_img, (0, 0), disc_final)

    # inner rim light -> crisp edge + subtle 3D
    rim = mask_from(lambda d: d.ellipse(
        (px(cx - r_disc * 0.975), px(cy - r_disc * 0.975),
         px(cx + r_disc * 0.975), px(cy + r_disc * 0.975)),
        outline=255, width=max(int(px(0.006)), 1)))
    rim = Image.composite(rim, Image.new("L", (W, W), 0), disc_final)
    rim = rim.filter(ImageFilter.GaussianBlur(px(0.004)))
    rim_layer = Image.new("RGBA", (W, W), (255, 240, 210, 0))
    rim_layer.putalpha(rim.point(lambda v: int(v * 0.30)))
    canvas = Image.alpha_composite(canvas.convert("RGBA"), rim_layer).convert("RGB")
    # hairline ring: warm white, low alpha
    hair_soft = hair.filter(ImageFilter.GaussianBlur(px(0.0035)))
    hair_layer = Image.new("RGBA", (W, W), (255, 226, 178, 0))
    hair_layer.putalpha(hair_soft.point(lambda v: int(v * 0.16)))
    canvas = Image.alpha_composite(canvas.convert("RGBA"), hair_layer)

    # 5) soft inner shading on the disc bottom for depth
    shade = Image.new("L", (W, W), 0)
    sd = ImageDraw.Draw(shade)
    sd.ellipse((px(cx - r_disc), px(cy - r_disc + 0.10), px(cx + r_disc), px(cy + r_disc + 0.10)), fill=255)
    shade = Image.composite(shade, Image.new("L", (W, W), 0), disc_final)
    shade = shade.filter(ImageFilter.GaussianBlur(px(0.045)))
    dark = Image.new("RGBA", (W, W), (60, 22, 0, 0))
    dark.putalpha(shade.point(lambda v: int(v * 0.18)))
    canvas = Image.alpha_composite(canvas, dark)

    # 6) squircle crop + downscale
    canvas = canvas.convert("RGB")
    out = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    out.paste(canvas, (0, 0), squircle_mask(W))
    out = out.resize((S, S), Image.LANCZOS)
    return out


def main() -> int:
    os.makedirs(BUILD, exist_ok=True)
    os.makedirs(PUBLIC, exist_ok=True)

    icon = build_icon()

    icon.save(os.path.join(BUILD, "icon.png"), "PNG")
    icon.resize((512, 512), Image.LANCZOS).save(os.path.join(BUILD, "icon-512.png"), "PNG")
    icon.resize((256, 256), Image.LANCZOS).save(os.path.join(BUILD, "icon-256.png"), "PNG")
    icon.resize((256, 256), Image.LANCZOS).save(os.path.join(PUBLIC, "icon.png"), "PNG")

    sizes = [(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (24, 24), (16, 16)]
    # Tray / small sizes get a simplified silhouette: the six reel holes turn to
    # mush below ~24 px, so they are dropped there.
    small = build_icon(with_holes=False, zoom=1.12)
    frames = [icon.resize(s, Image.LANCZOS) for s in sizes if s not in ((16, 16), (24, 24))]
    frames += [small.resize((16, 16), Image.LANCZOS), small.resize((24, 24), Image.LANCZOS)]
    icon.save(os.path.join(BUILD, "icon.ico"), format="ICO", sizes=sizes,
              append_images=frames, bitmap_format="bmp")

    # browser tab icon (Next.js serves src/app/favicon.ico automatically)
    favicon = os.path.join(ROOT, "src", "app", "favicon.ico")
    if os.path.isdir(os.path.dirname(favicon)):
        icon.save(favicon, format="ICO", sizes=[(48, 48), (32, 32), (16, 16)],
                  append_images=[small.resize((16, 16), Image.LANCZOS)], bitmap_format="bmp")

    print("wrote:")
    for p in ("build/icon.ico", "build/icon.png", "build/icon-512.png",
              "build/icon-256.png", "public/icon.png", "src/app/favicon.ico"):
        full = os.path.join(ROOT, p.replace("/", os.sep))
        print(f"  {p:24s} {os.path.getsize(full):>8,} bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main())
