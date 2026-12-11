import { describe, expect, it } from 'vitest';
import type { AdminNotificationPayload } from '../app/lib/email-notification-types';
import {
  accountApprovalInvokeBody,
  accountApprovalQueuedCount,
  formatAccountApprovalRequestedDate,
  notifyAdminsInvokeBody,
  subscriberWelcomeInvokeBody,
} from './email-notification-edge-payload';

describe('email-notification-edge-payload', () => {
  it('pins the admin notify body and leaves requestId off the email notice', () => {
    const payload: AdminNotificationPayload = {
      type: 'deletion',
      title: 'Remove this',
      description: 'desc',
      requester: 'Ada',
      author: 'Ben',
      content: 'body',
      reason: 'duplicate',
      requestId: 'req-1',
    };
    const body = notifyAdminsInvokeBody(payload, 'https://prayer.example.com/admin');
    expect(body).toEqual({
      action: 'notify_admins',
      notice: {
        type: 'deletion',
        title: 'Remove this',
        description: 'desc',
        requester: 'Ada',
        author: 'Ben',
        content: 'body',
        reason: 'duplicate',
      },
      adminLink: 'https://prayer.example.com/admin',
    });
    expect(JSON.stringify(body)).not.toContain('req-1');
    expect(JSON.stringify(body)).not.toContain('requestId');
  });

  it('keeps missing notice fields present and undefined', () => {
    const body = notifyAdminsInvokeBody(
      { type: 'prayer', title: 't' },
      'https://prayer.example.com/admin'
    );
    expect(body.notice).toEqual({
      type: 'prayer',
      title: 't',
      description: undefined,
      requester: undefined,
      author: undefined,
      content: undefined,
      reason: undefined,
    });
    expect(Object.keys(body.notice)).toEqual([
      'type',
      'title',
      'description',
      'requester',
      'author',
      'content',
      'reason',
    ]);
  });

  it('pins the account-approval date and invoke body', () => {
    expect(formatAccountApprovalRequestedDate(new Date(2026, 11, 11, 15, 30))).toBe(
      'Friday, December 11, 2026'
    );
    expect(
      accountApprovalInvokeBody({
        email: 'ada@example.com',
        firstName: 'Ada',
        lastName: 'Lovelace',
        affiliationReason: undefined,
        adminLink: 'https://prayer.example.com/admin',
        requestedDate: 'Friday, December 11, 2026',
      })
    ).toEqual({
      email: 'ada@example.com',
      firstName: 'Ada',
      lastName: 'Lovelace',
      affiliationReason: '',
      adminLink: 'https://prayer.example.com/admin',
      requestedDate: 'Friday, December 11, 2026',
    });
  });

  it('pins queued counts, including values that do not trigger the processor', () => {
    expect(accountApprovalQueuedCount(null)).toBe(0);
    expect(accountApprovalQueuedCount({})).toBe(0);
    expect(accountApprovalQueuedCount({ queued: undefined })).toBeNaN();
    expect(accountApprovalQueuedCount({ queued: 0 })).toBe(0);
    expect(accountApprovalQueuedCount({ queued: 2 })).toBe(2);
    expect(accountApprovalQueuedCount({ queued: '3' })).toBe(3);
    expect(accountApprovalQueuedCount('nope')).toBe(0);
  });

  it('pins the subscriber welcome recipient on the to field', () => {
    expect(subscriberWelcomeInvokeBody('  ada@example.com ', 'https://prayer.example.com')).toEqual(
      {
        action: 'subscriber_welcome',
        to: '  ada@example.com ',
        appUrl: 'https://prayer.example.com',
      }
    );
  });
});
