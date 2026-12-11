import type { AdminNotificationPayload } from '../app/lib/email-notification-types';

export type NotifyAdminsInvokeBody = {
  action: 'notify_admins';
  notice: {
    type: AdminNotificationPayload['type'];
    title: string;
    description: string | undefined;
    requester: string | undefined;
    author: string | undefined;
    content: string | undefined;
    reason: string | undefined;
  };
  adminLink: string;
};

export function notifyAdminsInvokeBody(
  payload: AdminNotificationPayload,
  adminLink: string
): NotifyAdminsInvokeBody {
  return {
    action: 'notify_admins',
    notice: {
      type: payload.type,
      title: payload.title,
      description: payload.description,
      requester: payload.requester,
      author: payload.author,
      content: payload.content,
      reason: payload.reason,
    },
    adminLink,
  };
}

export function formatAccountApprovalRequestedDate(date: Date): string {
  return date.toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

export type AccountApprovalInvokeBody = {
  email: string;
  firstName: string;
  lastName: string;
  affiliationReason: string;
  adminLink: string;
  requestedDate: string;
};

export function accountApprovalInvokeBody(input: {
  email: string;
  firstName: string;
  lastName: string;
  affiliationReason: string | undefined;
  adminLink: string;
  requestedDate: string;
}): AccountApprovalInvokeBody {
  return {
    email: input.email,
    firstName: input.firstName,
    lastName: input.lastName,
    affiliationReason: input.affiliationReason ?? '',
    adminLink: input.adminLink,
    requestedDate: input.requestedDate,
  };
}

export function accountApprovalQueuedCount(data: unknown): number {
  const queued =
    data && typeof data === 'object' && 'queued' in data
      ? Number((data as { queued?: unknown }).queued)
      : 0;
  return queued;
}

export type SubscriberWelcomeInvokeBody = {
  action: 'subscriber_welcome';
  to: string;
  appUrl: string;
};

export function subscriberWelcomeInvokeBody(
  email: string,
  appUrl: string
): SubscriberWelcomeInvokeBody {
  return {
    action: 'subscriber_welcome',
    to: email,
    appUrl,
  };
}
