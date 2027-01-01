// The public project repository (github.com/senxiu-official/tethys-une) and the files the app reads
// from its `release` branch. Shared by main (known-issues fetch) and renderer (project links).
export const PROJECT_REPO = { owner: "senxiu-official", repo: "tethys-une" } as const;
export const PROJECT_REPO_URL = `https://github.com/${PROJECT_REPO.owner}/${PROJECT_REPO.repo}`;
export const PROJECT_RELEASE_PAGE = `${PROJECT_REPO_URL}/releases`;
export const CORE_REPO_URL = `https://github.com/${PROJECT_REPO.owner}/tethys-une-core`;
/** The branch public releases (and their docs) are published on. */
export const RELEASE_BRANCH = "release";
export const RELEASE_BLOB = `${PROJECT_REPO_URL}/blob/${RELEASE_BRANCH}`;
/** Raw file URL of `path` on the release branch (raw.githubusercontent.com, no redirect). */
export function releaseRawUrl(path: string): string {
  return `https://raw.githubusercontent.com/${PROJECT_REPO.owner}/${PROJECT_REPO.repo}/${RELEASE_BRANCH}/${path}`;
}
