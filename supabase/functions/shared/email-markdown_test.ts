/**
 * Byte-identical HTML and plain text for the three former inline email renderers.
 *
 * email-markdown-golden.json was produced by executing each function's inlined
 * copy (marked@15.0.12) before those copies were replaced by email-markdown.ts.
 * The capture asserted the three copies agreed on every fixture. This test
 * reruns the shared module, including each call site's wrapper, against those bytes.
 */
import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { stripMarkdownSyntaxToPlainText } from '../../../src/lib/markdown-core.ts';
import {
  buildSpotlightEmailTemplateVars,
  escapeHtml,
  markdownToPlainText,
  markdownToSafeHtml,
  renderNotifyGroupActivityPrayerMarkdown,
  renderNotifyGroupActivityUpdateMarkdown,
  renderPrayerItemReminderEmailParts,
  type SpotlightEmailCandidate,
  truncateText,
} from './email-markdown.ts';
import golden from './email-markdown-golden.json' with { type: 'json' };

const CALL_SITES = [
  'send-user-hourly-prayer-reminders',
  'send-user-prayer-item-reminders',
  'notify-group-activity',
] as const;

function decodeMarkdownInput(input: { kind: string; value?: string }): string | null | undefined {
  if (input.kind === 'string') return input.value ?? '';
  if (input.kind === 'null') return null;
  if (input.kind === 'undefined') return undefined;
  throw new Error(`Unknown markdown fixture kind: ${input.kind}`);
}

Deno.test('shared email markdown matches each former inline call site', () => {
  assertEquals(golden.capturedFrom, [...CALL_SITES]);
  assertEquals(golden.inlineCopiesMatched, true);
  assertEquals(golden.marked, 'https://esm.sh/marked@15.0.12');

  for (const row of golden.markdown) {
    const input = decodeMarkdownInput(row.input);
    assertEquals(markdownToSafeHtml(input), row.html, `${row.label} html`);
    assertEquals(markdownToPlainText(input), row.text, `${row.label} text`);
    const fromCore = input ? stripMarkdownSyntaxToPlainText(String(input)) : '';
    assertEquals(markdownToPlainText(input), fromCore, `${row.label} plain text vs markdown-core`);
  }

  for (const row of golden.itemReminders) {
    assertEquals(
      renderPrayerItemReminderEmailParts(row.descriptionRaw, row.prayerTitle, row.updateRaw),
      {
        prayerDescriptionText: row.prayerDescriptionText,
        prayerDescriptionHtml: row.prayerDescriptionHtml,
        updateContentText: row.updateContentText,
        updateContentHtml: row.updateContentHtml,
        updateBlockHtml: row.updateBlockHtml,
      },
      `send-user-prayer-item-reminders ${row.label}`,
    );
  }

  for (const row of golden.notifyDescriptions) {
    assertEquals(
      renderNotifyGroupActivityPrayerMarkdown(row.descriptionRaw),
      {
        prayerDescriptionText: row.prayerDescriptionText,
        prayerDescriptionHtml: row.prayerDescriptionHtml,
      },
      `notify-group-activity description ${row.label}`,
    );
  }

  for (const row of golden.notifyUpdates) {
    assertEquals(
      renderNotifyGroupActivityUpdateMarkdown(row.content),
      {
        updateContentText: row.updateContentText,
        updateContentHtml: row.updateContentHtml,
      },
      `notify-group-activity update ${row.label}`,
    );
  }

  for (const row of golden.spotlight) {
    const vars = buildSpotlightEmailTemplateVars(
      row.appLink,
      row.spotlight as SpotlightEmailCandidate | null,
      row.updateMarkdown,
    );
    assertEquals(
      vars.variablesText,
      row.variablesText,
      `send-user-hourly-prayer-reminders ${row.label} text`,
    );
    assertEquals(
      vars.variablesHtml,
      row.variablesHtml,
      `send-user-hourly-prayer-reminders ${row.label} html`,
    );
  }

  assertEquals(escapeHtml(`a<b>&"'`), golden.helpers.escapeHtml);
  assertEquals(escapeHtml(''), golden.helpers.escapeHtmlEmpty);
  assertEquals(truncateText('abcdef', 6), golden.helpers.truncateExact);
  assertEquals(truncateText('abcdef', 5), golden.helpers.truncateOver);
  assertEquals(truncateText('', 10), golden.helpers.truncateEmpty);
  assertEquals(truncateText('w'.repeat(8001), 8000), golden.helpers.truncate8000);
});
