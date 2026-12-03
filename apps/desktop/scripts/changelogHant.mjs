// The Traditional Chinese converters for the bundled changelog (scripts/bundle-changelog.mjs, test/changelog.test.ts):
// the app's own Hant rules (repository scripts/generate-hant-regions.mjs + hant-region-review.mjs: OpenCC cn→twp / cn→hk
// with the reviewed UI terms, protected tokens kept).
import OpenCC from "opencc-js";
import { regionalValue } from "../../../scripts/generate-hant-regions.mjs";
import { reviewed } from "../../../scripts/hant-region-review.mjs";

export function changelogHantConverters() {
  const tw = OpenCC.Converter({ from: "cn", to: "twp" });
  const hk = OpenCC.Converter({ from: "cn", to: "hk" });
  // No key: key-level reviewed overrides never apply to release notes, the phrase and pattern rules do.
  return {
    tw: (zh) => regionalValue("", zh, tw, reviewed.TW),
    hk: (zh) => regionalValue("", zh, hk, reviewed.HK),
  };
}
