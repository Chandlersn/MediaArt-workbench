# 媒体艺术智能工作台图标

用折叠的展演绶带组成字母 M，橙色圆点呼应舞台聚光灯。透明圆角外沿可适应深浅两种背景。下图为应用内实际使用的 128 像素版本。

![应用标志](../public/images/mediaart.png)

- [透明 PNG 母版](./mediaart.png)由内置 imagegen 工具生成，尺寸为 1254 × 1254。
- [Windows 图标](../favicon.ico)包括 16、20、24、32、40、48、64、96、128、256 像素十档，供浏览器、程序、安装包、卸载程序和快捷方式使用。
- [运行时 PNG](../public/images/mediaart.png)用于导航、登录页、桌面启动画面和窗口图标。打包时只复制运行时资源。
- 需要从母版重新编码时，执行 `npm run build:icons`。脚本使用项目测试环境的本地无头浏览器，Windows 默认使用 Edge。正常构建直接使用仓库中的成品文件。

## 母版生成提示词

```text
Use case: logo-brand. Create exactly one finished square desktop app icon for MediaArt Workbench, an offline arts festival production workspace. Transparent PNG, true alpha outside the tile. Straight-on flat graphic design, perfectly centered, tile spans 94% of the square canvas with just a tiny even transparent inset. A richly saturated ultramarine-blue to deep indigo rounded-square tile, crisp smooth superellipse corners. Inside: one striking, simple, bold, custom uppercase M mark made of two interlocked folded exhibition ribbons with a single clean angular central notch. Wide ivory-white front diagonal folds and an icy turquoise rising fold on the right, minimal subtle blue shadow only where folds overlap. One small distinct warm apricot circular sun above the central notch as a focal point. The M silhouette should occupy most of the tile and be immediately recognizable at 16px. Clean optical balance, confident geometric negative space, precise vector-like silhouettes, sophisticated and contemporary. No other letters, no words, no text captions, no watermark. No outer drop shadow, no outline, no mockup, no framing, no light glare, no complex details, no tilted tile.
```
