// Replay a single change in either direction. A crash can leave any prefix
// applied. Never overwrite a value changed independently since capture.
export function restoreEntry<T>(
  read: () => T, write: (value: T) => void, before: T, after: T, rollback: boolean,
): void {
  const current = read();
  const expected = rollback ? after : before;
  const desired = rollback ? before : after;
  if (JSON.stringify(current) === JSON.stringify(desired)) return;
  if (JSON.stringify(current) !== JSON.stringify(expected)) throw new Error("Launcher entry changed since capture");
  write(desired);
  if (JSON.stringify(read()) !== JSON.stringify(desired)) throw new Error("Launcher entry verification failed");
}
