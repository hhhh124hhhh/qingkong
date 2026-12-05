"""抹掉 ImageGen 输出右下角的 "AI生成 WORKBUDDY" 水印，并规范文件名。

水印是半透明白字压在背景上，位置固定在右下角。因为背景是渐变纯色，
用上方同宽区域覆盖即可，不需要 inpaint。

用法: python scripts/clean-refs.py
"""
from pathlib import Path
from PIL import Image, ImageFilter

SRC = Path(__file__).resolve().parent.parent / "references" / "v2fun-assets"
DST = SRC / "clean"

# 水印区域（右下角），按 1024x1024 计
WM = (872, 936, 1024, 1024)

NAME_MAP = {
    "qingkong_radio_1972___A_single_2026-12-04T03-45-47.png": "radio-1972.png",
    "qingkong_shoes_his_2011_v3___A_2026-12-04T03-47-57.png": "shoes-his-2011.png",
    "qingkong_wooden_box_1968___A_s_2026-12-04T03-49-47.png": "wooden-box-1968.png",
    "qingkong_wall_clock_1989___A_s_2026-12-04T03-50-32.png": "wall-clock-1989.png",
    "A_single_vintage_mechanical_wr_2026-12-04T03-51-13.png": "watch-his-2011.png",
    "A_single_small_vintage_brass_k_2026-12-04T03-51-56.png": "key-brass-1975.png",
    "A_single_pair_of_reading_glass_2026-12-04T03-52-26.png": "glasses-read-1996.png",
    "A_single_old_kerosene_lamp_fro_2026-12-04T03-52-44.png": "lamp-oil-1955.png",
    "A_single_white_enamel_mug_from_2026-12-04T03-53-16.png": "mug-award-1978.png",
    "A_single_old_leather_suitcase__2026-12-04T03-53-34.png": "suitcase-1972.png",
    "A_single_brass_medal_from_1980_2026-12-04T03-57-38.png": "medal-1983.png",
    "A_single_neatly_folded_men_s_s_2026-12-04T03-57-58.png": "shirt-his-2003.png",
    "A_single_brass_thimble_from_19_2026-12-04T04-08-21.png": "thimble-1965.png",
    "qingkong_watch_his_2011___A_si_2026-12-04T03-50-09.png": "watch-his-2011-textbug-rejected.png",
    "qingkong_shoes_his_2011_v2___A_2026-12-04T03-46-49.png": "shoes-his-2011-v2-rejected.png",
    "qingkong_shoes_his_2011___A_pa_2026-12-04T03-46-22.png": "shoes-his-2011-v1-rejected.png",
}


def clean_one(path: Path) -> Path:
    img = Image.open(path).convert("RGB")
    x0, y0, x1, y1 = WM
    bw, bh = x1 - x0, y1 - y0

    # 从水印左侧同一水平带取背景 —— 同一 y 区间渐变一致，不会出现色块
    patch = img.crop((x0 - bw - 8, y0, x0 - 8, y1))
    patch = patch.filter(ImageFilter.GaussianBlur(2))

    # 左边缘羽化，避免硬接缝
    mask = Image.new("L", (bw, bh), 255)
    fade = 26
    for i in range(fade):
        mask.paste(int(255 * i / fade), (i, 0, i + 1, bh))
    img.paste(patch, (x0, y0), mask)

    out = DST / NAME_MAP.get(path.name, path.name)
    DST.mkdir(parents=True, exist_ok=True)
    img.save(out, "PNG")
    return out


def main():
    DST.mkdir(parents=True, exist_ok=True)
    for p in sorted(SRC.glob("*.png")):
        out = clean_one(p)
        print(f"{p.name}  ->  {out.name}  ({out.stat().st_size / 1024:.0f} KB)")


if __name__ == "__main__":
    main()
