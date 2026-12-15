/**
 * What may be printed when the server cannot start. Driver messages can quote the connection string, so only the
 * type, error code and failed system call are shown (our own configuration and backup messages are safe in full).
 */
export function describeStartupError(error: unknown): string {
  if (!(error instanceof Error)) return 'unknown';
  if (error.name === 'ConfigError' || error.name === 'BackupFileError') return error.message;
  const { code, syscall } = error as Error & { code?: unknown; syscall?: unknown }; // Node adds these
  return [error.name, code, syscall].filter((part) => typeof part === 'string' || typeof part === 'number').join(' ');
}
