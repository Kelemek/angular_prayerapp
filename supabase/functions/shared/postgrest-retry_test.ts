import { assertEquals, assertRejects } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import {
  DISPATCH_BOOTSTRAP_RETRY,
  isTransientPostgrestError,
  type PostgrestQueryResult,
  REMINDER_QUERY_RETRY,
  withRetry,
  type WithRetryOptions,
} from './postgrest-retry.ts';

type Row = { id: number };

function ok(data: Row): PostgrestQueryResult<Row> {
  return { data, error: null };
}

function fail(
  error: { message: string; code?: string; status?: number },
  status?: number,
): PostgrestQueryResult<Row> {
  return { data: null, error, ...(status !== undefined ? { status } : {}) };
}

function recordingSleep(): { delays: number[]; sleep: (ms: number) => Promise<void> } {
  const delays: number[] = [];
  return {
    delays,
    sleep: (ms: number) => {
      delays.push(ms);
      return Promise.resolve();
    },
  };
}

function captureConsole(): {
  warnings: unknown[][];
  errors: unknown[][];
  restore: () => void;
} {
  const warnings: unknown[][] = [];
  const errors: unknown[][] = [];
  const warn = console.warn;
  const error = console.error;
  console.warn = (...args: unknown[]) => {
    warnings.push(args);
  };
  console.error = (...args: unknown[]) => {
    errors.push(args);
  };
  return {
    warnings,
    errors,
    restore: () => {
      console.warn = warn;
      console.error = error;
    },
  };
}

function opts(
  preset: WithRetryOptions,
  sleep: (ms: number) => Promise<void>,
): WithRetryOptions {
  return { ...preset, sleep };
}

Deno.test('presets keep the historical attempt counts, delays, and status promotion', () => {
  assertEquals(DISPATCH_BOOTSTRAP_RETRY, {
    attempts: 5,
    baseDelayMs: 500,
    promoteResponseStatus: false,
  });
  assertEquals(REMINDER_QUERY_RETRY, {
    attempts: 4,
    baseDelayMs: 400,
    promoteResponseStatus: true,
  });
});

Deno.test('isTransientPostgrestError matches the inlined reminder predicate', () => {
  assertEquals(isTransientPostgrestError(null), false);
  assertEquals(isTransientPostgrestError({ message: '' }), false);
  assertEquals(isTransientPostgrestError({ message: 'permission denied' }), false);
  assertEquals(isTransientPostgrestError({ message: 'JWT expired', code: 'PGRST301' }), false);
  assertEquals(
    isTransientPostgrestError({ message: 'row missing', code: 'PGRST116', status: 406 }),
    false,
  );

  for (const status of [500, 502, 503, 504]) {
    assertEquals(
      isTransientPostgrestError({ message: 'nope', status }),
      true,
      `status ${status}`,
    );
    assertEquals(
      isTransientPostgrestError({ message: 'nope', code: String(status) }),
      true,
      `code ${status}`,
    );
  }

  assertEquals(isTransientPostgrestError({ message: 'nope', status: Number('503') }), true);
  assertEquals(isTransientPostgrestError({ message: 'nope', code: String(502) }), true);
  assertEquals(isTransientPostgrestError({ message: 'nope', status: 401 }), false);
  assertEquals(isTransientPostgrestError({ message: 'nope', status: 404 }), false);
  assertEquals(isTransientPostgrestError({ message: 'nope', code: '42501', status: 401 }), false);

  for (
    const message of [
      'upstream 504',
      'bad gateway 502',
      '503 from postgrest',
      'error 500',
      'statement timeout',
      'query TIMED OUT',
      'TypeError: fetch failed',
      'network error',
      'Connection reset',
      'bad GATEWAY',
      'Failed to get project config',
      'Internal Server Error',
      'code 15000',
    ]
  ) {
    assertEquals(isTransientPostgrestError({ message }), true, message);
  }
});

Deno.test('success on the first attempt does not sleep or log', async () => {
  const recorded = recordingSleep();
  const logs = captureConsole();
  let calls = 0;
  try {
    const result = await withRetry(
      'admin_settings',
      () => {
        calls += 1;
        return Promise.resolve(ok({ id: 1 }));
      },
      opts(REMINDER_QUERY_RETRY, recorded.sleep),
    );
    assertEquals(result, ok({ id: 1 }));
    assertEquals(calls, 1);
    assertEquals(recorded.delays, []);
    assertEquals(logs.warnings, []);
    assertEquals(logs.errors, []);
  } finally {
    logs.restore();
  }
});

Deno.test('reminder preset retries transient errors with 400ms exponential delays', async () => {
  const recorded = recordingSleep();
  const logs = captureConsole();
  const seen: string[] = [];
  try {
    const result = await withRetry(
      'email_templates',
      () => {
        seen.push('call');
        if (seen.length < 3) {
          return Promise.resolve(fail({ message: 'upstream 502' }));
        }
        return Promise.resolve(ok({ id: 7 }));
      },
      opts(REMINDER_QUERY_RETRY, recorded.sleep),
    );
    assertEquals(result, ok({ id: 7 }));
    assertEquals(seen.length, 3);
    assertEquals(recorded.delays, [400, 800]);
    assertEquals(logs.errors, []);
    assertEquals(logs.warnings.length, 2);
    assertEquals(
      logs.warnings[0][0],
      'email_templates transient error; retrying in 400ms:',
    );
    assertEquals(logs.warnings[0][1], { message: 'upstream 502' });
    assertEquals(
      logs.warnings[1][0],
      'email_templates transient error; retrying in 800ms:',
    );
  } finally {
    logs.restore();
  }
});

Deno.test('reminder preset stops after 4 attempts and returns the last transient error', async () => {
  const recorded = recordingSleep();
  const logs = captureConsole();
  let calls = 0;
  try {
    const result = await withRetry(
      'device_tokens',
      () => {
        calls += 1;
        return Promise.resolve(fail({ message: 'timeout' }));
      },
      opts(REMINDER_QUERY_RETRY, recorded.sleep),
    );
    assertEquals(calls, 4);
    assertEquals(recorded.delays, [400, 800, 1600]);
    assertEquals(result, fail({ message: 'timeout' }));
    assertEquals(logs.warnings.length, 3);
    assertEquals(logs.errors.length, 1);
    assertEquals(logs.errors[0][0], 'device_tokens failed (attempt 4/4):');
    assertEquals(logs.errors[0][1], { message: 'timeout' });
  } finally {
    logs.restore();
  }
});

Deno.test('dispatch bootstrap preset uses 5 attempts and a 500ms base', async () => {
  const recorded = recordingSleep();
  const logs = captureConsole();
  let calls = 0;
  try {
    const result = await withRetry(
      'admin_settings_bootstrap',
      () => {
        calls += 1;
        return Promise.resolve(fail({ message: 'Failed to get project config' }));
      },
      opts(DISPATCH_BOOTSTRAP_RETRY, recorded.sleep),
    );
    assertEquals(calls, 5);
    assertEquals(recorded.delays, [500, 1000, 2000, 4000]);
    assertEquals(result.error?.message, 'Failed to get project config');
    assertEquals(logs.warnings.length, 4);
    assertEquals(logs.errors.length, 1);
    assertEquals(
      logs.errors[0][0],
      'admin_settings_bootstrap failed (attempt 5/5):',
    );
  } finally {
    logs.restore();
  }
});

Deno.test('a non-transient error returns immediately for both presets', async () => {
  for (const preset of [REMINDER_QUERY_RETRY, DISPATCH_BOOTSTRAP_RETRY]) {
    const recorded = recordingSleep();
    const logs = captureConsole();
    let calls = 0;
    try {
      const error = { message: 'permission denied', code: '42501', status: 401 };
      const result = await withRetry(
        'email_subscribers',
        () => {
          calls += 1;
          return Promise.resolve(fail(error));
        },
        opts(preset, recorded.sleep),
      );
      assertEquals(calls, 1);
      assertEquals(recorded.delays, []);
      assertEquals(result.error, error);
      assertEquals(logs.warnings, []);
      assertEquals(logs.errors.length, 1);
      assertEquals(
        logs.errors[0][0],
        `email_subscribers failed (attempt 1/${preset.attempts}):`,
      );
    } finally {
      logs.restore();
    }
  }
});

Deno.test('one attempt does not sleep even when the error is transient', async () => {
  const recorded = recordingSleep();
  const logs = captureConsole();
  let calls = 0;
  try {
    const result = await withRetry(
      'once',
      () => {
        calls += 1;
        return Promise.resolve(fail({ message: '502' }));
      },
      { attempts: 1, baseDelayMs: 400, promoteResponseStatus: true, sleep: recorded.sleep },
    );
    assertEquals(calls, 1);
    assertEquals(recorded.delays, []);
    assertEquals(result.error, { message: '502' });
    assertEquals(logs.warnings, []);
    assertEquals(logs.errors.length, 1);
    assertEquals(logs.errors[0][0], 'once failed (attempt 1/1):');
  } finally {
    logs.restore();
  }
});

Deno.test('zero attempts returns the original no-attempt result without calling fn', async () => {
  const logs = captureConsole();
  let calls = 0;
  try {
    const result = await withRetry(
      'none',
      () => {
        calls += 1;
        return Promise.resolve(ok({ id: 1 }));
      },
      {
        attempts: 0,
        baseDelayMs: 400,
        promoteResponseStatus: true,
        sleep: () => Promise.resolve(),
      },
    );
    assertEquals(calls, 0);
    assertEquals(result, { data: null, error: { message: 'no attempt' } });
    assertEquals(logs.warnings, []);
    assertEquals(logs.errors, []);
  } finally {
    logs.restore();
  }
});

Deno.test('reminder preset copies a response status onto an error that lacks one', async () => {
  const recorded = recordingSleep();
  const logs = captureConsole();
  let calls = 0;
  try {
    const result = await withRetry(
      'prayers_status',
      () => {
        calls += 1;
        if (calls === 1) {
          return Promise.resolve(fail({ message: 'unavailable' }, 502));
        }
        return Promise.resolve(ok({ id: 3 }));
      },
      opts(REMINDER_QUERY_RETRY, recorded.sleep),
    );
    assertEquals(calls, 2);
    assertEquals(recorded.delays, [400]);
    assertEquals(result, ok({ id: 3 }));
    assertEquals(logs.warnings.length, 1);
    assertEquals(logs.warnings[0][1], { message: 'unavailable', status: 502 });
    assertEquals(logs.errors, []);
  } finally {
    logs.restore();
  }
});

Deno.test('dispatch preset does not copy response status, so a bare 502 does not retry', async () => {
  const recorded = recordingSleep();
  const logs = captureConsole();
  let calls = 0;
  try {
    const result = await withRetry(
      'admin_settings_bootstrap',
      () => {
        calls += 1;
        return Promise.resolve(fail({ message: 'unavailable' }, 502));
      },
      opts(DISPATCH_BOOTSTRAP_RETRY, recorded.sleep),
    );
    assertEquals(calls, 1);
    assertEquals(recorded.delays, []);
    assertEquals(result.error, { message: 'unavailable' });
    assertEquals(result.status, 502);
    assertEquals(logs.warnings, []);
    assertEquals(logs.errors.length, 1);
  } finally {
    logs.restore();
  }
});

Deno.test('status promotion does not overwrite an error status that is already set', async () => {
  const recorded = recordingSleep();
  const logs = captureConsole();
  let calls = 0;
  try {
    const result = await withRetry(
      'email_templates',
      () => {
        calls += 1;
        return Promise.resolve(fail({ message: 'nope', status: 400 }, 503));
      },
      opts(REMINDER_QUERY_RETRY, recorded.sleep),
    );
    assertEquals(calls, 1);
    assertEquals(recorded.delays, []);
    assertEquals(result.error, { message: 'nope', status: 400 });
    assertEquals(logs.warnings, []);
  } finally {
    logs.restore();
  }
});

Deno.test('a nullish error status is promoted when the response status is transient', async () => {
  const recorded = recordingSleep();
  const logs = captureConsole();
  let calls = 0;
  try {
    const result = await withRetry(
      'rpc',
      () => {
        calls += 1;
        return Promise.resolve({
          data: null,
          error: { message: 'nope', status: null },
          status: 504,
        });
      },
      opts(REMINDER_QUERY_RETRY, recorded.sleep),
    );
    assertEquals(calls, 4);
    assertEquals(recorded.delays, [400, 800, 1600]);
    assertEquals(result.error, { message: 'nope', status: 504 });
    assertEquals(logs.warnings.length, 3);
    assertEquals(logs.errors.length, 1);
  } finally {
    logs.restore();
  }
});

Deno.test('a non-transient response status is copied and then not retried', async () => {
  const recorded = recordingSleep();
  const logs = captureConsole();
  let calls = 0;
  try {
    const result = await withRetry(
      'email_templates',
      () => {
        calls += 1;
        return Promise.resolve(fail({ message: 'nope' }, 404));
      },
      opts(REMINDER_QUERY_RETRY, recorded.sleep),
    );
    assertEquals(calls, 1);
    assertEquals(result.error, { message: 'nope', status: 404 });
    assertEquals(recorded.delays, []);
    assertEquals(logs.warnings, []);
    assertEquals(logs.errors.length, 1);
    assertEquals(logs.errors[0][1], { message: 'nope', status: 404 });
  } finally {
    logs.restore();
  }
});

Deno.test('a falsy response status is not copied', async () => {
  const recorded = recordingSleep();
  const logs = captureConsole();
  try {
    const result = await withRetry(
      'email_templates',
      () => Promise.resolve(fail({ message: 'nope' }, 0)),
      opts(REMINDER_QUERY_RETRY, recorded.sleep),
    );
    assertEquals(result.error, { message: 'nope' });
    assertEquals(result.status, 0);
    assertEquals(recorded.delays, []);
    assertEquals(logs.warnings, []);
  } finally {
    logs.restore();
  }
});

Deno.test('thrown and rejected work is not retried', async () => {
  const recorded = recordingSleep();
  let thrownCalls = 0;
  await assertRejects(
    () =>
      withRetry(
        'boom',
        () => {
          thrownCalls += 1;
          throw new Error('boom');
        },
        opts(REMINDER_QUERY_RETRY, recorded.sleep),
      ),
    Error,
    'boom',
  );
  assertEquals(thrownCalls, 1);
  assertEquals(recorded.delays, []);

  let rejectedCalls = 0;
  await assertRejects(
    () =>
      withRetry(
        'rejected',
        () => {
          rejectedCalls += 1;
          return Promise.reject(new Error('rejected'));
        },
        opts(DISPATCH_BOOTSTRAP_RETRY, recorded.sleep),
      ),
    Error,
    'rejected',
  );
  assertEquals(rejectedCalls, 1);
});

Deno.test('omitted sleep uses setTimeout and still finishes every attempt', async () => {
  let calls = 0;
  const logs = captureConsole();
  try {
    const result = await withRetry(
      'real-sleep',
      () => {
        calls += 1;
        return Promise.resolve(fail({ message: '502' }));
      },
      { attempts: 3, baseDelayMs: 0, promoteResponseStatus: false },
    );
    assertEquals(calls, 3);
    assertEquals(result.error, { message: '502' });
    assertEquals(logs.warnings.length, 2);
    assertEquals(logs.warnings[0][0], 'real-sleep transient error; retrying in 0ms:');
    assertEquals(logs.errors.length, 1);
  } finally {
    logs.restore();
  }
});
