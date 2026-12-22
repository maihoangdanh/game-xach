export class ServiceError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, status = 409) { super(code); this.code = code; this.status = status; }
}
export function ensure(condition: unknown, code: string, status = 409): asserts condition {
  if (!condition) throw new ServiceError(code, status);
}
export function isPgError(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === code;
}
