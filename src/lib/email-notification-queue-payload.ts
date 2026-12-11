import {
  buildMemorizeVerseAppLink,
  buildSubscriberAppLink,
  buildViewPrayerAppLink,
} from '../app/lib/email-notification-links';
import type {
  ApprovedPrayerPayload,
  ApprovedUpdatePayload,
  VerseMemorizationPrayerPayload,
} from '../app/lib/email-notification-types';
import { markdownToPlainText, markdownToSafeHtml } from '../utils/markdown';

export type SubscriberQueuePayload = {
  templateKey: string;
  variables: Record<string, string>;
};

export function approvedPrayerQueue(
  payload: ApprovedPrayerPayload,
  baseUrl: string
): SubscriberQueuePayload {
  const isAnswered = payload.status === 'answered';
  const templateKey = isAnswered ? 'prayer_answered' : 'approved_prayer';
  return {
    templateKey,
    variables: {
      prayerTitle: payload.title,
      prayerFor: payload.prayerFor,
      requesterName: payload.requester,
      prayerDescription: payload.description,
      prayerDescriptionText: markdownToPlainText(payload.description),
      prayerDescriptionHtml: markdownToSafeHtml(payload.description),
      status: payload.status,
      appLink: buildSubscriberAppLink(baseUrl, payload.status),
    },
  };
}

export function approvedUpdateQueue(
  payload: ApprovedUpdatePayload,
  baseUrl: string
): SubscriberQueuePayload {
  const isAnswered = payload.markedAsAnswered || false;
  const templateKey = isAnswered ? 'prayer_answered' : 'approved_update';
  return {
    templateKey,
    variables: {
      prayerTitle: payload.prayerTitle,
      prayerDescription: payload.prayerDescription,
      prayerDescriptionText: markdownToPlainText(payload.prayerDescription),
      prayerDescriptionHtml: markdownToSafeHtml(payload.prayerDescription),
      authorName: payload.author,
      updateContent: payload.content,
      updateContentText: markdownToPlainText(payload.content),
      updateContentHtml: markdownToSafeHtml(payload.content),
      prayerStatus: payload.prayerStatus ?? 'current',
      appLink: buildSubscriberAppLink(baseUrl, payload.prayerStatus),
    },
  };
}

export function verseMemorizationQueue(
  payload: VerseMemorizationPrayerPayload,
  baseUrl: string
): SubscriberQueuePayload {
  const adminMessageTrimmed = payload.adminMessage?.trim() ?? '';
  const adminMessageBlock = adminMessageTrimmed
    ? `<div style="background-color:#ffffff;padding:15px;border-radius:6px;border-left:4px solid #C9A961;margin-bottom:16px;">${markdownToSafeHtml(adminMessageTrimmed)}</div>`
    : '';

  return {
    templateKey: 'verse_memorization_prayer',
    variables: {
      verseReference: payload.verseReference,
      verseTextHtml: markdownToSafeHtml(payload.verseText),
      verseTextText: markdownToPlainText(payload.verseText),
      adminMessageBlock,
      memorizeAppLink: buildMemorizeVerseAppLink(
        baseUrl,
        payload.verseReference,
        payload.verseTranslation
      ),
      viewPrayerAppLink: buildViewPrayerAppLink(baseUrl, payload.prayerId),
    },
  };
}
