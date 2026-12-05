export class SafeExportError extends Error {
  constructor(message: string) { super(message); this.name = 'SafeExportError'; }
}
/** Only locally authored static errors and allowlisted filesystem codes reach users. */
export function safeErrorMessage(error: unknown): string {
  if (error instanceof SafeExportError) return error.message;
  if (error && typeof error === 'object' && 'code' in error) {
    const code = error.code;
    if (typeof code === 'string' && ['EACCES', 'EPERM', 'ENOENT', 'ENOSPC', 'EEXIST', 'EBUSY', 'ENOTDIR', 'EISDIR', 'EROFS', 'EXDEV', 'ENAMETOOLONG'].includes(code)) return `Output filesystem operation failed (${code}); check output paths, available space, and permissions`;
  }
  return 'Dataverse definition retrieval or validation failed; check permissions and API availability';
}
