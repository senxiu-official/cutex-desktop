---
name: cutex-docs
description: 当用户询问 TethysUNE 桌面应用和 TethysUNE Core（原 Cutex）的基本概念、安装、首次使用、升级或已知问题时，查阅这份简明手册。Use when the user asks what TethysUNE is, how to install, start using or update the TethysUNE desktop app and its TethysUNE Core host backend (formerly Cutex), or whether something is a known issue.
---

<!--
Distribution: this folder (skills/cutex-docs in the desktop repository; every desktop package
carries it at <desktop base>/current/skills/cutex-docs and, with the same content, as
`skills/tethysune-docs`) is an optional skill for the user's own coding agent. Copy the whole folder into that agent's skills directory, e.g.
~/.claude/skills/cutex-docs (Claude Code) or ~/.agents/skills/cutex-docs (Codex CLI / cute-codex).
Rewritten for desktop 0.3.1 "Everflow" (the first public 0.3 release; 0.3.0 was never released); topics that could not be kept accurate were removed.
-->

# TethysUNE 简明手册（供 agent 查阅）

这份手册只覆盖四件事：基本概念、安装与首次使用、升级、已知问题。按问题读取对应的 reference，不必一次全部加载。先分清用户说的是桌面应用 TethysUNE、主机上的 TethysUNE Core，还是智能体程序。

0.3.1 桌面包在 `<安装目录>/current/skills/` 下提供内容相同的 `tethysune-docs` 和 `cutex-docs`。任选一份完整复制，保留目录名和 `references/`：新安装可复制到 `~/.claude/skills/tethysune-docs`（Claude Code）或 `~/.agents/skills/tethysune-docs`（Codex CLI / cute-codex）；已经在用 `cutex-docs` 的助手可沿用原入口。详见[安装指南](https://github.com/senxiu-official/tethys-une/blob/release/docs/install/AGENT-INSTALL.md)。

| 用户问题 | 读取 |
|---|---|
| TethysUNE 是什么、主机、智能体、项目、主管、账号、委托、审批、回合、暂停 / 中断 / 停止 | [concepts.md](references/concepts.md) |
| 下载与验签、首次启动的系统提示、开始使用（登录 ChatGPT / Claude / API key / 国产模型）、精简 / 标准 / 自定、更新桌面、更新主机后端（含维护升级）、签名引导安装器、智能体程序、卸载、日志 | [install-upgrade.md](references/install-upgrade.md) |
| 某个功能不可用、是不是已知问题（Linux 服务模式、Linux 沙盒、第三方运行时的遥测、Claude Code 受影响的功能） | [known-issues.md](references/known-issues.md) |

## 使用这份手册

1. **用用户的语言回答。** 引用界面文字时按用户界面的语言给出：手册写作「中文」（English），英文界面就引用括号里的英文；不确定时两者都给。界面里的「智能体」「主管」等用语可以在「设置 › 通用 › 术语」（Settings › General › Terminology）里改，用户看到的词可能不同。
2. **本手册按桌面 0.3.1 的源码写成。** 0.3.1 的桌面包和启动程序仍沿用旧名称（`cutex-desktop-<版本>-*`、`cutex` / `cutex.exe`），0.3.2 起改用新名称。功能是否可用取决于那台主机的 TethysUNE Core 报告的能力，而不是版本号；旧主机上相关入口会隐藏或说明原因。用户眼前的界面与手册不一致时，以用户的界面为准。
3. **手册没有覆盖的问题**（具体设置项、账号细节、命令行、报错排查等）：不要凭记忆或旧版资料补步骤。请用户描述界面上看到的文字，或查看界面里的说明（许多设置项旁有 ⓘ 提示，「设置」顶部的搜索可以按名称找到设置项）；命令行用 `cutex --help` 和 `cutex <命令> --help` 查看当前主机实际支持的命令（0.3.1 的命令名仍是 `cutex`；签名引导安装器另外建了同一程序的 `tethys-une-core` 入口）。
4. **不要为解释问题而重启后端、停止正在工作的智能体或重置状态。** 用户明确要求时，在授权范围内执行。
5. **凭据：** 不向用户索要 API key、token 或身份密钥，不把它们写进聊天、命令参数或示例，也不读取剪贴板。账号凭据由用户本人在桌面界面或主机终端里输入。

本技能不提供安装脚本，不授予部署或向其他 agent 发送消息的权限。
