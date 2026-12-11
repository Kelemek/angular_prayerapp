import {
  htmlToPlainText,
  markdownToPlainText,
  markdownToSafeHtml,
  sanitizeEmailHtml,
} from '../utils/markdown';

export type ManualBroadcastVariables = {
  broadcastSubject: string;
  broadcastBodyHtml: string;
  broadcastBodyText: string;
};

export function prepareManualBroadcastVariables(options: {
  subject: string;
  bodyMarkdown?: string;
  bodyHtml?: string;
}): ManualBroadcastVariables {
  const broadcastSubject = options.subject.trim();
  const bodyMarkdown = options.bodyMarkdown?.trim() ?? '';
  const bodyHtmlRaw = options.bodyHtml?.trim() ?? '';
  if (!broadcastSubject) {
    throw new Error('Subject is required');
  }
  if (!bodyMarkdown && !bodyHtmlRaw) {
    throw new Error('Message body is required');
  }
  if (bodyMarkdown && bodyHtmlRaw) {
    throw new Error('Provide either Markdown or HTML body, not both');
  }

  const broadcastBodyHtml = bodyHtmlRaw
    ? sanitizeEmailHtml(bodyHtmlRaw)
    : markdownToSafeHtml(bodyMarkdown);
  const broadcastBodyText = bodyHtmlRaw
    ? htmlToPlainText(bodyHtmlRaw)
    : markdownToPlainText(bodyMarkdown);
  if (!broadcastBodyHtml.trim()) {
    throw new Error('Message body is empty after sanitization');
  }

  return {
    broadcastSubject,
    broadcastBodyHtml,
    broadcastBodyText,
  };
}
