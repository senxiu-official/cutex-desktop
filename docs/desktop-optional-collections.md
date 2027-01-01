# 第一方头像集合与模块升级载荷

## 头像目录与安装

正式桌面从本安装配置指向的 GitHub 仓库读取 portrait-collections Release 内的 portraits.json 和 portraits.json.minisig，缺省使用桌面公开仓库。目录和文件认桌面发布密钥。未打包开发进程可用 CUTEX_DESKTOP_PORTRAITS_INDEX 指向 127.0.0.1 上的 portraits.json，允许测试密钥。打包应用忽略该环境变量。

### 外观库的桥接

`window.cutex.portraitCollections` 在 Electron 中可用，普通浏览器预览可以缺省。该桥接走固定的 `cutex-desktop:portrait-collections` 通道，只接受窗口主页面请求。安装调用只传主题 ID。既有 `portraitPacks.openFolder` 仍只打开用户自行放入素材的目录。

| 方法 | 行为 |
|---|---|
| state() | 读取本机验证过的目录、进度和安装状态。可以离线调用。 |
| check() | 主动更新目录。历史目录及已安装图片在失败时仍照常使用。 |
| install(theme) | 下载并验证该主题完整集合。目录未加载时先检查，当前版本已安装时直接复用。 |
| retry() | 重新执行最近失败的目录检查或指定主题的安装。 |

返回 `PortraitCollectionsView`。每项的 `available` 是目录提供的整数版本，`installed` 为本机验证过的版本或 null，0 表示升级保留的旧版完整集合。`bytes` 为下载档案大小。状态的 `checked` 表示已有可用的签名目录。在窗口首次进入外观库时，可先展示本机内容，再提供检查入口。

进度事件是 `bridge.on("portraitCollections", ({ view, packsChanged }) => …)`。操作按 `check`、`download`、`verify`、`install` 前进。下载提供 received 和 total 字节数。跨窗口只有一个进行中的操作。packsChanged 表示已切换到完整主题，renderer 的现有头像索引会刷新。切换后保留当前版本和上一个已验证版本。已下载主题继续沿用原始 pack/theme/stem，用户自装的同名整包仍按原来的覆盖规则优先。

| 错误码 | 界面含义 |
|---|---|
| index_unavailable | 目录不可达，保留已有集合。 |
| signature_invalid | 签名校验失败。 |
| index_invalid | 目录格式或归档来源不符合约定。 |
| index_rollback | 目录比本机已见过的旧，或同一序号内容不同。 |
| not_available | 目录没有这个主题可安装的版本。 |
| download_failed | 下载未完成，可重试。 |
| verify_failed | 归档或里面的文件与签名目录不一致。 |
| install_failed | 校验后的文件无法落盘，或清单不符合图片格式。 |

两档新装都只带 20 个主题名称，不带首发位图、不预取封面或远程目录。「检查」只读取签名目录；选择下载才取完整主题。`lib/portraitPacks` 的 `missingOfficialPortrait` 可以提供下载主题 ID。暂时缺失精确图片时，`resolvePortrait` 优先用同主题、同模型家族的替代图，没有可用图片时使用本地回退。安装完成后自动用精确图。保留主机记录、未安装的主题 ID、模块状态和自装包优先顺序，不把显示用的替代头像写回。

## 发布准备与升级

Vite 保留源码和预览所需的 720 张图片，但生产输出只带 `portrait-legacy.json` 内的清单、摘要和已发布的 124 张起步集 ID。改变旧素材或起步集时要保留已发版本的校验信息。升级应并排保留旧安装；应用会从 `releases`、`old-releases` 识别完整集（1,440 个文件）或精确的起步子集（248 个文件），不接受任意残缺集合。逐文件核对、在 `userData` 临时目录写入并复验、落盘收据、原子改名。起步集不算完整安装；同名完整主题或自装包仍然优先。

自动回收和手动清理旧版前都要核对来源、收据及本地副本。缺文件、无法读取、磁盘不足或异常中断时，保留旧目录，修复原因后重启重试。不要在升级前覆盖原安装，或用外部清理脚本绕开检查。若已在升级前丢失旧文件，应用不会从网络静默补图；可经头像库按主题恢复。对照演练：构建新版，设置 `CUTEX_TEST_PREVIOUS_RENDERER` 为私有父版便携包下 `resources/app/out/renderer` 的绝对路径，再运行 `portraitCollections.test.ts` 和 `appearanceAssets.test.ts`。

`old-releases` 中已改名为 `*.deleting` 的目录已通过删除检查，重试时不把它们当作迁移来源。其他目录只盘点已发布清单中的路径，杂文件不参与匹配；残缺目录若仍含未保存的已知文件，继续阻止删除。校验失败不影响启动器同步、旧版归档或体积统计。启动清理只认本应用生成的临时目录名和 UUID，不跟随链接；隔离副本 `.legacy-invalid-*` 仍须等完整图库通过校验后才移除。发布前的起步集测试同时锁定 ID、路径和内容摘要，不能只核对数量。

后续观察：每次删除检查仍会重新盘点旧版本并校验已保存的图片，暂不缓存；若历史图标与当前摘要不一致且没有任何可用的匹配副本，保留旧版，需补充对应历史清单后再迁移，不以放宽校验解决。

```sh
node apps/desktop/scripts/portrait-collections.mjs OUT RELEASE_ASSET_BASE SEQUENCE VERSION --test-sign
bash apps/desktop/scripts/prepare-portrait-release.sh OUT RELEASE_ASSET_BASE SEQUENCE VERSION PRIVATE_KEY PUBLIC_KEY PREVIOUS_DIRECTORY_OR_DASH
```

第一条仅用于 127.0.0.1 私有测试。正式签名准备命令使用已安装桌面依赖的签名环境，可选输入上次验签过的目录。签名前运行首发范围、离线升级和下载回退测试，检查递增序号和同版本档案不可变。生成索引签名后复验文件名和签名。正式发布先验证并交付不可变的主题归档，最后交付目录和签名。本轮交付的脚本只生成本地制品。生产签名应在批准的桌面签名环境执行。

## 附加图标和字体

内置螺钿、选择器预览和常用字体继续随包。16 组附加原生图标和 Roboto Serif 的两个字面按组分发。主进程启动和旧版清理前仅在本机校验同版内容，按摘要保存在 `userData/appearance-assets`。仅当用户选择缺失项时，才经更新传输下载应用内固定目录的签名与对应归档。失败时不提交新选择；已有选择缺资源时回退到螺钿或当前字体栈，不改写偏好。第三方模块仍需原生确认，不能通过资源通道安装。

1. 从同一份源码构建桌面，再从仓库根执行 `node apps/desktop/scripts/appearance-assets.mjs OUT`，使用独立空目录。脚本核对 `out/main/appearance-proof.json`，输出 17 个内容寻址的 `.tar.gz` 和 `appearance-<sha256>.json`。`--test-sign` 只用于隔离演练，生产不会信任该签名。
2. 在批准的桌面签名环境用发布密钥对该 JSON 原字节做 minisign 签名并用发布公钥复验；可信注释的 `file:` 必须是该文件的完整基本名，签名名为 `<目录文件名>.minisig`。不得改名、转码或重排。客户端校验的是内置同字节目录，然后校验归档及每个固定文件。
3. 在桌面安装来源仓库的 `desktop-appearance-v1` Release 先上传并复核不可变归档，再交付目录及签名；核对可下载之后再分发桌面。保留旧目录、签名及归档供旧客户端使用。此流程不改 `modules.json` 或第三方模块契约。

## 模块离线迁移钩子

NCI 远程作业和百度网盘的内置兼容版本均为 1.0.0。签名包沿用模块 ID，以更高版本在 modules-release 分发。`build.mjs nci baidu-pan --out DIR` 生成两个 1.1.0 包。（Claude Science 已于 2026-12-04 从应用移除：桌面启动时删掉已装的包，索引里的也不再列出或安装。）索引继续使用 `index.mjs`。正式签名并复验后，给便携打包设置 CUTEX_DESKTOP_MODULE_UPGRADE_DIR。目录放 modules.json、modules.json.minisig 和需要迁移的模块归档，每个 ID 最多一份。打包器把它们放进应用自己的 module-upgrade 目录。

`modulePacks.seedBundled(id)` 是仅在主窗口使用的请求，只接受上述两个 ID。桌面先迁移旧默认值，再读取模块开关。开启的旧配置可用内置兼容副本并从升级载荷离线迁移。主进程只读固定目录并验证发布签名、兼容性、档案和每个文件。新装从「模块」下载 NCI 或百度网盘后，再开启开关。NCI 的「设置」在模块已启用且所选主机支持时出现。主机设置、开关与模块数据沿用原位置。

模块页读取 `ModulePacksView.migrations[id]`。installed 表示从载荷安装，kept 表示保留已有兼容包或用户确认过的自装包，complete 表示本机已完成过迁移。seed_missing 与 seed_invalid 时，符合旧版兼容条件的设备继续用内置副本。busy 表示模块服务正在执行另一项操作。界面沿用现有下载和更新动作，已手动移除的签名副本不会在下次启动时重新迁入。后续移除内置版本时需重新核对仍在使用兼容副本的设备、离线跳版、手动替换和包激活失败的路径。
