# 制作聊天气泡包

[English](bubble-authoring.md)

`.cutexbubble` 是包含清单和自制图像的 ZIP 文件。Cutex 从所选主机读取气泡包。「聊天气泡」模块由用户自行导入素材。

## 生成一个原创样例

在仓库根目录运行以下命令。脚本使用 Python 3 标准库，在透明背景上画一个蓝色圆角矩形，并生成新的气泡包。

```sh
python docs/design/bubble-format/make-example.py example-blue.cutexbubble
```

如果 Windows 使用 Python Launcher，可把 `python` 换成 `py -3`。

包的根目录包含 `bubble.json` 和 `body.png`。本体为 64 × 40 源像素，`density` 为 2，最小显示尺寸为 32 × 20 CSS 像素。九宫格每边切 12 源像素，显示时为 6 CSS 像素。解包即可修改清单或替换图像。分享作品前，请换成自己的包 ID。

## 配置清单

- `format` 固定为 `"cutex-bubble"`，`formatVersion` 填 `1`。`id` 以小写字母或数字开头，后面可用小写字母、数字、点和连字符，最长 64 字符。`name` 可填写字符串或按语言区域填写，`version` 用 `1.0.0` 这样的语义版本。
- `density` 为每个 CSS 像素对应的源像素数，取 1–4。`side` 指图像绘制方向，默认为 `right`；`mirror` 默认为 `flip`，图像带文字时可设为 `none`。
- `light` 必填，至少提供 `body`、`padding` 和 `text.color`。`dark` 可逐字段覆盖亮色变体。可添加 `preview`、`author` 和 `source`。可选的 `private` 字段对主机气泡库的访问权限无效。
- `body.image` 填相对路径。`body.nine` 定义九宫格切线，边角保留形状，中间拉伸。图像尺寸与切线数值必须是密度的整数倍，每对相向切线之间必须留出至少一个源像素。
- `padding` 控制图边到文字的距离，`safe` 为装饰留出额外空间，`outset` 控制超出气泡框的距离，单位均为 CSS 像素。宿主决定是否应用 `safe`，窄屏可收小 `outset`。用 `surface` 指定本体中央颜色，便于校验文字对比度。

## 添加动画

把静态帧存成 `frames/0001.png`、`frames/0002.png` 等。各帧尺寸必须与本体一致，扩展名也要统一。变体内的 `anim.frames` 指定 `dir` 和 `count`，`frameMs` 取 40–1000，`loops: 0` 为循环播放。`cover` 从 1 开始计数，用于暂停时显示。`layer: "under"` 位于本体和文字之间，`"over"` 位于文字上方。

## 校验和导入

图像使用静态 PNG 或 WebP，扩展名须与实际编码一致。每张图最多 512 KiB、每边最多 1024 像素，预览每边最多 256 像素，每个变体最多 120 帧。整包最多 4 MiB、300 个文件。ZIP 根目录应含 `bubble.json`，请使用相对路径，并省去外部 URL、链接和加密条目。 [格式规范与错误码](design/bubble-format.md)

已安装仓库依赖时，可把 `CUTEX_BUBBLE_CHECK_FILE` 设为包的绝对路径，在本地运行桌面使用的校验器。

```sh
CUTEX_BUBBLE_CHECK_FILE="$PWD/example-blue.cutexbubble" pnpm --filter @cutex-desktop/cutex-client exec vitest run test/bubble.test.ts -t "validates a local bubble pack"
```

PowerShell 中先运行 `$env:CUTEX_BUBBLE_CHECK_FILE = (Resolve-Path ./example-blue.cutexbubble).Path`，再运行同一条 `pnpm` 命令。

在桌面端选择设置的目标主机，如有需要先在 **设置 → 模块** 启用 **聊天气泡**。打开 **外观 → 我的聊天气泡 → 管理气泡库 → 从文件导入…** 并选中文件。桌面上传前会先校验，主机收到后会再校验。需要应用时，再在 **我的聊天气泡** 或个人助理的 **聊天气泡** 设置中选择它。每台主机分别保存自己的气泡库。
