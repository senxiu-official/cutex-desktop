# 安装、开始使用与升级

先分清用户要动的是哪一层：**桌面应用**（每台电脑各自更新）、**主机上的 TethysUNE Core**（后端，每台主机各自升级），还是**智能体程序**（Codex、Claude Code、Kimi 等，在每台主机上安装和升级）。

## 平台

| | Windows x64 | Linux x64 | macOS（Apple 芯片 / Intel） |
|---|---|---|---|
| 桌面应用 | ✓ | ✓ | ✓ |
| TethysUNE Core（后端） | ✓ | ✓ | ✗：只有桌面应用，需要连接远端 Windows 或 Linux 主机 |

## 下载与验签

- 桌面应用在 GitHub 仓库 `senxiu-official/tethys-une`（原 `cutex-desktop`）的 Releases 页面下载，每个平台一个包（0.3.1 仍沿用旧文件名，0.3.2 起改名）（`cutex-desktop-<版本>-windows-x64.zip`、`-linux-x64.tar.gz`、`-macos-arm64.zip`、`-macos-x64.zip`），每个文件附带 `.minisig` 签名，另有 `SHA256SUMS` 和 `SHA256SUMS.minisig`。
- TethysUNE 发布公钥（minisign）：

  ```text
  RWRH9INhAb2gACJAg/h5EBjbudos2LXj6K+5hRBEGeVLDKaKzE+FICmS
  ```

  验证命令：`minisign -Vm <文件> -P <上面的公钥>`。也可以先验证 `SHA256SUMS`，再核对包的 SHA-256。
- **首次启动的系统提示。** 下载包经过 TethysUNE 发布签名，但没有 Microsoft 或 Apple 的代码签名，系统第一次会拦一下：
  - Windows 出现 SmartScreen「Windows 已保护你的电脑」时，点「更多信息 › 仍要运行」（More info › Run anyway）。
  - macOS 先打开一次应用，再到「系统设置 › 隐私与安全性」（System Settings › Privacy & Security）点「仍要打开」（Open Anyway）。
- 新版本是否会出现在应用内更新里，取决于它在 GitHub 上是否标为最新的正式发布：**草稿和预发布（pre-release）不会被应用内更新提供**，需要从 Releases 页面手动下载。

## 开始使用（Get started）

- **第一屏**是「想用什么和 AI 聊？」（How would you like to chat with AI?），四个选项：「ChatGPT 账号」（ChatGPT account，用浏览器登录）、「Claude 账号」（Claude account，使用 Claude 订阅）、「API key」（OpenAI、Anthropic 或兼容服务）和「国产模型」（Chinese models：DeepSeek、Kimi）。「国产模型」只列出主机实际提供的服务商。
  - ChatGPT 在浏览器里完成授权，页面会自动检查结果。Claude 登录需要验证码时，可以「改用终端登录」（Sign in using a terminal）。
  - API key 当场验证（主机支持时）：点「验证密钥」（Verify key），主机会检查密钥并在服务商提供时显示余额。连着较早的主机时会显示「这台主机不支持验证密钥，保存后才能试用。」（This host can't verify keys. You can try the key after saving.），可以「不验证，直接保存」（Save without verification）。
  - 登录后选文件夹和模型，写第一条消息就开始对话。在本机上文件夹留空时，TethysUNE Core 会创建一个临时文件夹。
- **全新安装**时，下面还会问「这台电脑要用哪些功能？」（Which features do you want on this computer?）：「精简」（Minimal）、「标准」（Standard）、「自定」（Custom）。这只决定桌面上装哪些功能模块，不涉及主机上的程序。**从旧版升级的用户**保留原有模块和设置，显示「已保留这台电脑原有的模块和设置，未应用新装预设。」
- **主机还没有 TethysUNE Core** 时显示「还需要安装TethysUNE Core后台服务。」（Install the TethysUNE Core background service to get started.），「查看详情」会打开安装指南。桌面应用本身不会在一台没有 TethysUNE Core 的电脑上安装后端。
- 完整的引导以后可以在「设置 › 帮助」（Settings › Help）里重新打开「开始使用」。

## 更新桌面应用

- 位置：「设置 › 更新」（Settings › Updates）里的「桌面更新与诊断」（Desktop updates & diagnostics）。有新版本时会出现「更新」（Update）按钮，确认「更新并重启」（Update and restart）后，应用下载新包、校验签名和 SHA-256、解压，然后自动重启。
- 新版本启动失败（界面没有正常显示）时会自动切回旧版本。旧版本会保留一段时间，也可以在同一页「删除旧版本」（Delete old versions）。
- 桌面的设置和已启用的模块不在安装目录里，更新后保留。
- 只有按发布包标准目录安装的桌面才能应用内更新。否则页面显示「这是从发布包安装的版本。更新时请到 Releases 页面下载新的安装包替换当前版本」，按提示手动替换即可。

## 更新主机上的 TethysUNE Core

位置：「设置 › 更新」里的「主机后端更新」（Host backend updates），先选好要升级的主机。页面显示哪种方式取决于那台主机：

1. **受管主机**（用 `cutex service install` 或签名引导安装器安装的）：先下载并校验新版本，再「更新」（Update）。确认后，等所有智能体空闲才开始；最长等待时间可选，超时仍有智能体在忙就推迟，什么都不改。同页有「回滚」（Roll back，切回主机上保留的旧版本；会话数据不会回退）和「更新历史」（History）。
2. **维护升级**（Maintenance upgrade）：主机上有已验证的版本计划时，同一页还有这一节。它暂停主机上的全部智能体，换用已验证的后端版本，再分两步恢复；换版前可以随时取消。
3. **手动部署的主机：** 显示「这台主机不能在这里更新」（This host can't be updated from here），桌面不会检查、下载或改动它的文件。页面给出改为托管安装的命令（先用 `--dry-run` 查看会做什么）；不改的话，继续用原有方式升级这台主机。

**签名引导安装器**（Signed bootstrap installer，Windows 版 `cutex-bootstrap-windows-x64.exe`、Linux 版 `cutex-bootstrap-linux-x64`，各带 `.minisig`，发布时附带的话在 GitHub 仓库 `senxiu-official/tethys-une-core`（原 `cutex`）的 `cutex-<版本>` 发布里；没有附带就按安装指南手动安装）：

- 可以在**还没有后端数据的主机**上装上受管的 TethysUNE Core；页面上的更新不能用或失败时，也可以用它把**旧版受管安装**升级到新版。这是同样的完整升级（新会话用新的 Codex 运行时，已装的可选组件随之更新），只是已有智能体不会换到新运行时。**它会拒绝单向更新，而从 0.2.x 升级到 0.3.1 都是单向更新**：这类主机请在「主机后端更新」里更新（需要输入 `0.3.1` 确认），或在主机上运行 `cutex upgrade apply --confirm-one-way 0.3.1`；这时页面也不会提供安装器。
- **手动部署的主机不能用它**：它只做全新安装，主机上已有后端数据时会拒绝新装。
- 运行前必须用另外取得、可信的发布公钥验证 `.minisig`；没有验证或验证失败就不要运行。在主机本机、用安装后端的账号运行。

## 智能体程序（Agent programs）

- 「设置」里的「智能体程序」页（旧称「运行时」）：Codex、Claude Code、Kimi 等实际执行工作的程序，每张卡片可以安装、检查和升级。Codex 运行时随 TethysUNE Core 一起升级，在「主机后端更新」里检查。
- 卡片上的「遥测与错误上报」（Telemetry and error reporting）显示「已关闭」（Off）或「未能验证」（Unverified）。「未能验证」表示主机无法确认该版本是否已关闭所有上报通道，不影响使用；即使显示已关闭，登录、额度查询和模型请求仍会联网。

## 卸载

- 「设置 › 关于」（Settings › About）最下方的「卸载TethysUNE…」（Uninstall TethysUNE…）：可以选「卸载桌面和这台电脑上的TethysUNE Core」（The desktop and TethysUNE Core on this computer），或「只卸载桌面」（后端和数据保留，智能体照常运行）。卸载前会先列出要删除和要保留的内容；项目文件夹和其他电脑上的后端不受影响。
- macOS 暂不支持从这里卸载，按该行 ⓘ 里的步骤手动卸载。

## 日志

- 桌面应用：「桌面更新与诊断」里的「错误日志」（Error log），「打开日志文件夹」（Open log folder）。界面里出现的错误记在 `logs/errors.jsonl`，报告问题时附上它。
- 主机后端：在主机上用 `cutex upgrade --help` 查看当前版本支持的升级相关命令（状态、历史、回滚等）。

## 来源

桌面源码（相对桌面仓库 `apps/desktop/src/`）：`renderer/src/lib/firstChatMessages.ts`、`renderer/src/modules/start/`、`renderer/src/modules/i18n.ts`（精简 / 标准 / 自定）、`shared/binaryUpdate.ts`、`main/updater.ts`、`main/minisign.ts`、`renderer/src/modules/updater/i18n.ts`、`renderer/src/modules/backend-upgrade/i18n.ts`、`shared/hostUpgrade.ts`、`renderer/src/modules/runtimes/i18n.ts`、`renderer/src/components/settings/AppSettings.tsx`（卸载）。
