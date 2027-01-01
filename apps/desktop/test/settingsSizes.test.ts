// Owner 2026-12-18, UI audit D2 / D3 (docs/design/settings-rules.md §10): settings body text is 13 px like the rest of
// the app, a card title 15 px, and a top-level settings card has the 16 px corners of the other cards.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const src = (p: string) => readFileSync(join(process.cwd(), "src/renderer/src/components/settings", p), "utf8");

it("D2: the shared settings pieces use 13 px body text and a 15 px card title; no 14 px left in Form", () => {
  const form = src("Form.tsx");
  expect(form).not.toMatch(/\btext-sm\b/);
  expect(form).toMatch(/font-semibold \$\{compact \? "text-ui\/\[inherit\]" : "text-title"\}/);
  expect(form).toMatch(/data-setting-label-line="" className="[^"]*\btext-ui\b/);
  expect(form).toMatch(/const FIELD = "[^"]*\btext-ui\b/);
  expect(form).toMatch(/data-list-row-title/);
});

it("D3: a top-level settings card (and the banner, the profile cards, the preview band) has 16 px corners", () => {
  const form = src("Form.tsx");
  expect(form).not.toMatch(/\brounded-xl\b/);
  expect(form).toMatch(/: "rounded-card border border-card-border bg-surface px-4 py-1"/);
  expect(form).toMatch(/data-settings-banner=\{tone\} className=\{`[^`]*\brounded-card\b/);
  expect(src("ProfileCard.tsx")).toMatch(/group\/profile cursor-pointer rounded-card border/);
  expect(src("ProfileEditor.tsx")).toMatch(/<section className=\{`mb-6 rounded-card border/);
  expect(src("PreviewBand.tsx")).toMatch(/-my-1 rounded-card[\s\S]*rounded-b-card/);
});
