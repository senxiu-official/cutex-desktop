import { expect, it } from "vitest";
import { translate } from "../src/renderer/src/i18n";
import { attachmentFailure } from "../src/renderer/src/lib/attachmentFailure";

for (const kind of ["file", "image"] as const) {
  const fallback = translate(kind === "file" ? "fileUpload.failed" : "image.actionFailed");
  it(`hides unstructured ${kind} picker errors and unsafe codes`, () => {
    for (const error of [
      new Error("uploads closed"), new Error("invalid file upload request"),
      new Error("Error invoking remote method 'daemon:invoke': Error: /private/user/path"),
      { code: "bad /private/path" }, { code: "x".repeat(65) }, "PRIVATE",
    ]) expect(attachmentFailure(kind, error)).toBe(fallback);
  });
  it(`keeps only the safe ${kind} code and localizes selection limits`, () => {
    const code = kind + "_unavailable";
    const wrap = (detail: string) => new Error("Error invoking remote method 'daemon:invoke': Error: " + detail);
    for (const error of [wrap(code + ": /private/user/path"), wrap(code), { code, message: "PRIVATE" }]) {
      expect(attachmentFailure(kind, error)).toBe(translate("unknownCode.with", { words: fallback, code }));
    }
    const limit = kind + "_selection_too_many";
    for (const error of [new Error(limit), wrap(limit)]) {
      expect(attachmentFailure(kind, error)).toBe(kind === "file"
        ? translate("fileUpload.selectionLimit", { n: 64 }) : translate("composer.image.selectionLimit", { n: 10 }));
    }
  });
}
