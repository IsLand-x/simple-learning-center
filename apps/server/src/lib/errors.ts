export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly expose = status < 500,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export function statusError(status: number, message: string, options?: { expose?: boolean }) {
  return new HttpError(status, message, options?.expose ?? status < 500);
}

export function errorHasCode(error: unknown, code: string): boolean {
  return Boolean(
    error && typeof error === "object" && "code" in error && (error as { code?: unknown }).code === code,
  );
}
