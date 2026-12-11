/**
 * Angular plain text uses markdown-core. Edge emails duplicate those transforms in
 * supabase/functions/shared/email-markdown.ts. email-markdown_test.ts checks that copy
 * against this module, including the fixtures below.
 */
import { describe, expect, it } from 'vitest';
import { markdownToPlainText as angularPlainText } from '../utils/markdown';
import { stripMarkdownSyntaxToPlainText } from './markdown-core';

const FIXTURES = [
  '',
  'plain',
  '**bold** *italic* ~~strike~~ ++under++',
  '***bold italic***',
  'Please pray.\\\n\nAccident today.',
  'Line one  \nLine two',
  '```\n++literal++\n```',
  '# Heading\n\n- one\n- two\n\n> quote',
];

describe('markdown-core parity (Angular plain text)', () => {
  it('markdownToPlainText matches stripMarkdownSyntaxToPlainText', () => {
    for (const input of FIXTURES) {
      expect(angularPlainText(input)).toBe(stripMarkdownSyntaxToPlainText(input));
    }
  });

  it('empty markdown is an empty string', () => {
    expect(angularPlainText(null)).toBe('');
    expect(angularPlainText(undefined)).toBe('');
  });
});
