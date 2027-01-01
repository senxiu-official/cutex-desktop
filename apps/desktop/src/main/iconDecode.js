// Loaded as source into a sandboxed, disposable WebContents. There is no preload, Node or network.
// Only the final raster and two alpha/colour statistics may cross back to the importer.
async (mime, data) => {
  const unsafe = () => { throw Error("invalid image"); };
  const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
  const svg = () => {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(text)) unsafe();
    const ns = "http://www.w3.org/2000/svg";
    const xml = new DOMParser().parseFromString(text, "image/svg+xml");
    const root = xml.documentElement;
    if (root.localName !== "svg" || xml.doctype || xml.querySelector("parsererror")) unsafe();
    const elements = new Set("svg g defs path rect circle ellipse line polygon polyline linearGradient radialGradient stop title desc".split(" "));
    const attrs = new Set(("id viewBox preserveAspectRatio x y width height x1 y1 x2 y2 cx cy r rx ry fx fy fr d points transform " +
      "stroke stroke-width stroke-dasharray stroke-dashoffset stroke-miterlimit stroke-linecap stroke-linejoin stroke-opacity " +
      "opacity color fill fill-rule fill-opacity gradientUnits gradientTransform spreadMethod offset stop-color stop-opacity").split(" "));
    let count = 0, chars = 0;
    function copy(src, depth) {
      if (++count > 2000 || depth > 24 || !elements.has(src.localName) || (src.namespaceURI && src.namespaceURI !== ns)
        || (depth && src.localName === "svg")) unsafe();
      const dest = document.createElementNS(ns, src.localName);
      for (const a of src.attributes) {
        if (a.name === "xmlns" && a.value === ns || a.name === "xmlns:xlink" && a.value === "http://www.w3.org/1999/xlink") continue;
        if (a.name === "version" || a.name === "class" || a.name === "role" || a.name.startsWith("aria-")) continue;
        const value = a.value.trim();
        if (!attrs.has(a.name) || a.namespaceURI || (chars += value.length) > 262144) unsafe();
        if (!/^[a-z0-9#.,% \t\r\n()+_-]*$/i.test(value)) unsafe();
        if (/url|[()]/i.test(value) && !/^(?:url\(#[\w-]+\)|(?:rgb|rgba|hsl|hsla)\([0-9.,% ]+\))$/.test(value)
          && !(["transform", "gradientTransform"].includes(a.name) && /^(?:(?:matrix|scale|rotate|translate|skewX|skewY)\([0-9., e+-]+\)[ ,]*)+$/i.test(value))) unsafe();
        dest.setAttribute(a.name, value);
      }
      for (const child of src.children) dest.append(copy(child, depth + 1));
      return dest;
    }
    const clean = copy(root, 0);
    if (!clean.hasAttribute("viewBox")) {
      const dims = ["width", "height"].map(k => Number(clean.getAttribute(k)?.replace(/px$/, "")));
      if (!dims.every(n => n > 0 && n <= 2048)) unsafe();
      clean.setAttribute("viewBox", "0 0 " + dims.join(" "));
    }
    const box = clean.getAttribute("viewBox").trim().split(/[\s,]+/).map(Number);
    if (box.length !== 4 || box.some(n => !Number.isFinite(n)) || box[2] <= 0 || box[3] <= 0) unsafe();
    clean.setAttribute("width", "128");
    clean.setAttribute("height", "128");
    clean.setAttribute("preserveAspectRatio", "xMidYMid meet");
    return new XMLSerializer().serializeToString(clean);
  };
  const url = URL.createObjectURL(new Blob([mime === "image/svg+xml" ? svg() : bytes], { type: mime }));
  try {
    const img = new Image();
    // An unattached Chromium surface can suspend Image.decode() while awaiting a compositor frame.
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(Error("invalid image"));
      img.src = url;
    });
    const w = img.naturalWidth, h = img.naturalHeight;
    if (!w || !h || w > 2048 || h > 2048) unsafe();
    const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    const size = 128;
    ctx.canvas.width = ctx.canvas.height = size;
    const scale = size / Math.max(w, h);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, (size - w * scale) / 2, (size - h * scale) / 2, w * scale, h * scale);
    const pixels = ctx.getImageData(0, 0, size, size).data;
    let visible = 0, solid = 0, mono = true, first = null;
    // Lossy WebP blurs chroma near the transparent boundary. Inspect opaque interiors first,
    // keeping the strict whole-shape comparison for line art without enough interior samples.
    let interior = 0;
    const sums = [0, 0, 0];
    const inset = Math.max(1, Math.ceil(1.5 * scale));
    const innerPixel = i => {
      const p = i / 4, x = p % size, y = Math.floor(p / size);
      if (x < inset || y < inset || x + inset >= size || y + inset >= size) return false;
      for (const delta of [-inset, inset, -size * inset, size * inset]) {
        if (pixels[i + 4 * delta + 3] < 245) return false;
      }
      return pixels[i + 3] >= 245;
    };
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3]) visible++;
      if (pixels[i + 3] <= 128) continue;
      solid++;
      first ??= pixels.slice(i, i + 3);
      if (mono && first.some((v, k) => Math.abs(v - pixels[i + k]) > 12)) mono = false;
      if (mime === "image/webp" && innerPixel(i)) {
        interior++;
        for (let k = 0; k < 3; k++) sums[k] += pixels[i + k];
      }
    }
    if (!visible) unsafe();
    if (!mono && interior >= Math.max(64, solid * 0.4)) {
      const center = sums.map(v => v / interior);
      let different = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (innerPixel(i) && center.some((v, k) => Math.abs(v - pixels[i + k]) > 18)) different++;
      }
      mono = different <= interior * 0.01;
    }
    const coverage = solid / (size * size);
    let result = ctx.canvas.toDataURL("image/png");
    if (result.length > 87380) result = ctx.canvas.toDataURL("image/webp", 0.94);
    return { result, mono, canMask: coverage >= 0.02 && coverage < 0.6 };
  } finally { URL.revokeObjectURL(url); }
}
