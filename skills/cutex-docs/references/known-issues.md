# 已知问题

**最新列表以桌面应用为准：**「设置 › 关于」（Settings › About）里的「已知问题」（Known issues）会随发布更新，修好的问题会从那里移除；网页版在 GitHub 仓库 `senxiu-official/tethys-une` 的 `docs/KNOWN-ISSUES.md`。下面是桌面 0.3.1 发布时的列表。用户遇到的问题如果不在列表里，不要说它是已知问题。

## Fedora：屏蔽用户服务的超时 drop-in 会让服务模式无法使用
*Fedora: masking the user-service timeout drop-in blocks service mode*

Fedora 为每个用户服务提供 /usr/lib/systemd/user/service.d/10-timeout-abort.conf。TethysUNE Core 0.3.1 接受这个文件，但如果在 /etc/systemd/user/service.d/ 里用指向 /dev/null 的符号链接屏蔽了它，服务的安装和启动会被拒绝，报错会点名这个路径。

Fedora ships /usr/lib/systemd/user/service.d/10-timeout-abort.conf for every user service. TethysUNE Core 0.3.1 accepts that file, but if it is masked with a symbolic link to /dev/null in /etc/systemd/user/service.d/, service install and start are refused, and the error names that path.

**怎么办：** 删除这个屏蔽（符号链接），再按下一条的做法重试。计划在 TethysUNE Core 0.3.2 修复。

**Workaround:** Remove the mask (the symbolic link), then retry as described in the next entry. A fix is planned for TethysUNE Core 0.3.2.

## 服务安装被拒后直接重装，服务仍未启用
*A plain re-install after a refused service install leaves the services disabled*

service install 被拒绝时（例如因为报错点名的某个 drop-in），unit 文件和安装记录已经写入。再次运行 service install 会显示成功，但不会启用或启动服务。

When service install is refused (for example by a drop-in it names), the unit files and the install record are already written. Running service install again reports success but does not enable or start the services.

**怎么办：** 先处理报错指出的原因，再依次运行 cutex service uninstall 和 cutex service install。计划在 TethysUNE Core 0.3.2 修复。

**Workaround:** Fix the reported cause, then run cutex service uninstall followed by cutex service install. A fix is planned for TethysUNE Core 0.3.2.

## 容器或无 root 用户命名空间里的服务模式
*Service mode inside containers or rootless namespaces*

服务模式会检查 systemd drop-in 是否归 root 所有。在容器或无 root 的用户命名空间里，文件所有者和主机上不一样，服务模式可能因此被拒绝。

Service mode checks that systemd drop-ins are owned by root. Inside a container or a rootless user namespace, ownership is not what it is on the host, so service mode may be refused there.

**怎么办：** 在主机本身上安装和管理服务模式。

**Workaround:** Install and manage service mode on the host itself.

## Linux 上 Codex 沙盒需要系统安装 bubblewrap
*Codex sandbox on Linux needs bubblewrap installed*

Linux 版 Native 0.177.3-r86 不自带 bubblewrap，Linux 主机上的 Codex 智能体使用系统里的 bwrap。系统没有安装 bwrap，或主机策略（例如 AppArmor）不允许它创建用户命名空间时，需要在沙盒里运行的命令无法启动。透明 TCP 代理模式另外需要网络命名空间、IPv6、/dev/net/tun 的读写权限，以及 Linux 5.3 或更新版本（pidfd_open）。

Native 0.177.3-r86 for Linux does not include bubblewrap, so Codex agents on a Linux host use the system bwrap. If bwrap is not installed, or the host policy (for example AppArmor) does not let it create user namespaces, commands that run in the sandbox cannot start. Transparent TCP proxy mode also needs network namespaces, IPv6, read/write access to /dev/net/tun, and Linux 5.3 or newer (pidfd_open).

**怎么办：** 安装 bubblewrap（例如 sudo apt install bubblewrap），并确认主机允许它创建用户命名空间。显式代理模式能用，不代表透明 TCP 模式也能用。

**Workaround:** Install bubblewrap (for example sudo apt install bubblewrap) and make sure the host lets it create user namespaces. Explicit proxy mode working on a host does not mean transparent TCP mode will.

## 第三方运行时的遥测未能验证
*Telemetry of third-party runtimes could not be verified*

Claude Code、Kimi Code、Google Antigravity 等第三方运行时的遥测行为，TethysUNE 无法验证，因此不会显示为已关闭。

TethysUNE cannot verify the telemetry behaviour of third-party runtimes such as Claude Code, Kimi Code and Google Antigravity, so it does not report their telemetry as off.

**怎么办：** 请查阅各运行时厂商文档中的遥测设置。

**Workaround:** Review each vendor's documentation for its telemetry settings.

## 受管的 Claude Code 进程中部分远端功能受影响
*Some remote Claude Code features are affected in managed processes*

TethysUNE 启动的 Claude Code 进程默认关闭遥测、错误上报和非必要的后台请求。依赖远端功能标志的功能会受影响，包括远程控制、channels、部分连接器的文件传输，以及技能和插件的自动同步。非交互会话和子智能体中的 MCP tasks 不可用，advisor 工具是否可用取决于提供商和版本。已选择的快速模式会保留，组织明确禁用时仍遵循组织设置。不会改写你的全局 Claude 设置。

Claude Code processes started by TethysUNE turn off telemetry, error reporting and non-essential background requests. Features that depend on remote feature flags are affected, including remote control, channels, file transfer in some connectors, and automatic skill and plugin sync. MCP tasks are unavailable in non-interactive sessions and subagents, and the advisor tool depends on the provider and version. A fast mode you have chosen is kept unless your organization disables it. Your global Claude settings are not changed.

**怎么办：** 需要这些功能时，在 TethysUNE 之外单独运行 Claude Code。

**Workaround:** Run Claude Code on its own, outside TethysUNE, when you need these features.

## 来源

桌面仓库 `docs/known-issues.json`（应用内「已知问题」的数据）。
