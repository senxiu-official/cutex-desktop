# Cutex Desktop architecture

Cutex Desktop is an Electron client for persistent coding agents managed by cutex.
The 0.3 release series is named **Everflow**; the 0.2 series is **Beautiful World** and the
0.1 series is **First Take**. Feature availability follows the capabilities advertised by each
host and runtime.

## 1. Product scope

The desktop connects to local and remote hosts, displays conversations and host resources,
and submits explicit user actions. Desktop builds are available for Windows x64, Linux x64 and
macOS (Apple silicon and Intel). The cutex host services run on Windows x64 and Linux x64; on
macOS, the desktop connects to a supported remote host.

The client supports multiple hosts and separate users on a shared host. A host connection
has its own identity, device scope and user permissions. Access to a project or agent is
always enforced by the host. Two hosts owned by the same person can be paired for cross-host
collaboration in one step; what each host allows the other remains a host setting.

## 2. Process architecture

```text
cutex daemon
  ├─ persistent sessions, projects and accounts
  ├─ managed agent runtimes
  ├─ messages, delegations, approvals and alarms
  └─ Management v2 HTTP and event streams
                  │
         Electron main process
           ├─ host connections and credentials
           ├─ SSH tunnels and authenticated requests
           ├─ update verification and native dialogs
           └─ narrow preload IPC bridge
                  │
             React renderer
```

cutex owns business state and continues running when desktop windows close. Reconnecting
clients reload authoritative state and resume event reads. The desktop does not reproduce
host queue, delegation, lifecycle or permission logic in TypeScript.

On Linux, managed cutex installations use systemd user units. On Windows, they use the
cutex supervisor in a per-user Task Scheduler task. Persistent Runtime Host is a separate,
source-only project and is not a Cutex dependency. On supported hosts, maintenance mode pauses
agents, upgrades the backend and reports each step; it is shown only to the host owner.

## 3. Agents, projects and runtimes

An agent is one durable cutex session bound to one native thread. Forking creates a new
agent with a chosen name, account and model; reverting retains the agent identity. Formal
names can change on supporting hosts without changing session identity, and earlier names
remain available for lookup.

Projects group agents around a workspace and can assign a Director and deputies. Project
links and individual grants control which agents can communicate across project boundaries.
The host checks these permissions for every operation. Project members can address requests
to their Director on hosts that support member requests. Pausing an agent holds new turns and
never interrupts the current one.

An account represents provider and credential configuration on one host; releases before
0.3.0 called it a Profile, and older hosts and runtimes may still use that name in fields and
tools. Supported accounts can expose multiple runtime variants. Creating an agent selects a
variant; later account edits do not silently switch an existing agent to another runtime.
Runtime upgrades use explicit selection and preserve existing pins until the user upgrades
them. Models can be ordered or hidden per account, and archiving or deleting an account shows
its effect first.

Codex agents use cute-codex. Claude agents use the optional Claude runtime component.
DSH and Kimi source adapters require separately installed upstream CLIs and their declared
dependencies. Component archives are immutable per identity and platform. A runtime installed
through Get started can be undone while no agent uses it, and runtime cleanup states why each
remaining runtime is kept.

## 4. Workspace and navigation

A workspace groups conversation columns and their Shelves. A Shelf contains pages; pages
contain panes, and panes contain tabs. The Rail selects Shelf pages. The tray provides
pinned items and recent workspaces and can be fixed, hidden automatically or turned off.
Removing a Shelf page offers a short undo.

The sidebar lists agents by project, with active work separated from online idle and offline
agents. Independent agents and quick chats remain available beside project folders. Ordering
is configurable and can wait until the pointer leaves the roster. Remote lists populate
progressively. Cached lists are marked as synchronizing and are bound to the host identity
and access context. Archived agents load on demand, and hosts outside the active view poll
less frequently. While a window is in the background it pauses refreshing and, when it returns,
applies the missed updates in steps.

The Agent page is a Shelf page that follows the selected agent. It groups the agent's progress,
open items, delegations, rules and permissions, usage, information and management actions in
tabs; personal assistants use the same page. Project health is shown under Projects › All
projects; the separate read-only project board window was retired in 0.3.1. Every Settings page
has its own row in the settings navigation, and older settings links continue to open the
corresponding page.

Device appearance and layout preferences remain separate from host business state. Optional
user-layout synchronization follows the host capability and user setting. It does not transfer
project ownership, credentials or local workspace contents.

## 5. Message and event authority

Message admission, delivery and settlement come from the host. A client request has a stable
identity. Queued, held, delivered, failed and uncertain states are displayed from authoritative
records. An uncertain result is not automatically resent as a new operation. Whether a new
message is sent now or queued is decided from the current turn's records, not from the sidebar
summary.

Timeline and Next up display the records assigned to each surface by the host contract.
Eligible notices can accompany a user message on supporting hosts while keeping their own
canonical identities. An approval permits a request; it is not proof that execution completed.
Background events, incoming cards and agent browser actions do not take keyboard focus from the
composer while the owner is typing.

Conversation history and host catalogs are read incrementally. Attachment references avoid
repeating large image payloads where supported; older inline media remains readable. Streaming
Markdown aligns block geometry to the device-pixel grid at fractional display scales.

## 6. Host access and files

Local connections and SSH-forwarded remote connections use the same Management API.
Credentials remain in main. The renderer receives the data and methods required for its UI,
not host tokens or unrestricted network access.

Files, tree navigation, diffs and terminals use daemon APIs so remote hosts behave consistently.
The host validates workspace containment, permissions and symlink boundaries. The renderer does
not access the local filesystem or PTY directly as a fallback.

## 7. Browser and external content

Every browser tab belongs to one browser identity, with a separate cookie pool for each identity
and host. Owner identities are named profiles: the default identity retains the existing owner
partition, and further identities have their own. Agent-opened tabs use an agent-class identity:
by default the agent's own persistent identity, or a one-time in-memory identity that is cleared
when its last tab closes. The shared agent pool of earlier releases is kept as a legacy
owner-only identity while it still holds data. A tab's identity is fixed at creation; opening
under another identity creates a new tab. Host-bound owner browsing uses the shared My browser
page. History and address-bar search preferences belong to main; agents have no history read
API.

An agent reaches an owner identity only through that identity's access list or the owner's
explicit grant of one tab. The default access list is owner-only with send confirmation on. A
granted tab keeps that identity's logins, and the grant interface names the identity and its
signed-in sites without exposing cookie values. Granting a tab can permit account actions; it
is not a read-only guarantee. Grants last across turns until the owner takes the tab back, the
tab closes, the access list drops the agent or the desktop restarts. Owner input on a page never
pauses the agent; agent writes wait while the owner is typing, and Pause is an explicit action.

With send confirmation on, main holds an agent action that its classifier recognizes as a
submission (a submit or send control, implicit form submission, Enter in an editor, or
Ctrl/Meta+Enter in an editable field) until the owner allows it on a card with a trusted click.
In that mode an agent cannot accept a page dialog directly or answer a prompt without explicit
text. The classifier has limits: page scripts can send without a recognizable control, and
unfamiliar labels or controls inside closed shadow roots can be missed. Where the host supports
it, agents can answer page dialogs, read long pages in parts, edit fields, upload files
authorized for the task and save task downloads privately.

Agent-opened tabs run by default in a background carrier: an offscreen window in the same
identity session with the same hardening as a visible tab and its own input path. When an agent
writes to a held owner tab that is not on screen, main moves it into a carrier in the same
identity (logins stay; unsaved page content does not). A page that is visible but lacks
application focus is not moved; the agent's keystrokes use the page's own input path, so the
owner keeps the composer.

Saved passwords belong to an identity. On Windows, main seals entries to a vault key
protected by Windows Hello and stores ciphertext in Credential Manager. Fill, reveal,
copy and enabling the optional five-minute grace period require fresh native owner input.
Main checks Hello policy and exact origin; a tab with an agent lease cannot capture or
fill passwords. Copy requires verification even during grace, and lock/suspend clear the
memory cache. Linux requires safeStorage backed by libsecret/kwallet; basic_text is refused.
macOS uses the Keychain. Passwords never reach the renderer or the agent browser pool.
Windows alone lazily loads pinned koffi 3.3.8; other packages do not require koffi.

Background playback is a per-owner-tab choice; unticked tabs pause when off screen.
WhatsApp observation is a separate default-off module. It observes an owner tab only
while enabled, using the general service-notification contract, and shows the bound tab on
its own fixed Shelf page with the unread count on the Rail. While the tab is observed, closing
the page only hides it. Disabling observation retains the binding until the owner removes it.

External browser traffic uses the main-controlled browser egress proxy and the external-page
setting. A named owner identity can use a fixed upstream exit (HTTP or SOCKS5) configured in
main. Admission is per tab and origin. Renderer sessions and artifact frames remain
network-locked. Host control ports are never browser targets. Main decides popups, downloads
and site permissions.

On Windows, an optional, default-off native web tab preview renders new ordinary owner tabs in
a main-process view placed over their card instead of an embedded webview. Application overlays
appear only after main has hidden the native view beneath them, a hidden native page is denied
site permissions and downloads, and turning the preview off returns parked tabs to their cards.

Untrusted artifact pages and HTML files run in opaque sandboxed frames with `allow-scripts` and without
`allow-same-origin`, preload, Node or credentials. Artifact pages have no network access,
including loopback. The fixed page bridge supports only per-artifact storage, submission to
the page's agent after native confirmation, and user-gesture clipboard copy. Main validates
frame identity and request schemas. Storage is 5 MB per artifact with a 200 MB soft aggregate
limit and no automatic eviction.

## 8. Modules and contracts

The module registry supplies slots, lifecycle, settings and capability gates. The SDK and host
packages contain the source-exported module contract and lifecycle only; they do not contain
React, Electron, daemon protocol logic or another module engine. User and third-party modules
run in the application renderer with application trust after native owner confirmation. They
are not sandboxed and have no enforceable per-module permission checklist. Main never loads
third-party Node code. The retired opaque-frame plugin loader is not a module installation path.
The public `@cutex-desktop/module-api` provides stable, UI and experimental entries; fixed
main-process services provide module data storage and native file pick/save dialogs. Agent
HTML artifacts and HTML files retain their offline opaque frames.

Optional first-party modules, avatar themes and covers can be downloaded as signed packages.
Get started offers Minimal, Standard and Custom selections for a new installation, and packages
added there can be removed again with undo. Upgrading keeps existing modules, avatars and settings
rather than applying a preset. Packaged renderer files must be on a local or mapped drive;
launching directly from a UNC share is not supported.

Contract revisions include versioned declarations and slot snapshots. Protocol types are
generated from the native app-server schema. See [Desktop modules](desktop-modules.md),
[Module authoring](module-authoring.md), the [Module catalog](module-catalog.en.md) and the
[design references](design/README.md).

## 9. Persistence, compatibility and updates

cutex uses SQLite for migrated mutable business stores, JSONL for suitable append-only logs and
JSON for small configuration. Each store has one authoritative representation. Retained import
files can be stale after migration. API input is strict; persisted records preserve forward
compatibility as specified by their store contract.

The desktop detects capabilities per host and retains supported behavior on older hosts.
Desktop and backend versions advance independently and are updated separately. Signed release
metadata identifies migration boundaries; one-way migrations require explicit confirmation and
an offline backup.

Release packages are built by project Actions pipelines and verified with the embedded minisign
release keys. Updates and downloaded module packages verify signatures and hashes before
installation. Existing runtime pins are not silently reassigned by a desktop update.

Crash reports are not uploaded. Freeze evidence (long renderer frames and main-process stalls)
and performance records are written to local diagnostics files on this device, without page
attribute values or image data URLs.

## 10. Documentation

- [UI terminology](GLOSSARY.md)
- [Install and update](install/AGENT-INSTALL.md)
- [Optional modules](install/OPTIONAL-MODULES.md)
- [Quick start](../README.md#quick-start)
- [Known issues](KNOWN-ISSUES.md)
- [Changelog](../CHANGELOG.md)
- [Security policy](../SECURITY.md)
- [Module contract](desktop-modules.md)

Third-party source attribution and license terms are maintained in the repository LICENSE,
NOTICE and LICENSES files.

## Browser gestures, permissions and local certificates

A popup requires a native owner gesture in its tab within Chromium's transient activation window. Agent-dispatched input does not count. A blocked popup or download becomes a per-tab notice that only an owner click can redeem; downloads still use a save dialog. Popups remain registered app tabs rather than native child windows.

An owner-tab permission request while its window is hidden can wait for restoration within the same absolute two-minute deadline. Navigation or closing the tab cancels it. Agent-originated and windowless requests are denied.

Certificate verification remains enabled. In the owner browser pool only, a rejected LAN or loopback certificate can offer an explicit Open anyway action. Its exception binds the host connection, HTTPS origin and SHA-256 certificate fingerprint; a changed certificate requires another action. Public origins and agent tabs cannot receive this exception.
