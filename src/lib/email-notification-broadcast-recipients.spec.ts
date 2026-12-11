import { describe, expect, it } from 'vitest';
import { manualBroadcastRecipientEmails } from './email-notification-broadcast-recipients';

describe('email-notification-broadcast-recipients', () => {
  it('returns no recipients for a missing or empty row list', () => {
    expect(manualBroadcastRecipientEmails(null, 'test@example.com')).toEqual([]);
    expect(manualBroadcastRecipientEmails(undefined, null)).toEqual([]);
    expect(manualBroadcastRecipientEmails([], null)).toEqual([]);
  });

  it('pins trimmed recipients and drops the configured test account', () => {
    expect(
      manualBroadcastRecipientEmails(
        [
          { email: '  App-Test@Example.COM ' },
          { email: ' real@church.org ' },
          { email: '   ' },
          { email: null as unknown as string },
        ],
        'app-test@example.com'
      )
    ).toEqual(['real@church.org']);
  });

  it('keeps every non-blank address when no test account is configured', () => {
    expect(
      manualBroadcastRecipientEmails(
        [{ email: 'A@x.com' }, { email: 'b@x.com' }],
        null
      )
    ).toEqual(['A@x.com', 'b@x.com']);
  });
});
