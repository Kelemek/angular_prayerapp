import {
  generateDeniedPrayerHTML,
  generateDeniedUpdateHTML,
  generateRequesterApprovalHTML,
  generateUpdateAuthorApprovalHTML,
} from '../app/lib/email-notification-html';
import { buildAppHomeLink } from '../app/lib/email-notification-links';
import type {
  DeniedPrayerPayload,
  DeniedUpdatePayload,
  RequesterApprovalPayload,
  UpdateAuthorApprovalPayload,
} from '../app/lib/email-notification-types';
import { markdownToPlainText, markdownToSafeHtml } from '../utils/markdown';

export type TemplateVariablePair = {
  textVariables: Record<string, string>;
  htmlVariables: Record<string, string>;
};

export type FallbackMail = {
  to: string[];
  subject: string;
  textBody: string;
  htmlBody: string;
};

export function directRecipientList(email: string): string[] {
  return [email];
}

function pairWithHtmlOverride(
  textVariables: Record<string, string>,
  key: string,
  htmlValue: string
): TemplateVariablePair {
  return {
    textVariables,
    htmlVariables: {
      ...textVariables,
      [key]: htmlValue,
    },
  };
}

export function requesterApprovalTemplateVariables(
  payload: RequesterApprovalPayload,
  baseUrl: string
): TemplateVariablePair {
  return pairWithHtmlOverride(
    {
      prayerTitle: payload.title,
      prayerFor: payload.prayerFor,
      prayerDescription: markdownToPlainText(payload.description),
      appLink: buildAppHomeLink(baseUrl),
    },
    'prayerDescription',
    markdownToSafeHtml(payload.description)
  );
}

export function requesterApprovalFallbackMail(
  payload: RequesterApprovalPayload,
  baseUrl: string
): FallbackMail {
  return {
    to: directRecipientList(payload.requesterEmail),
    subject: `Your Prayer Request Has Been Approved: ${payload.title}`,
    textBody: `Great news! Your prayer request has been approved and is now live on the prayer app.\n\nTitle: ${payload.title}\nFor: ${payload.prayerFor}\n\nYour prayer is now being lifted up by our community. You will receive updates via email when the prayer status changes or when updates are posted.`,
    htmlBody: generateRequesterApprovalHTML(payload, baseUrl),
  };
}

export function deniedPrayerTemplateVariables(
  payload: DeniedPrayerPayload,
  baseUrl: string
): TemplateVariablePair {
  return pairWithHtmlOverride(
    {
      prayerTitle: payload.title,
      prayerDescription: markdownToPlainText(payload.description),
      denialReason: payload.denialReason,
      appLink: buildAppHomeLink(baseUrl),
    },
    'prayerDescription',
    markdownToSafeHtml(payload.description)
  );
}

export function deniedPrayerFallbackMail(
  payload: DeniedPrayerPayload,
  baseUrl: string
): FallbackMail {
  return {
    to: directRecipientList(payload.requesterEmail),
    subject: `Prayer Request Not Approved: ${payload.title}`,
    textBody: `Unfortunately, your prayer request could not be approved at this time.\n\nTitle: ${payload.title}\nRequested by: ${payload.requester}\n\nReason: ${payload.denialReason}\n\nIf you have questions, please contact the administrator.`,
    htmlBody: generateDeniedPrayerHTML(payload, baseUrl),
  };
}

export function deniedUpdateTemplateVariables(
  payload: DeniedUpdatePayload,
  baseUrl: string
): TemplateVariablePair {
  return pairWithHtmlOverride(
    {
      prayerTitle: payload.prayerTitle,
      updateContent: markdownToPlainText(payload.content),
      denialReason: payload.denialReason,
      appLink: buildAppHomeLink(baseUrl),
    },
    'updateContent',
    markdownToSafeHtml(payload.content)
  );
}

export function deniedUpdateFallbackMail(
  payload: DeniedUpdatePayload,
  baseUrl: string
): FallbackMail {
  return {
    to: directRecipientList(payload.authorEmail),
    subject: `Prayer Update Not Approved: ${payload.prayerTitle}`,
    textBody: `Unfortunately, your update for "${payload.prayerTitle}" could not be approved at this time.\n\nUpdate by: ${payload.author}\n\nReason: ${payload.denialReason}\n\nIf you have questions, please contact the administrator.`,
    htmlBody: generateDeniedUpdateHTML(payload, baseUrl),
  };
}

export function updateAuthorApprovalTemplateVariables(
  payload: UpdateAuthorApprovalPayload,
  baseUrl: string
): TemplateVariablePair {
  return pairWithHtmlOverride(
    {
      prayerTitle: payload.prayerTitle,
      updateContent: markdownToPlainText(payload.content),
      author: payload.author,
      appLink: buildAppHomeLink(baseUrl),
    },
    'updateContent',
    markdownToSafeHtml(payload.content)
  );
}

export function updateAuthorApprovalFallbackMail(
  payload: UpdateAuthorApprovalPayload,
  baseUrl: string
): FallbackMail {
  return {
    to: directRecipientList(payload.authorEmail),
    subject: `Your Update Has Been Approved: ${payload.prayerTitle}`,
    textBody: `Great news! Your update for "${payload.prayerTitle}" has been approved and is now live on the prayer app.\n\nUpdate: ${markdownToPlainText(payload.content)}\n\nThank you for keeping our community updated!`,
    htmlBody: generateUpdateAuthorApprovalHTML(payload, baseUrl),
  };
}
