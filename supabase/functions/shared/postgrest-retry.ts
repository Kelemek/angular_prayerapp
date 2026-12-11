/**
 * Shared PostgREST retry for the reminder Edge Functions.
 *
 * The four inlined copies agreed on which errors are transient and on
 * exponential delay (`baseDelayMs * 2^attempt`). They did not agree on
 * defaults, so every call site passes one of these presets:
 *
 * - `DISPATCH_BOOTSTRAP_RETRY`: dispatcher `admin_settings` bootstrap.
 *   5 attempts, 500ms base, do not copy a response status onto the error.
 * - `REMINDER_QUERY_RETRY`: hourly prayer, hourly memorization, and
 *   per-item reminder reads. 4 attempts, 400ms base, copy a truthy response
 *   `status` onto `error` when `error.status` is nullish.
 *
 * A non-transient error returns on that attempt. The last attempt returns
 * without sleeping. Delay uses `setTimeout` unless a test passes `sleep`.
 */

export type PostgrestQueryError = {
  message: string;
  code?: string;
  status?: number;
};

export type PostgrestQueryResult<T> = {
  data: T | null;
  error: PostgrestQueryError | null;
  /** HTTP status on the PostgREST response, when the client includes it. */
  status?: number;
};

export type SleepFn = (ms: number) => Promise<void>;

export const sleep: SleepFn = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type WithRetryOptions = {
  attempts: number;
  baseDelayMs: number;
  promoteResponseStatus: boolean;
  /** Test seam. Production presets omit this and use `sleep`. */
  sleep?: SleepFn;
};

/** `dispatch-user-reminders` admin_settings bootstrap. */
export const DISPATCH_BOOTSTRAP_RETRY: WithRetryOptions = {
  attempts: 5,
  baseDelayMs: 500,
  promoteResponseStatus: false,
};

/** Hourly prayer, hourly memorization, and per-item reminder queries. */
export const REMINDER_QUERY_RETRY: WithRetryOptions = {
  attempts: 4,
  baseDelayMs: 400,
  promoteResponseStatus: true,
};

export function isTransientPostgrestError(
  err: { message?: string; code?: string; status?: number } | null,
): boolean {
  if (!err) return false;
  const msg = (err.message ?? '').toLowerCase();
  const code = String(err.code ?? '');
  const status = Number(err.status ?? 0);
  return (
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    code === '500' ||
    code === '502' ||
    code === '503' ||
    code === '504' ||
    msg.includes('504') ||
    msg.includes('502') ||
    msg.includes('503') ||
    msg.includes('500') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('fetch failed') ||
    msg.includes('network') ||
    msg.includes('connection') ||
    msg.includes('gateway') ||
    msg.includes('failed to get project config') ||
    msg.includes('internal server error')
  );
}

export async function withRetry<T>(
  label: string,
  fn: () => PromiseLike<PostgrestQueryResult<T>>,
  opts: WithRetryOptions,
): Promise<PostgrestQueryResult<T>> {
  const attempts = opts.attempts;
  const baseDelayMs = opts.baseDelayMs;
  const wait = opts.sleep ?? sleep;
  let last: PostgrestQueryResult<T> = { data: null, error: { message: 'no attempt' } };
  for (let i = 0; i < attempts; i++) {
    last = await fn();
    if (opts.promoteResponseStatus) {
      const responseStatus = Number(last.status ?? 0);
      if (last.error && last.error.status == null && responseStatus) {
        last = {
          data: last.data,
          error: { ...last.error, status: responseStatus },
        };
      }
    }
    if (!last.error) return last;
    if (!isTransientPostgrestError(last.error) || i === attempts - 1) {
      console.error(`${label} failed (attempt ${i + 1}/${attempts}):`, last.error);
      return last;
    }
    const delay = baseDelayMs * Math.pow(2, i);
    console.warn(`${label} transient error; retrying in ${delay}ms:`, last.error);
    await wait(delay);
  }
  return last;
}
