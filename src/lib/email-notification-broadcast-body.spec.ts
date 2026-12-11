import { describe, expect, it } from 'vitest';
import { prepareManualBroadcastVariables } from './email-notification-broadcast-body';

describe('email-notification-broadcast-body', () => {
  it('rejects a blank subject before it looks at the body', () => {
    expect(() =>
      prepareManualBroadcastVariables({ subject: '   ', bodyMarkdown: 'Hello' })
    ).toThrow('Subject is required');
    expect(() =>
      prepareManualBroadcastVariables({ subject: '', bodyMarkdown: '', bodyHtml: '' })
    ).toThrow('Subject is required');
  });

  it('rejects a missing body and a body that is both markdown and HTML', () => {
    expect(() => prepareManualBroadcastVariables({ subject: 'Hello' })).toThrow(
      'Message body is required'
    );
    expect(() =>
      prepareManualBroadcastVariables({ subject: 'Hello', bodyMarkdown: '  ', bodyHtml: '  ' })
    ).toThrow('Message body is required');
    expect(() =>
      prepareManualBroadcastVariables({
        subject: 'Hello',
        bodyMarkdown: 'a',
        bodyHtml: '<p>b</p>',
      })
    ).toThrow('Provide either Markdown or HTML body, not both');
  });

  it('pins markdown broadcast subject, HTML, and plain text', () => {
    const variables = prepareManualBroadcastVariables({
      subject: '  Subj  ',
      bodyMarkdown: 'Please **pray**',
    });
    expect(variables.broadcastSubject).toBe('Subj');
    expect(variables.broadcastBodyText).toBe('Please pray');
    expect(variables.broadcastBodyHtml).toMatchInlineSnapshot(`
      "<p>Please <strong>pray</strong></p>
      "
    `);
  });

  it('pins sanitized pasted HTML and plain text taken from the raw HTML', () => {
    const variables = prepareManualBroadcastVariables({
      subject: 'Promo',
      bodyHtml:
        '<p>Hi</p><script>alert(1)</script><img src="https://cpprayer.cp-church.org/marketing/memorize/01-find-memorize.png" alt="Memorize" />',
    });
    expect(variables.broadcastSubject).toBe('Promo');
    expect(variables.broadcastBodyHtml).not.toContain('<script');
    expect(variables.broadcastBodyHtml).toContain('01-find-memorize.png');
    expect(variables.broadcastBodyHtml).toMatchInlineSnapshot(`"<p>Hi</p><img src="https://cpprayer.cp-church.org/marketing/memorize/01-find-memorize.png" alt="Memorize" style="display:block;max-width:100%;height:auto;border:0;border-radius:8px;margin:12px 0">"`);
    expect(variables.broadcastBodyText).toMatchInlineSnapshot(`"Hi"`);
  });

  it('rejects HTML that sanitizes to nothing', () => {
    expect(() =>
      prepareManualBroadcastVariables({
        subject: 'Promo',
        bodyHtml: '<script>alert(1)</script>',
      })
    ).toThrow('Message body is empty after sanitization');
  });
});
