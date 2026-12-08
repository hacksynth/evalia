export type EvaliaErrorCode =
  | "network_error"
  | "timeout"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "rate_limited"
  | "precondition_required"
  | "validation_error"
  | "server_error"
  | "insecure_url"
  | "unknown";

export interface EvaliaApiErrorInit {
  message: string;
  status: number;
  code: EvaliaErrorCode;
  retryable: boolean;
  retryAfterSeconds?: number;
  details?: unknown;
  cause?: unknown;
}

export class EvaliaApiError extends Error {
  readonly status: number;
  readonly code: EvaliaErrorCode;
  readonly retryable: boolean;
  readonly retryAfterSeconds?: number;
  readonly details?: unknown;

  constructor(init: EvaliaApiErrorInit) {
    super(init.message, { cause: init.cause });
    this.name = "EvaliaApiError";
    this.status = init.status;
    this.code = init.code;
    this.retryable = init.retryable;
    this.retryAfterSeconds = init.retryAfterSeconds;
    this.details = init.details;
  }
}

export function mapHttpStatusToErrorCode(status: number): EvaliaErrorCode {
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 400 || status === 422) return "validation_error";
  if (status === 412) return "precondition_required";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "server_error";
  return "unknown";
}

export function isRetryableHttpStatus(status: number): boolean {
  return status === 408 || status === 429 || (status >= 500 && status <= 599);
}

export function normalizeApiError(err: unknown): EvaliaApiError {
  if (err instanceof EvaliaApiError) {
    return err;
  }

  if (err instanceof Error) {
    if (err.name === "AbortError" || err.name === "TimeoutError") {
      return new EvaliaApiError({
        message: "Request timed out. Please check your connection to the Evalia server.",
        status: 0,
        code: "timeout",
        retryable: true,
        cause: err,
      });
    }

    // Standard fetch network errors (TypeError in browsers/Node/RN)
    if (err instanceof TypeError || /fetch failed|network|ECONNREFUSED|ENOTFOUND/i.test(err.message)) {
      return new EvaliaApiError({
        message: err.message || "Unable to reach the Evalia server.",
        status: 0,
        code: "network_error",
        retryable: true,
        cause: err,
      });
    }

    return new EvaliaApiError({
      message: err.message || "Unexpected client error.",
      status: 0,
      code: "unknown",
      retryable: false,
      cause: err,
    });
  }

  return new EvaliaApiError({
    message: typeof err === "string" ? err : "Unexpected client error.",
    status: 0,
    code: "unknown",
    retryable: false,
    cause: err,
  });
}

export function isRetryableError(err: unknown): boolean {
  return normalizeApiError(err).retryable;
}
