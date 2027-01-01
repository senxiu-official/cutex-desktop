// 卸载 cutex (docs/deploy/UNINSTALL.md): main's preview in plain words — what stops, what is deleted (path + size), the
// personal data kept unless ticked, what is never touched — then one explicit confirmation (stronger when personal
// data is ticked), then the scheduled cleanup and its receipt. Main verifies the plan again on execute.
import { useEffect, useState, type ReactNode } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { bridge } from "../bridge";
import { useI18n, type MessageKey } from "../i18n";
import { isImeComposing } from "../lib/ime";
import { useOwnerWindow } from "../lib/ownerContext";
import { closeUninstallDialog, useUninstallDialog } from "../lib/uninstallDialog";
import { backendRemovable, backendRootConflict, blockingIssues, desktopOnlyHelps, initialChoice, issueWords, needsRecheck, planOf, selectionOf, sizeText, type UninstallChoice } from "../lib/uninstall";
import type { UninstallIssue, UninstallPath, UninstallPreview, UninstallResult, UninstallRetainedData } from "../../../shared/uninstall";
import { Button } from "./Button";
import { dialogPanel, dialogScrim } from "../lib/dialogShell";

const KIND_KEYS: Record<UninstallPath["kind"], MessageKey> = {
  desktopInstall: "uninstall.kind.desktopInstall",
  desktopData: "uninstall.kind.desktopData",
  backendInstall: "uninstall.kind.backendInstall",
  backendData: "uninstall.kind.backendData",
  shortcut: "uninstall.kind.shortcut",
  desktopEntry: "uninstall.kind.desktopEntry",
  icon: "uninstall.kind.icon",
  project: "uninstall.kind.project",
  other: "uninstall.kind.other",
};

export function UninstallDialog() {
  const open = useUninstallDialog((s) => s.open);
  return open ? <OpenUninstallDialog /> : null;
}

type Phase =
  | { at: "loading" }
  | { at: "error"; message: string }
  | { at: "review"; preview: UninstallPreview }
  | { at: "confirm"; preview: UninstallPreview }
  | { at: "running"; preview: UninstallPreview }
  | { at: "result"; preview: UninstallPreview; result: UninstallResult };

function OpenUninstallDialog() {
  const { t } = useI18n();
  const win = useOwnerWindow();
  const [phase, setPhase] = useState<Phase>({ at: "loading" });
  const [choice, setChoice] = useState<UninstallChoice>({ removeBackend: false, removeDesktopData: false, removeBackendData: false });
  const [nonce, setNonce] = useState(0);
  const busy = phase.at === "running" || (phase.at === "result" && phase.result.status === "scheduled");
  useEffect(() => {
    let live = true;
    setPhase({ at: "loading" });
    const api = bridge.uninstall;
    if (!api) { setPhase({ at: "error", message: t("uninstall.missing") }); return; }
    api.preview().then((preview) => { if (!live) return; setPhase({ at: "review", preview }); setChoice(initialChoice(preview)); })
      .catch((e: unknown) => { if (live) setPhase({ at: "error", message: e instanceof Error ? e.message : String(e) }); });
    return () => { live = false; };
  }, [nonce]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (!isImeComposing(e) && e.key === "Escape" && !busy) closeUninstallDialog(); };
    win.addEventListener("keydown", onKey);
    return () => win.removeEventListener("keydown", onKey);
  }, [busy, win]);
  const recheck = () => setNonce((n) => n + 1);
  async function execute(preview: UninstallPreview) {
    setPhase({ at: "running", preview });
    try {
      const result = await bridge.uninstall!.execute(selectionOf(preview, choice));
      setPhase({ at: "result", preview, result });
    } catch (e) {
      setPhase({ at: "result", preview, result: { status: "failed", issues: [{ code: "cleanupLaunchFailed", area: "desktop", blocking: true, detail: e instanceof Error ? e.message : String(e) }] } });
    }
  }
  return (
    <div {...dialogScrim({ onDismiss: () => void (!busy && closeUninstallDialog()) })}>
      <div role="dialog" aria-modal="true" aria-label={t("uninstall.title")} data-uninstall-dialog="" className={dialogPanel({ width: "lg", className: "flex flex-col p-4" })}>
        <h2 className="text-sm font-semibold">{t("uninstall.title")}</h2>
        <div className="mt-3 min-h-0 flex-1 space-y-4 overflow-y-auto pr-1 text-sm">
          {phase.at === "loading" && <p role="status" className="flex items-center gap-2 text-muted"><Icon name="loading" size="sm" className="animate-spin" />{t("uninstall.loading")}</p>}
          {phase.at === "error" && <p role="alert" className="text-danger">{t("uninstall.previewFailed", { error: phase.message })}</p>}
          {phase.at === "review" && <Review preview={phase.preview} choice={choice} setChoice={setChoice} recheck={recheck} />}
          {(phase.at === "confirm" || phase.at === "running") && <Confirm preview={phase.preview} choice={choice} />}
          {phase.at === "result" && <Result result={phase.result} />}
        </div>
        <Footer phase={phase} choice={choice} setChoice={setChoice} recheck={recheck} setPhase={setPhase} execute={execute} />
      </div>
    </div>
  );
}

function Footer({ phase, choice, setChoice, recheck, setPhase, execute }: { phase: Phase; choice: UninstallChoice; setChoice(c: UninstallChoice): void; recheck(): void; setPhase(p: Phase): void; execute(p: UninstallPreview): void }) {
  const { t } = useI18n();
  const row = (children: ReactNode) => <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-border pt-3">{children}</div>;
  const cancel = <Button onClick={closeUninstallDialog}>{t("dialog.cancel")}</Button>;
  if (phase.at === "loading") return row(cancel);
  if (phase.at === "error") return row(<>{cancel}<Button onClick={recheck}>{t("uninstall.recheck")}</Button></>);
  if (phase.at === "review") {
    const blocked = blockingIssues(phase.preview.issues, choice);
    const reason = blocked.length ? t("uninstall.blockedReason", { reason: issueWords(t, blocked[0]!) }) : null;
    return row(<>
      {cancel}
      {/* A disabled button gets no hover: the wrapper carries the reason (owner 2026-12-09). */}
      <span data-tip={reason ?? undefined} tabIndex={reason ? 0 : undefined} aria-label={reason ?? undefined}>
        <Button danger disabled={!!reason} onClick={() => setPhase({ at: "confirm", preview: phase.preview })}>{t("uninstall.next")}</Button>
      </span>
    </>);
  }
  if (phase.at === "confirm" || phase.at === "running") {
    const running = phase.at === "running";
    const data = choice.removeDesktopData || (choice.removeBackend && choice.removeBackendData);
    return row(<>
      <Button disabled={running} onClick={() => setPhase({ at: "review", preview: phase.preview })}>{t("uninstall.back")}</Button>
      <Button danger disabled={running} onClick={() => execute(phase.preview)}>{running ? t("uninstall.running") : t(data ? "uninstall.confirmWithData" : "uninstall.confirm")}</Button>
    </>);
  }
  const result = phase.result;
  // Scheduled: the app quits on its own (main); nothing to press.
  if (result.status === "scheduled") return null;
  const issues = result.issues;
  return row(<>
    <Button onClick={closeUninstallDialog}>{t("uninstall.close")}</Button>
    {desktopOnlyHelps(issues, choice) && <Button onClick={() => { setChoice({ ...choice, removeBackend: false, removeBackendData: false }); setPhase({ at: "review", preview: phase.preview }); }}>{t("uninstall.desktopOnlyAction")}</Button>}
    <Button variant={needsRecheck(issues) ? "primary" : undefined} onClick={recheck}>{t("uninstall.recheck")}</Button>
  </>);
}

function Section({ title, children, tone }: { title: string; children: ReactNode; tone?: "warn" }) {
  return (
    <section className="space-y-1.5">
      <h3 className={`text-xs font-medium ${tone === "warn" ? "text-warn" : "text-muted"}`}>{title}</h3>
      {children}
    </section>
  );
}

function PathRows({ paths, sizes = true }: { paths: readonly UninstallPath[]; sizes?: boolean }) {
  const { t } = useI18n();
  return (
    <ul className="space-y-1">
      {paths.map((p) => (
        <li key={`${p.kind}:${p.path}`} className="flex min-w-0 items-baseline gap-2 text-xs" data-uninstall-path={p.kind}>
          <span className="w-20 shrink-0 text-subtle">{t(KIND_KEYS[p.kind] ?? "uninstall.kind.other")}</span>
          <span className="selectable min-w-0 flex-1 truncate font-mono" title={p.path}>{p.path}</span>
          {sizes && <span className="shrink-0 tabular-nums text-subtle">{sizeText(p.bytes) ?? t("uninstall.sizeUnknown")}</span>}
        </li>
      ))}
    </ul>
  );
}

function RetainedData({ notice }: { notice?: UninstallRetainedData }) {
  const { t } = useI18n();
  if (!notice) return null;
  return (
    <span className="block min-w-0 space-y-1 text-xs" data-uninstall-retained="">
      <span className="block font-medium">{t("uninstall.retainedData")}</span>
      <bdi className="selectable block break-all font-mono">{notice.path}</bdi>
      {notice.detail && notice.detail !== notice.path && <span className="selectable block break-words text-subtle">{notice.detail}</span>}
    </span>
  );
}

function Issues({ issues, retainedData }: { issues: readonly UninstallIssue[]; retainedData?: UninstallRetainedData }) {
  const { t } = useI18n();
  // Put the notice with the affected issue, or on its own if apply returned no matching issue.
  const retainedIndex = retainedData ? issues.findIndex(issue => issue.path === retainedData.path || issue.detail === retainedData.path) : -1;
  const seen = new Set([retainedData?.path, retainedData?.detail]);
  function unique(value?: string) {
    if (!value || seen.has(value)) return undefined;
    seen.add(value);
    return value;
  }
  const rows = issues.map(issue => ({
    issue, path: unique(issue.path), detail: backendRootConflict(issue) ? undefined : unique(issue.detail),
  }));
  return (
    <>
      {rows.length > 0 && <ul className="space-y-1.5" role="alert">
        {rows.map(({ issue, path, detail }, i) => (
          <li key={`${issue.code}:${i}`} className={`flex gap-2 rounded-md p-2 text-xs ${issue.blocking ? "bg-danger/10 text-danger" : "bg-warn/10 text-warn"}`} data-uninstall-issue={issue.code}>
            <Icon name="warning" size="sm" className="mt-px shrink-0" />
            <span className="min-w-0">
              {issueWords(t, issue)}
              {path && <bdi className="selectable block break-all font-mono">{path}</bdi>}
              {detail && <span className="selectable block break-all text-subtle">{detail}</span>}
              {i === retainedIndex && <RetainedData notice={retainedData} />}
            </span>
          </li>
        ))}
      </ul>}
      {retainedIndex === -1 && <RetainedData notice={retainedData} />}
    </>
  );
}

function Review({ preview, choice, setChoice, recheck }: { preview: UninstallPreview; choice: UninstallChoice; setChoice(c: UninstallChoice): void; recheck(): void }) {
  const { t } = useI18n();
  const plan = planOf(preview, choice);
  const backendOk = backendRemovable(preview);
  const conflict = preview.issues.some(backendRootConflict);
  const backendHint = backendOk ? t("uninstall.scope.allHint") :
    conflict ? t("uninstall.issue.backendRootConflict") : t("uninstall.scope.backendMissing");
  const size = sizeText(plan.bytes);
  const projects = plan.keep.filter((p) => p.kind === "project");
  // Older backends placed the protected path directly in issue.detail.
  const kept = plan.keep.filter(p => p.kind !== "project" && !(p.kind === "backendData" &&
    (preview.retainedData?.path === p.path || preview.issues.some(issue => issue.path === p.path || issue.detail === p.path))));
  return (
    <>
      <p>{t("uninstall.intro")}</p>
      <Issues issues={preview.issues} retainedData={preview.retainedData} />
      {preview.issues.length > 0 && (
        <div className="flex gap-3 text-xs">
          <button type="button" className="text-accent hover:underline" onClick={recheck}>{t("uninstall.recheck")}</button>
          {/* A backend blocker: step around it by keeping the backend (owner: a blocker comes with an action). */}
          {desktopOnlyHelps(preview.issues, choice) && <button type="button" className="text-accent hover:underline" onClick={() => setChoice({ ...choice, removeBackend: false, removeBackendData: false })}>{t("uninstall.desktopOnlyAction")}</button>}
        </div>
      )}
      <Section title={t("uninstall.scope")}>
        <label className={`flex gap-2 ${backendOk ? "" : "opacity-60"}`} data-tip={backendOk ? undefined : backendHint}>
          <input type="radio" name="uninstall-scope" className="mt-0.5 accent-[var(--accent)]" disabled={!backendOk} checked={choice.removeBackend} onChange={() => setChoice({ ...choice, removeBackend: true })} />
          <span><span className="block">{t("uninstall.scope.all")}</span>{!conflict && <span className="block text-xs text-subtle">{backendHint}</span>}</span>
        </label>
        <label className="flex gap-2">
          <input type="radio" name="uninstall-scope" className="mt-0.5 accent-[var(--accent)]" checked={!choice.removeBackend} onChange={() => setChoice({ ...choice, removeBackend: false, removeBackendData: false })} />
          <span><span className="block">{t("uninstall.scope.desktop")}</span><span className="block text-xs text-subtle">{t("uninstall.scope.desktopHint")}</span></span>
        </label>
      </Section>
      {plan.services.length > 0 && (
        <Section title={t("uninstall.services")} tone="warn">
          <p className="text-xs">{t("uninstall.servicesHint")}</p>
          <ul className="list-disc pl-5 text-xs">{plan.services.map((s) => <li key={s.id} className="font-mono">{s.id}</li>)}</ul>
        </Section>
      )}
      <Section title={t("uninstall.remove")}>
        <PathRows paths={plan.remove} />
      </Section>
      <Section title={t("uninstall.data")}>
        <p className="text-xs text-subtle">{t("uninstall.dataHint")}</p>
        {plan.desktopData.length > 0 && (
          <DataChoice checked={choice.removeDesktopData} onChange={(v) => setChoice({ ...choice, removeDesktopData: v })} label={t("uninstall.data.desktop")} hint={t("uninstall.data.desktopHint")} paths={plan.desktopData} />
        )}
        {plan.backendData.length > 0 && (
          <DataChoice checked={choice.removeBackend && choice.removeBackendData} disabledReason={choice.removeBackend ? null : t("uninstall.data.backendKept")} onChange={(v) => setChoice({ ...choice, removeBackendData: v })} label={t("uninstall.data.backend")} hint={t("uninstall.data.backendHint")} paths={plan.backendData} />
        )}
      </Section>
      <Section title={t("uninstall.keep")}>
        <ul className="list-disc space-y-0.5 pl-5 text-xs">
          <li>{projects.length ? t("uninstall.keep.projectsListed") : t("uninstall.keep.projects")}</li>
          <li>{t("uninstall.keep.remote")}</li>
          {!choice.removeBackend && backendOk && <li>{t("uninstall.keep.backend")}</li>}
        </ul>
        {projects.length > 0 && <PathRows paths={projects} sizes={false} />}
        {kept.length > 0 && <PathRows paths={kept} sizes={false} />}
      </Section>
      <p className="text-xs text-subtle" data-uninstall-total="">{size ? t(plan.partial ? "uninstall.totalPartial" : "uninstall.total", { size }) : t("uninstall.totalUnknown")}</p>
    </>
  );
}

function DataChoice({ checked, onChange, label, hint, paths, disabledReason }: { checked: boolean; onChange(v: boolean): void; label: string; hint: string; paths: readonly UninstallPath[]; disabledReason?: string | null }) {
  const { t } = useI18n();
  return (
    <div className={`rounded-md border border-border p-2 ${disabledReason ? "opacity-60" : ""}`} data-tip={disabledReason ?? undefined}>
      <label className="flex gap-2">
        <input type="checkbox" className="mt-0.5 accent-[var(--danger)]" checked={checked} disabled={!!disabledReason} onChange={(e) => onChange(e.target.checked)} />
        <span className="min-w-0">
          <span className="block">{label}</span>
          <span className="block text-xs text-subtle">{hint}</span>
          {disabledReason ? <span className="block text-xs text-subtle">{disabledReason}</span> : <span className="block text-xs text-danger">{t("uninstall.data.permanent")}</span>}
        </span>
      </label>
      <div className="mt-1.5 pl-6"><PathRows paths={paths} /></div>
    </div>
  );
}

function Confirm({ preview, choice }: { preview: UninstallPreview; choice: UninstallChoice }) {
  const { t } = useI18n();
  const plan = planOf(preview, choice);
  const size = sizeText(plan.bytes);
  const data = [choice.removeDesktopData && plan.desktopData.length ? t("uninstall.data.desktopName") : null, choice.removeBackend && choice.removeBackendData && plan.backendData.length ? t("uninstall.data.backendName") : null].filter(Boolean) as string[];
  return (
    <div className="space-y-3" data-uninstall-confirm="">
      <p className="font-medium">{t(choice.removeBackend ? "uninstall.confirm.titleAll" : "uninstall.confirm.titleDesktop")}</p>
      <ul className="list-disc space-y-1 pl-5">
        {plan.services.length > 0 && <li>{t("uninstall.confirm.services", { n: plan.services.length })}</li>}
        <li>{size ? t("uninstall.confirm.remove", { size }) : t("uninstall.confirm.removeUnknown")}</li>
        <li>{t("uninstall.confirm.keep")}</li>
        <li>{t("uninstall.confirm.exit")}</li>
      </ul>
      {data.length > 0 ? (
        <p role="alert" className="rounded-md bg-danger/10 p-2 font-medium text-danger" data-uninstall-data-warning="">{t("uninstall.confirm.dataWarning", { items: data.join(t("uninstall.listJoin")) })}</p>
      ) : (
        <p className="text-xs text-subtle">{t("uninstall.confirm.dataKept")}</p>
      )}
      <RetainedData notice={preview.retainedData} />
      <p className="text-xs text-danger">{t("uninstall.confirm.irreversible")}</p>
    </div>
  );
}

function Result({ result }: { result: UninstallResult }) {
  const { t } = useI18n();
  if (result.status === "scheduled") {
    return (
      <div className="space-y-2" role="status" data-uninstall-result="scheduled">
        <p className="font-medium">{t("uninstall.result.scheduled")}</p>
        <p>{t("uninstall.result.exiting")}</p>
        <RetainedData notice={result.retainedData} />
        <Receipt path={result.receiptPath} />
        <p className="text-xs text-subtle">{t("uninstall.result.receiptHint")}</p>
      </div>
    );
  }
  return (
    <div className="space-y-2" data-uninstall-result={result.status}>
      <p className="font-medium">{t(result.status === "blocked" ? "uninstall.result.blocked" : "uninstall.result.failed")}</p>
      <Issues issues={result.issues} retainedData={result.retainedData} />
      {result.backendReceiptPath ? (
        <>
          <p data-uninstall-backend-continues="">{t("uninstall.result.backendContinues")}</p>
          <Receipt path={result.backendReceiptPath} label={t("uninstall.result.backendReceipt")} />
          {result.receiptPath && <Receipt path={result.receiptPath} label={t("uninstall.result.desktopReceipt")} />}
        </>
      ) : (
        result.receiptPath && <Receipt path={result.receiptPath} />
      )}
    </div>
  );
}

function Receipt({ path, label }: { path: string; label?: string }) {
  const { t } = useI18n();
  return (
    <div className="flex min-w-0 items-center gap-2 text-xs">
      <span className="shrink-0 text-subtle">{label ?? t("uninstall.result.receipt")}</span>
      <span className="selectable min-w-0 flex-1 break-all font-mono" data-uninstall-receipt="">{path}</span>
      <Button size="sm" onClick={() => void navigator.clipboard?.writeText(path)}>{t("uninstall.result.copy")}</Button>
    </div>
  );
}
