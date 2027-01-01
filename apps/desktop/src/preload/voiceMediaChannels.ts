// The voice media window's two channels, copied from shared/voice (test/preloadBundles.test.ts keeps them equal).
// Kept here so only preload/voiceMedia.ts uses this module: a module two preload entries both import becomes a
// shared chunk, and a sandboxed preload cannot require one (the app window then never leaves its splash).
/** Media window → main: a reply to a command, or an event. */
export const VOICE_MEDIA_CHANNEL = "cutex-desktop:voice-media";
/** Main → media window: a command with its id. */
export const VOICE_MEDIA_COMMAND = "cutex-desktop:voice-media-command";
