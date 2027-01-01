// @vitest-environment jsdom
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import source from "../src/main/iconDecode.js?raw";

// Exercise the actual bundled decoder up to the Blob boundary. No imported document is evaluated.
// Electron handles native bitmap decode. Stop here, before jsdom needs a canvas or image codec.
async function sanitize(xml: string) {
  let output: Blob | undefined;
  const done = new Error("image boundary");
  const decode = runInNewContext(`(${source})`, {
    document, DOMParser, XMLSerializer, TextDecoder, atob, Blob: (await import("node:buffer")).Blob,
    URL: { createObjectURL(blob: Blob) { output = blob; throw done; } },
  });
  try { await decode("image/svg+xml", Buffer.from(xml).toString("base64")); }
  catch (error) { if (error !== done) throw error; }
  return output!.text();
}

const svg = (child: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="48">${child}</svg>`;
describe("isolated SVG whitelist", () => {
  it("copies safe geometry and local gradients to a fresh 128px viewport", async () => {
    const result = await sanitize(svg('<title>private</title><defs><linearGradient id="ink"><stop stop-color="#00a"/></linearGradient></defs><g transform="rotate(25 12 3)"><path fill="url(#ink)" d="M0 0L22 6L6 33Z"/></g>'));
    expect(result).toContain('viewBox="0 0 36 48"');
    expect(result).toContain('width="128"');
    expect(result).toContain('url(#ink)');
    expect(result).not.toContain("private");
  });

  it.each([
    '<script>alert(1)</script>', '<foreignObject/>', '<image href="data:image/png;base64,AA=="/>',
    '<g onload="alert(1)"/>', '<g style="fill:red"/>', '<style>@import "other";</style>',
    '<use href="#a"/>', '<path fill="url(https://example.invalid/remote)"/>', '<path fill="url(&#47;x)"/>',
    '<animate/>', '<text>Hello</text>', '<g>'.repeat(26) + '</g>'.repeat(26),
  ])("rejects unsupported markup before rendering (%#)", async child => {
    await expect(sanitize(svg(child))).rejects.toThrow("invalid image");
  });

  it("refuses DTDs, XML stylesheets and oversized node trees", async () => {
    await expect(sanitize("<!DOCTYPE svg>" + svg(""))).rejects.toThrow();
    await expect(sanitize('<?xml-stylesheet href="remote"?>' + svg(""))).rejects.toThrow();
    await expect(sanitize(svg("<g/>".repeat(2001)))).rejects.toThrow();
  });
});
