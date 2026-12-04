<p align="center">
  <img src="apps/desktop/resources/icons/icon-256.png" width="120" alt="Cutex 图标">
</p>

<h1 align="center">Cutex 桌面端</h1>

<p align="center">
  用于管理本机与远程主机上持久编程智能体的桌面客户端。
</p>

<p align="center">
  <a href="https://github.com/senxiu-official/cutex-desktop/releases/latest">下载</a> ·
  <a href="docs/install/AGENT-INSTALL.md">安装指南</a> ·
  <a href="docs/QUICKSTART.md">快速上手</a> ·
  <a href="CHANGELOG.md">更新日志</a> ·
  <a href="https://github.com/senxiu-official/cutex-desktop/issues">问题反馈</a>
</p>

<p align="center"><a href="README.md">English</a> · <b>简体中文</b></p>

<p align="center">
  <a href="https://github.com/senxiu-official/cutex-desktop/releases/latest"><img alt="最新版本" src="https://img.shields.io/github/v/release/senxiu-official/cutex-desktop"></a>
  <a href="LICENSE"><img alt="许可证：Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-blue"></a>
  <img alt="首批：Windows、Linux" src="https://img.shields.io/badge/first%20batch-Windows%20%7C%20Linux-lightgrey">
</p>


## 概述

Cutex 桌面端是 [cutex](https://github.com/senxiu-official/cutex) 的桌面应用。cutex 是在你自己的电脑上运行编程智能体的
后台服务。每个智能体都是一个持久的会话，运行在 [cute-codex](https://github.com/senxiu-official/cute-codex)（OpenAI Codex
的分支）或 Claude Code 上。所有状态都在 cutex 里，桌面端只是客户端，所以关掉应用后，智能体照样工作，也照样互相沟通。

## 功能

**智能体协作**
- **持久的智能体**按项目分组，各有自己的名字、头像和历史。
- **委托**：智能体之间互相分派任务并等待结果；「委托」页显示谁让谁做了什么，你可以审核、暂停或停止。
- **提问和审批**直接出现在对话里；主机主人可以设置有范围、会过期的自动审批规则。
- 每一轮都可以**排队、引导或打断**；闹钟稍后叫醒智能体；任何消息都能开侧聊、加批注和书签；可以分叉智能体，
  或回退到之前的某一轮。

**本机与远程主机**
- **本机和远程主机**：通过 SSH 添加另一台电脑（桌面端自动建隧道、自动配对），可以切换主机，也可以同时显示所有主机。
- **文件、改动对比和终端**都经过后台服务，远程主机和本机用法一样；远程文件可以复制到这台电脑上。
- **共用主机**：多人可以作为不同用户共用一台主机，各自管理自己的设备。

**工作区**
- **Shelf 和托盘布局**：每个对话都有自己的 Shelf（页面和标签）；对话可以并排打开，拖动窗格来拆分或合并，
  常用项目可以固定到托盘。
- 可以借给智能体用的**内置浏览器**，以及成果库、项目服务和主页小组件。
- **头像主题**：角色立绘、emoji 或首字母。

**模型和用量**
- **Profile** 支持 ChatGPT、Claude 和 OpenAI 兼容接口；每个智能体用一个，随时可以换。可以从 CC Switch 导入 Profile。
- **额度和费用**：服务商提供的套餐额度会直接显示；所有主机的 token 用量和费用按 Profile 合并统计。

**隐私与隔离**
- **无须注册 Cutex 账号，不发送遥测数据。** API 密钥和令牌只在后台服务和应用主进程里。
- **插件在沙盒里运行**：第三方代码只在隔离的框架里运行，不能联网，插件默认关闭。见 [SECURITY.md](SECURITY.md)。

## 下载

0.2 系列统一使用 **Beautiful World** 名称。下载见[最新发布页](https://github.com/senxiu-official/cutex-desktop/releases/latest)。

| 平台 | 安装包 | 运行什么 |
|---|---|---|
| Windows 10 / 11 x64 | `cutex-desktop-<版本>-windows-x64.zip` | cutex、智能体和桌面端 |
| Linux x64 | `cutex-desktop-<版本>-linux-x64.tar.gz` | cutex、智能体和桌面端 |
| macOS（Apple 芯片 / Intel） | `cutex-desktop-<版本>-macos-arm64.zip` / `-macos-x64.zip` | 桌面端，连接远端 cutex 主机 |

macOS 目前仅提供 Cutex Desktop。请按 Mac 的芯片选择 Apple 芯片版或 Intel 版，解压后将 Cutex 移到「应用程序」，再用它连接已运行 cutex 的兼容远端主机。macOS 本地后端和 Native 运行时将在修复后提供。

桌面端需要至少一台电脑上装有 cutex 和它的智能体运行时；[安装指南](docs/install/AGENT-INSTALL.md)（英文）会用签名的
发布二进制把三者都装好。每个文件都有 minisign 签名（验证方法见指南 B.1）。应用没有用付费证书做代码签名，所以第一次
启动时 Windows SmartScreen 和 macOS Gatekeeper 会提示（见指南 B.6）。

## 快速开始

1. **配置 cutex 和桌面端。** 按 [docs/install/AGENT-INSTALL.md](docs/install/AGENT-INSTALL.md) 操作（使用签名二进制，无须编译）。
   Mac 用户请在远端 Windows 或 Linux 主机上配置 cutex。
2. **打开应用。** 应用会检测正在运行的本机 cutex。要连接另一台电脑，用左上角主机菜单里的
   **「添加 SSH 主机…」**。
3. **添加 Profile**：设置 → Profile（ChatGPT 或 Claude 账号登录，或者 API key）。
4. **创建智能体**：点**「新建智能体」**（顶栏左边的「＋人像」图标），选一个文件夹和 Profile，就可以开始对话了。

有新版本时，「设置」旁边会出现**「更新」**按钮。直接解压安装的应用会打开下载页。主机在「设置 → 主机后端更新」里单独更新。
更详细的介绍见 [docs/QUICKSTART.md](docs/QUICKSTART.md)。

## 文档

- [安装、更新和排错](docs/install/AGENT-INSTALL.md)（英文）
- [快速上手](docs/QUICKSTART.md)
- [已知问题](docs/KNOWN-ISSUES.md)（应用里：设置 → 关于）
- [更新日志](CHANGELOG.md)
- [Claude Science 和 NCI 远程作业的可选模块](docs/install/ANU.md)
- [架构和产品决策](docs/DESIGN.md)
- [模块接口](docs/desktop-modules.md)、[如何写一个模块](docs/module-dev-guide.md)和[插件示例](examples/README.md)

## 平台支持

Windows x64 和 Linux x64 支持桌面端和后端。macOS 提供桌面端，可连接远端 cutex 主机。
远程连接使用 SSH 或可信的私有网络。平台与组件限制见[已知问题](docs/KNOWN-ISSUES.md)。

## 参与和支持

欢迎在 [GitHub issue](https://github.com/senxiu-official/cutex-desktop/issues) 里报 bug 或修正翻译。从源码构建或修改代码，
见 [CONTRIBUTING.md](CONTRIBUTING.md)。安全问题请按 [SECURITY.md](SECURITY.md) 私下报告。觉得有用的话，欢迎在 GitHub 上
点个 Star，方便更多人找到它。

## 相关项目

- [cutex](https://github.com/senxiu-official/cutex)：运行智能体、保存全部状态的后台服务。
- [cute-codex](https://github.com/senxiu-official/cute-codex)：智能体运行时，OpenAI Codex 的分支，支持智能体之间的消息输入。

## 许可和致谢

Apache License 2.0：见 [LICENSE](LICENSE) 和 [NOTICE](NOTICE)。第三方内容及其许可证列在 NOTICE 和 [LICENSES/](LICENSES) 里。

部分界面改编自 [ZCode](https://github.com/zai-org/ZCode)（Apache-2.0，Copyright 2026 Z.AI Co., Ltd），
改编的文件列在 [NOTICE](NOTICE) 里。

由 Codex、Claude、DeepSeek、GLM 和 Kimi 参与构建。产品名称是各自所有者的商标，提及不代表有任何关联或背书。
