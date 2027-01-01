// English strings of ./directorI18n.ts, apart from the zh-CN source so they stay out of the entry chunk: they load with the
// en catalog (i18n/index.tsx), only when the UI or a search needs English (0.2.0 beta perf audit, 2026-10-24).
import type { directorZh } from "./directorI18n";

export const directorEn: Record<keyof typeof directorZh, string> = {
  "projects.director.title": "Project handover",
  "projects.director.history": "Handover history",
  "projects.director.pageTitle": "{{Director}} handover history",
  "projects.director.label": "{{Director}}",
  "projects.director.showAll": "Show all {n}",
  "projects.director.showLess": "Show less",
  "projects.director.dismiss": "Got it",
  "projects.director.closeHistory": "Close history",
  "projects.director.none": "Unassigned",
  "projects.director.cleared": "{{Director}} cleared",
  "projects.director.vacant":
    "Assign {{a director}} before accepting handovers, approving history scopes or reissuing first messages. You can still read and discard items.",
  "projects.director.ownerOnly":
    "Only the {{owner}} may decide; the {{director}} cannot accept this item independently.",
  "projects.director.resolved": "Accepted by: {name}",
  "projects.director.proposed":
    "Requested by {from}; proposed recipient: {to}",
  "projects.director.refresh": "Refresh",
  "projects.director.loading": "Loading…",
  "projects.director.handovers": "Delegation handovers",
  "projects.director.starts": "First-message reviews",
  "projects.director.empty": "No items",
  "projects.director.quiet": "Nothing to act on",
  "projects.director.services": "{n} project services now managed by the new {{Director}}",
  "projects.director.evidence": "Source and evidence",
  "projects.director.changed":
    "{{Director}} changed from {from} to {to}.",
  "projects.director.responsibility":
    "Originally requested by {from}; now managed by {to}",
  "projects.director.source": "Originally requested by {name}",
  "projects.director.known": "Project provenance confirmed",
  "projects.director.unverified": "Provenance needs review",
  "projects.director.ownerScope": "History scope selected by {{owner}}",
  "projects.director.accept": "Accept handover",
  "projects.director.adopt": "Reissue",
  "projects.director.discard": "Discard item",
  "projects.director.confirm": "Confirm",
  "projects.director.cancel": "Cancel",
  "projects.director.confirmHandover":
    "Let the current {{Director}} control this delegation?",
  "projects.director.confirmAdopt":
    "Issue a new first message using the reviewed content?",
  "projects.director.confirmDiscard":
    "Discard this item? The member and history will remain.",
  "projects.director.unknown":
    "Delivery is unknown. Check its status; reissue is unavailable.",
  "projects.director.conflict":
    "The {{Director}} or item changed. Refreshed; review it before trying again.",
  "projects.director.uncertain":
    "The outcome is unconfirmed. Refresh and check before submitting again.",
  "projects.director.scope": "Choose history scope",
  "projects.director.scopeHelp":
    "Authorize only selected delegation IDs; you can also enter one ID per line.",
  "projects.director.selected": "{n} selected",
  "projects.director.confirmScope":
    "Allow the current {{Director}} to review these history handovers?",
  "projects.director.approveScope": "Approve selected scope",
  "projects.director.readBrief": "Read original task and delivery status",
  "projects.director.state.pending": "Pending",
  "projects.director.state.accepted": "Accepted",
  "projects.director.state.discarded": "Discarded",
  "projects.director.state.open": "Pending",
  "projects.director.state.deliveryUnknown": "Delivery unknown",
  "projects.director.state.adopted": "Reissued",
  "projects.director.state.superseded": "Previous handover superseded",
};
