if (typeof window === "undefined" && typeof navigator !== "undefined") {
  Object.defineProperties(navigator, {
    language: { configurable: true, value: "zh-CN" },
    languages: { configurable: true, value: Object.freeze(["zh-CN"]) },
  });
}
