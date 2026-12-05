# 派生应用图标：`build/icon-sapphire.png`（1254 × 1254，透明底）→ `build/icon.png`（512 × 512，透明底）。
#
# 这是**手工资产步骤**，不进入 `npm run verify` / `desktop:pack`：
# 图标是设计稿（蓝宝石菱形），源图必须保持原样，派生只做「裁透明边 + 留 4% 边距 + LANCZOS 缩放」。
# 需要 Pillow（仅生成时用；项目运行时与打包都不依赖 Python）。
#
# 运行：`python tools/make-icon.py`
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'build' / 'icon-sapphire.png'
OUT = ROOT / 'build' / 'icon.png'
SIZE = 512
MARGIN = 0.04  # 每侧留白，防止 Windows 任务栏把菱形的尖角切掉


def main() -> None:
    src = Image.open(SRC).convert('RGBA')
    bbox = src.getchannel('A').getbbox()
    if bbox is None:
        raise SystemExit(f'源图没有非透明像素：{SRC}')
    content = src.crop(bbox)

    # 把内容居中放进正方形画布，四周留 MARGIN 的空白
    side = max(content.size)
    pad = round(side * MARGIN)
    canvas_side = side + pad * 2
    canvas = Image.new('RGBA', (canvas_side, canvas_side), (0, 0, 0, 0))
    canvas.paste(
        content,
        ((canvas_side - content.width) // 2, (canvas_side - content.height) // 2),
    )

    canvas.resize((SIZE, SIZE), Image.LANCZOS).save(OUT, optimize=True)
    print(f'图标已派生：{OUT}（{SIZE}×{SIZE}，源自 {SRC.name} {src.size[0]}×{src.size[1]}）')


if __name__ == '__main__':
    main()
