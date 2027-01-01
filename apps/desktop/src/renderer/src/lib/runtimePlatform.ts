/** Platform words for the host (`windows-x64` → Windows); unknown ones as sent. */
export function platformName(platform: string | null): string | null {
  if (!platform) return null;
  const p = platform.toLowerCase();
  return p.startsWith("windows") ? "Windows" : p.startsWith("macos") || p.startsWith("darwin") ? "macOS" : p.startsWith("linux") ? "Linux" : platform;
}
