// 项目可用 Profile in the mock preview: the host has `project-profile-scope-v1`; project `desktop` allows gamma, relay and omega
// (default gamma) and still lists a Profile the host no longer has (old-relay: 已删除, removable). The members on another
// Profile are counted out of scope. Other projects: no limit. Saving writes back here (a stale revision: the host's
// conflict). `?noprofilescope`: the host lacks the capability (no settings part, no tags).
// 极速 by account (`project-profile-ultrafast-policy-v1`): in `desktop`, relay is 总是, gamma 主管可选, omega follows the project;
// a map naming an account the list does not allow is refused as cutex does. `?noultrafastpolicy`: the host lacks it.
import { PROFILE_SCOPE_CONFLICT_CODE, PROJECT_PROFILE_SCOPE_FEATURE, PROJECT_PROFILE_ULTRAFAST_FEATURE, scopeDefaultValid, type ProjectProfileScope } from "@cutex-desktop/cutex-client/profileScope";
import type { DesktopApi, JobResult } from "../../../../shared/ipc";
import type { ModuleMock } from "../../dev/mockTypes";

const params = new URLSearchParams(typeof location === "undefined" ? "" : location.search);
const ultrafast = !params.has("noultrafastpolicy");

export const mock: ModuleMock = {
  features: { new: params.has("noprofilescope") ? [] : [PROJECT_PROFILE_SCOPE_FEATURE, ...(ultrafast ? [PROJECT_PROFILE_ULTRAFAST_FEATURE] : [])] },
  api(core) {
    type Stored = Omit<ProjectProfileScope, "outOfScopeMemberSessionIds" | "ultrafastPolicies"> & { ultrafastPolicies: Record<string, string> };
    const stored = new Map<string, Stored>([
      ["desktop", { revision: 3, allowedProfileIds: ["gamma", "relay", "omega", "old-relay"], defaultProfileId: "gamma", ultrafastPolicies: { gamma: "director_optional", relay: "always" } }],
    ]);
    const view = (projectId: string): ProjectProfileScope => {
      const s: Stored = stored.get(projectId) ?? { revision: 0, allowedProfileIds: [], defaultProfileId: null, ultrafastPolicies: {} };
      const snap = core.projectRecords();
      const out = s.allowedProfileIds.length === 0 ? [] : (snap.active ?? []).filter((row) => snap.hostRows?.[row.cutexSessionId]?.projectId === projectId && !s.allowedProfileIds.includes(row.profile ?? "")).map((row) => row.cutexSessionId);
      const { ultrafastPolicies, ...rest } = structuredClone(s);
      // Like cutex: the key is left out when the map is empty, and without the capability.
      return { ...rest, ...(ultrafast && Object.keys(ultrafastPolicies).length ? { ultrafastPolicies } : {}), outOfScopeMemberSessionIds: out };
    };
    const ok = <T,>(value: T): JobResult<T> => ({ ok: true, value });
    const api: Partial<DesktopApi> = {
      async projectProfileScope(projectId) {
        return ok(view(projectId));
      },
      async setProjectProfileScope(projectId, write) {
        const old = stored.get(projectId);
        const cur = old?.revision ?? 0;
        if (write.expectedRevision !== cur) return { ok: false, code: PROFILE_SCOPE_CONFLICT_CODE, message: "the Profile scope changed on another device" };
        if (!scopeDefaultValid(write.allowedProfileIds, write.defaultProfileId)) return { ok: false, code: "project_profile_default_not_allowed", message: "the default must be one of the allowed Profiles" };
        const allows = (id: string) => write.allowedProfileIds.length === 0 || write.allowedProfileIds.includes(id);
        const sent = ultrafast ? write.ultrafastPolicies : undefined;
        if (sent && Object.keys(sent).some((id) => !allows(id))) return { ok: false, code: "project_profile_ultrafast_policy_not_allowed", message: "an Ultrafast policy names an account the project does not allow" };
        // Omitted: kept for the accounts still allowed.
        const policies = sent ? { ...sent } : Object.fromEntries(Object.entries(old?.ultrafastPolicies ?? {}).filter(([id]) => allows(id)));
        stored.set(projectId, { revision: cur + 1, allowedProfileIds: [...write.allowedProfileIds], defaultProfileId: write.defaultProfileId, ultrafastPolicies: policies });
        return ok(view(projectId));
      },
    };
    return api;
  },
};
