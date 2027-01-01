# Optional desktop modules

Open **Settings → Modules** (设置 → 模块) and turn on the features you use. The switch applies
to this desktop. Host requirements refer to the machine running TethysUNE Core that the desktop connects to.
See the [installation guide](AGENT-INSTALL.md) to set up a host.

| Module | Use it when |
|---|---|
| [NCI remote jobs](#nci-remote-jobs) | You submit PBS jobs on the NCI Gadi supercomputer and want TethysUNE to track them. |
| [WhatsApp](#whatsapp) | You want service notifications from your own WhatsApp Web tab. |
| [Baidu Netdisk](#baidu-netdisk) | You want to browse and download files from a Baidu Netdisk account on a supported TethysUNE host. |

Modules marked **Optional** start off on new desktop installations. If the module row offers
**Download**, select it before turning on the module.

## NCI remote jobs

> This module requires a Linux host with the Job Service component.
> 本模块需要安装了 Job Service 组件的 Linux 主机。

Use this module to track jobs submitted to Gadi's PBS scheduler. TethysUNE Core polls `qstat` with a
dedicated SSH key limited to that command. Optional PBS notification emails can trigger an earlier
check. See the [NCI remote jobs reference](https://github.com/senxiu-official/tethys-une-core/blob/release/docs/NCI-REMOTE-JOBS.md).

### What you need

- **A Linux host.** The Job Service and the Gadi check exist only on Linux; a Windows or macOS host
  cannot run NCI jobs.
- **TethysUNE Core with NCI support**: otherwise the desktop page says "This host's TethysUNE Core has no
  NCI remote jobs support (needs a newer Linux TethysUNE Core)."; update TethysUNE Core.
- **The Job Service component**: the page (or the Jobs page) offers **Install Job Service**; or run
  `cutex component install job-service` on the host.
- **Your Gadi username** and a project with SU.
- **Ordinary SSH access from the host to Gadi** for the agent that submits (`ssh <username>@gadi.nci.org.au
  qsub …` must work in the agent's shell, with your own key). The dedicated key below cannot submit.
- **Gadi's SSH host key fingerprints from NCI**, from NCI's user documentation or the NCI help desk,
  to check what `ssh-keyscan gadi.nci.org.au` prints.
- **Optional: a mailbox for PBS mail**: a dedicated mailbox with IMAP over TLS (port 993) and an app
  password (e.g. Gmail with 2-step verification). It must receive mail from `pbs.gadi@nci.org.au`
  directly, because forwarding breaks the signature TethysUNE Core checks. Choose a mailbox that supports
  IMAP app passwords. Without a mailbox, TethysUNE Core checks every 6 hours by default and can check as often
  as every 30 minutes.

### Steps

1. Desktop: **Settings → Modules** → turn on **NCI remote jobs**. Then **Settings → Tools → NCI
   remote jobs**.
2. If the page asks for it, click **Install Job Service** and wait until it says it is ready.
3. **① Generate the key on the host.** Click **Generate key**. The private key stays in TethysUNE Core on the
   host and is never shown.
4. **② On Gadi** (log in as usual: `ssh <username>@gadi.nci.org.au`):
   1. Run `echo $HOME` and type the result into the page (e.g. `/home/123/ab1234`).
   2. Copy the helper script from the page and save it on Gadi as `~/.cutex/nci-qstat-only.py`
      (`mkdir -p ~/.cutex`, then paste it into the file). Check it with `sha256sum
      ~/.cutex/nci-qstat-only.py` against the SHA-256 the page shows.
   3. Run `chmod 700 ~/.cutex ~/.cutex/nci-qstat-only.py`.
   4. Copy the `authorized_keys` line from the page and append it as one line:
      `nano ~/.ssh/authorized_keys` (or `cat >> ~/.ssh/authorized_keys`), then
      `chmod 600 ~/.ssh/authorized_keys`.
5. **③ Gadi host keys.** On any computer run `ssh-keyscan gadi.nci.org.au`, paste the output lines
   into the page, compare the fingerprints the page shows with NCI's published ones, and tick
   **Checked against NCI's official fingerprints** only if they match.
6. **④ Username.** Type your Gadi username and click **Save ③④**.
7. **⑤ Mailbox (optional).** Server (e.g. `imap.gmail.com`), port 993, login, app password; turn on
   **Receive mail** and **Receive NCI mail**. In the mailbox, add a "never send to spam" rule for
   `pbs.gadi@nci.org.au`. Skip this step if you do not want mail.
8. **⑥ Turn the check on.** With a mailbox, click **Test mailbox connection** first. Turn on **Gadi
   check** and pick the interval.
9. Ask a Codex agent to run a small Gadi job (the `nci-gadi` skill tells it how). It appears on the
   **Jobs** page with its PBS id; step ② turns green after the first successful check, and the agent
   gets one message when the job ends.

If something is wrong, the page shows the reason under ⑥ (for example "Gadi refused the key": check
the `authorized_keys` line; "Gadi presented a host key you did not pin": check the fingerprints
again). The private key and the mail password stay in TethysUNE Core on the host and are never shown again.

To turn it off: **Delete check configuration** under ⑥ and delete the `cutex-qstat` line from Gadi's
`~/.ssh/authorized_keys`.


## WhatsApp

On desktop versions with a **WhatsApp** module, turn on **Browser** and **WhatsApp**. Under
**Settings → Notifications → WhatsApp**, open WhatsApp Web and sign in to your account. Use the module's settings to enable monitoring and choose
whether notifications show message previews. A supported local TethysUNE host supplies service notifications.

## Baidu Netdisk

Turn on **Baidu Netdisk** and open its page from the Shelf on a host that supports it. Connect your
Baidu Netdisk account there and choose a destination folder on that host when downloading files.
