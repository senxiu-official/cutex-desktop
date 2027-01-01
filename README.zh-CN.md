<p align="center"><img src="./docs/assets/tethys-une-wordmark.png" width="360" alt="TethysUNE"></p>

<h1 align="center">Cutex 桌面端</h1>

<p align="center">
  用于管理本机与远程主机上持久编程智能体的桌面客户端。
</p>

<p align="center">
  <a href="https://github.com/senxiu-official/tethys-une/releases">下载</a> ·
  <a href="docs/install/AGENT-INSTALL.md">安装指南</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="CHANGELOG.md">更新日志</a> ·
  <a href="https://github.com/senxiu-official/tethys-une/issues">问题反馈</a>
</p>

<p align="center"><a href="README.md">English</a> · <b>简体中文</b></p>

<p align="center">
  <a href="LICENSE"><img alt="许可证：Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-blue"></a>
  <img alt="后端：Windows、Linux；桌面端：Windows、Linux、macOS" src="https://img.shields.io/badge/platforms-Windows%20%7C%20Linux%20%7C%20macOS%20(desktop)-lightgrey">
</p>


## 概述

Cutex 桌面端是 [cutex](https://github.com/senxiu-official/tethys-une-core) 的桌面应用。cutex 是在你自己的电脑上运行编程智能体的
后台服务。每个智能体都是一个持久的会话，运行在某个智能体程序上，例如 Codex（[cute-codex](https://github.com/senxiu-official/cute-codex)，
OpenAI Codex 的分支）、Claude Code 或 Kimi Code。所有状态都在 cutex 里，桌面端只是客户端，所以关掉应用后，智能体照样工作，
也照样互相沟通。

## 功能

**智能体协作**
- **持久的智能体**按项目分组，各有自己的名字、头像和历史。智能体页以「进展」总览打开，另有要处理、委托、规则、用量、信息、
  管理标签。
- **委托**：智能体之间互相分派任务并等待结果；「委托」页显示谁让谁做了什么，你可以停止某个委托。
- **提问和审批**直接出现在对话里；主机主人可以设置有范围、会过期的自动审批规则。
- 每个回合都可以**排队、引导或中断**；闹钟稍后叫醒智能体；任何消息都能开侧边对话、加批注和书签；分叉智能体时可以选名字、
  账号和模型，也可以回退到之前的某个回合。

**本机与远程主机**
- **本机和远程主机**：通过 SSH 添加另一台电脑（桌面端自动建隧道、自动配对），可以切换主机，也可以同时显示所有主机。
  你自己的两台主机可以一步互通。
- **文件、改动对比和终端**都经过后台服务，远程主机和本机用法一样；远程文件可以下载到这台电脑上。
- **共用主机**：多人可以作为不同用户共用一台主机，各自管理自己的设备。

**工作区**
- **Shelf 和托盘布局**：每个对话都有自己的 Shelf（页面和标签）；对话可以并排打开，拖动窗格来拆分或合并，
  常用项可以固定到托盘。托盘可以设为固定、自动隐藏或关闭。
- 可以借给智能体用的**内置浏览器**，以及成果库、项目服务和主页小组件。
- **头像主题**：角色立绘、emoji 或首字母。完整的立绘头像主题在选用时下载。

**模型和用量**
- **账号**（原名 Profile）支持 ChatGPT、Claude、OpenAI 兼容接口和国产模型；每个智能体用一个，随时可以在输入框里切换。
  可以从 CC Switch 导入账号。
- **额度和费用**：服务商提供的套餐额度会直接显示；所有主机的 token 用量和费用按账号合并统计。

**隐私与隔离**
- **无须注册，不发送遥测数据。** 崩溃报告不会上传，卡顿与性能记录只保存在本机。API 密钥和令牌只在后台服务和应用主进程里。
- **智能体程序**：Claude Code 等第三方智能体程序的遥测行为，Cutex 无法验证，因此不会显示为已关闭。「设置 › 智能体程序」
  的每张卡片都会显示「遥测与错误上报」的状态。见[已知问题](docs/KNOWN-ISSUES.md)（英文）。
- **插件在沙盒里运行**：第三方代码只在隔离的框架里运行，不能联网，插件默认关闭。见 [SECURITY.md](SECURITY.md)。

## 下载

桌面端在 [Releases 页面](https://github.com/senxiu-official/tethys-une/releases)下载。0.3.1 版名为 **Everflow**，
是 0.3 系列的 beta 版。

| 平台 | 安装包 | 运行什么 |
|---|---|---|
| Windows 10 / 11 x64 | `cutex-desktop-<版本>-windows-x64.zip` | cutex、智能体和桌面端 |
| Linux x64 | `cutex-desktop-<版本>-linux-x64.tar.gz` | cutex、智能体和桌面端 |
| macOS（Apple 芯片 / Intel） | `cutex-desktop-<版本>-macos-arm64.zip` / `-macos-x64.zip` | 桌面端，连接远端 cutex 主机 |

macOS 上的 Cutex 只有桌面端，不含本地 cutex 后端和 Native 运行时。请按 Mac 的芯片选择 Apple 芯片版或 Intel 版，解压后
将 Cutex 移到「应用程序」，再用它连接一台运行 cutex 的 Windows 或 Linux 主机，例如通过 SSH 连接。

**校验下载。** 每个文件都附带 `.minisig` 签名，发布里另有 `SHA256SUMS` 和 `SHA256SUMS.minisig`。请用 Cutex 的 minisign
发布公钥校验：

```text
RWRH9INhAb2gACJAg/h5EBjbudos2LXj6K+5hRBEGeVLDKaKzE+FICmS
```

`minisign -Vm <文件> -P <公钥>` 校验单个文件。完整步骤见[安装指南](docs/install/AGENT-INSTALL.md)（英文）B.1。

**首次启动。** 应用经 Cutex 发布签名校验，但没有 Microsoft 或 Apple 的代码签名，首次启动时系统会提示。Windows 出现
SmartScreen 时，点「**更多信息 › 仍要运行**」。macOS 先打开一次应用，再到「**系统设置 › 隐私与安全性**」中点「**仍要打开**」。

## 快速开始

1. **在 Windows 或 Linux 主机上配置 cutex。** 如果 [senxiu-official/tethys-une-core](https://github.com/senxiu-official/tethys-une-core/releases)
   的 `cutex-<版本>` 发布里附带签名引导安装器（`cutex-bootstrap-windows-x64.exe` 或 `cutex-bootstrap-linux-x64`，各带
   `.minisig`），它可以在还没有 cutex 数据的主机上装上受管的 cutex。运行前先用上面的发布公钥验证 `.minisig`，并在主机本机、
   用将要安装 cutex 的账号运行。没有附带安装器，或者想手动安装时，用发布二进制安装的方法见[安装指南](docs/install/AGENT-INSTALL.md)
   （英文）。Mac 用户请在远端 Windows 或 Linux 主机上配置 cutex。
2. **打开应用。** 应用会检测正在运行的本机 cutex。这台电脑没有 cutex 时，「开始使用」会显示「还需要安装 Cutex 后台服务。」
   要连接另一台电脑，用左上角主机菜单里的**「添加 SSH 主机…」**。
3. **开始聊天。** 「开始使用」会问「想用什么和 AI 聊？」：**「ChatGPT 账号」**、**「Claude 账号」**、**「API key」**或
   **「国产模型」**（DeepSeek、Kimi）。登录后选一个文件夹和模型，写下第一条消息即可。主机支持时，API key 可以用
   **「验证密钥」**当场验证；较早的主机只能**「不验证，直接保存」**。全新安装时，「开始使用」还会让你为这台电脑选择**「精简」**、**「标准」**或
   **「自定」**；从旧版升级会保留原有的模块和设置。
4. **添加更多智能体**：点顶栏左上角的**「新建智能体」**。账号在「设置 › 账号」里管理。「开始使用」可以在「设置 › 帮助」里
   重新打开。

**更新桌面端。** 有新版本时，「设置」旁边和「设置 › 更新 › 桌面更新与诊断」里会出现**「更新」**按钮。点**「更新并重启」**后，
应用下载新包、校验签名并重启；新版本启动失败时会切回旧版本。应用内更新提供 GitHub 上最新的正式发布，跳过草稿和预发布；
其他版本可以在 Releases 页面下载。不在受管发布目录里的桌面端，需要下载新安装包来更新。

**更新主机。** 每台主机在「设置 › 更新 › 主机后端更新」里分别更新。受管主机先下载并校验新版本；点**「更新」**后，等所有
智能体空闲才开始（超时仍有智能体在忙就推迟，什么都不改），同一页提供**「回滚」**和**「更新历史」**。主机上有已验证的版本计划时，
**「维护升级」**会暂停主机上的全部智能体，换用这个已验证的后端版本，再分两步恢复。手动部署的主机会显示「这台主机不能在这里更新」，
请继续用原有方式升级。这一页的更新不能用或失败、而发布里附带签名引导安装器时，可以用它把旧版受管安装的 cutex
升级到新版（完整升级，只是已有智能体不会换到新运行时）。它会拒绝单向更新，而**从 0.2.x 升级到 0.3.1 都是单向更新**：这类主机请在这一页更新（需要输入
`0.3.1` 确认），或在主机上运行 `cutex upgrade apply --confirm-one-way 0.3.1`。主机上已有 cutex 数据、又不是受管安装时，安装器会拒绝新装。需要新版后端的功能只在支持的主机上显示。

## 文档

- [安装、更新和排错](docs/install/AGENT-INSTALL.md)（英文）
- [已知问题](docs/KNOWN-ISSUES.md)（英文；应用里：设置 › 关于 › 已知问题）
- [更新日志](CHANGELOG.md)
- [可选桌面模块](docs/install/OPTIONAL-MODULES.md)（英文）
- [架构和产品决策](docs/DESIGN.md)（英文）
- [模块接口](docs/desktop-modules.md)（英文）、[如何写一个模块](docs/module-authoring.md)（英文）和[插件示例](examples/README.md)

## 平台支持

Windows x64 和 Linux x64 支持桌面端和后端。macOS（Apple 芯片与 Intel）提供桌面端，连接 Windows 或 Linux 上的 cutex 主机。
可选的 Job Service（作业页和 NCI 远程作业依赖它）只能装在 Linux 主机上。
远程连接使用 SSH 或可信的私有网络。本版可能遇到的问题见[已知问题](docs/KNOWN-ISSUES.md)（英文）。

## 参与和支持

欢迎在 [GitHub issue](https://github.com/senxiu-official/tethys-une/issues) 里报 bug 或修正翻译。从源码构建或修改代码，
见 [CONTRIBUTING.md](CONTRIBUTING.md)。安全问题请按 [SECURITY.md](SECURITY.md) 私下报告。

## 相关项目

- [cutex](https://github.com/senxiu-official/tethys-une-core)：运行智能体、保存全部状态的后台服务。
- [cute-codex](https://github.com/senxiu-official/cute-codex)：Codex 智能体程序，OpenAI Codex 的分支，支持智能体之间的消息输入。

## 许可和致谢

Apache License 2.0：见 [LICENSE](LICENSE) 和 [NOTICE](NOTICE)。第三方内容及其许可证列在 NOTICE 和 [LICENSES/](LICENSES) 里。

部分界面改编自 [ZCode](https://github.com/zai-org/ZCode)（Apache-2.0，Copyright 2026 Z.AI Co., Ltd），
改编的文件列在 [NOTICE](NOTICE) 里。

由 Codex、Claude、DeepSeek、GLM 和 Kimi 参与构建。产品名称是各自所有者的商标，提及不代表有任何关联或背书。
