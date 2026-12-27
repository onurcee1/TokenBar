"""Pure-stdlib PNG icon generator for TokenBar (16, 48, 128 px).

Generates crisp antialiased rounded-square icons with a dark slate base,
emerald-to-cyan border glow, and three ascending relay bars + arrow dot.
"""

from __future__ import annotations

import math
import os
import struct
import zlib

OUTPUT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "icons")


def clamp(v: float, lo: float = 0.0, hi: float = 1.0) -> float:
    return lo if v < lo else hi if v > hi else v


def smoothstep(edge0: float, edge1: float, x: float) -> float:
    t = clamp((x - edge0) / (edge1 - edge0))
    return t * t * (3.0 - 2.0 * t)


def sdf_rounded_box(px: float, py: float, cx: float, cy: float, hw: float, hh: float, r: float) -> float:
    qx = abs(px - cx) - hw + r
    qy = abs(py - cy) - hh + r
    ox = max(qx, 0.0)
    oy = max(qy, 0.0)
    return math.hypot(ox, oy) + min(max(qx, qy), 0.0) - r


def blend(dst: tuple[float, float, float, float], src: tuple[float, float, float, float]) -> tuple[float, float, float, float]:
    sa = src[3]
    da = dst[3]
    out_a = sa + da * (1.0 - sa)
    if out_a <= 1e-6:
        return (0.0, 0.0, 0.0, 0.0)
    r = (src[0] * sa + dst[0] * da * (1.0 - sa)) / out_a
    g = (src[1] * sa + dst[1] * da * (1.0 - sa)) / out_a
    b = (src[2] * sa + dst[2] * da * (1.0 - sa)) / out_a
    return (r, g, b, out_a)


def render_icon(size: int) -> bytes:
    scale = 4  # 4x supersampling for crisp edges
    hi = size * scale
    pixels = bytearray(size * size * 4)

    for y in range(size):
        for x in range(size):
            acc_r = acc_g = acc_b = acc_a = 0.0
            for sy in range(scale):
                for sx in range(scale):
                    u = (x + (sx + 0.5) / scale) / size
                    v = (y + (sy + 0.5) / scale) / size

                    col = (0.0, 0.0, 0.0, 0.0)

                    # Outer rounded square background
                    d_bg = sdf_rounded_box(u, v, 0.5, 0.5, 0.46, 0.46, 0.21)
                    if d_bg < 0.015:
                        aa = 1.0 - smoothstep(-0.008, 0.008, d_bg)
                        # Diagonal deep navy-slate gradient
                        t = clamp(u * 0.55 + v * 0.65)
                        bg_r = 0.055 + 0.025 * (1.0 - t)
                        bg_g = 0.078 + 0.048 * (1.0 - t)
                        bg_b = 0.118 + 0.055 * (1.0 - t)
                        col = blend(col, (bg_r, bg_g, bg_b, aa))

                        # Subtle inner top glow
                        glow = math.exp(-((u - 0.30) ** 2 + (v - 0.20) ** 2) / 0.16) * 0.22
                        col = blend(col, (0.06, 0.78, 0.62, glow * aa))

                        # Crisp subtle border ring
                        d_ring = abs(d_bg + 0.024) - 0.012
                        ring_aa = 1.0 - smoothstep(-0.007, 0.007, d_ring)
                        if ring_aa > 0.0:
                            gt = clamp(u * 0.7 + v * 0.3)
                            rr = 0.06 + gt * 0.16
                            rg = 0.78 - gt * 0.08
                            rb = 0.56 + gt * 0.38
                            col = blend(col, (rr, rg, rb, ring_aa * 0.55 * aa))

                    # Three ascending horizontal "relay" bars (representing context + handoff)
                    bars = [
                        (0.38, 0.33, 0.20, 0.058, (0.14, 0.86, 0.60)),  # top emerald
                        (0.50, 0.50, 0.27, 0.058, (0.10, 0.78, 0.86)),  # middle cyan
                        (0.42, 0.67, 0.18, 0.058, (0.58, 0.68, 0.96)),  # bottom indigo
                    ]
                    for cx, cy, hw, hh, (br, bg, bb) in bars:
                        d_bar = sdf_rounded_box(u, v, cx, cy, hw, hh, hh)
                        bar_aa = 1.0 - smoothstep(-0.009, 0.009, d_bar)
                        if bar_aa > 0.0:
                            col = blend(col, (br, bg, bb, bar_aa))

                    # Small bright handoff chevron dot at top-right & bottom-right
                    dot1 = math.hypot(u - 0.72, v - 0.33) - 0.062
                    d1_aa = 1.0 - smoothstep(-0.009, 0.009, dot1)
                    if d1_aa > 0.0:
                        col = blend(col, (0.95, 0.99, 0.98, d1_aa))

                    dot2 = math.hypot(u - 0.72, v - 0.67) - 0.056
                    d2_aa = 1.0 - smoothstep(-0.009, 0.009, dot2)
                    if d2_aa > 0.0:
                        col = blend(col, (0.38, 0.95, 0.76, d2_aa * 0.92))

                    acc_r += col[0]
                    acc_g += col[1]
                    acc_b += col[2]
                    acc_a += col[3]

            n = scale * scale
            idx = (y * size + x) * 4
            pixels[idx] = int(clamp(acc_r / n) * 255 + 0.5)
            pixels[idx + 1] = int(clamp(acc_g / n) * 255 + 0.5)
            pixels[idx + 2] = int(clamp(acc_b / n) * 255 + 0.5)
            pixels[idx + 3] = int(clamp(acc_a / n) * 255 + 0.5)

    return encode_png(size, size, bytes(pixels))


def encode_png(width: int, height: int, rgba: bytes) -> bytes:
    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    raw = bytearray()
    stride = width * 4
    for y in range(height):
        raw.append(0)  # filter type 0 (None)
        raw.extend(rgba[y * stride : (y + 1) * stride])

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b"")


def main() -> None:
    os.makedirs(OUTPUT_DIR, exist_ok=True)
    for size in (16, 48, 128):
        path = os.path.join(OUTPUT_DIR, f"icon{size}.png")
        with open(path, "wb") as f:
            f.write(render_icon(size))
        print(f"Wrote {path} ({os.path.getsize(path)} bytes)")


if __name__ == "__main__":
    main()
