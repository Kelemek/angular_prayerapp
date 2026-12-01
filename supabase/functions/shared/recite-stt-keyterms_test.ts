import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import {
  appendReciteSttKeyterm,
  buildReciteSttKeyterms,
  keytermsForReciteRequest,
  RECITE_STT_CURATED_KEYTERMS,
  RECITE_STT_KEYTERM_MAX_CHARS,
  RECITE_STT_KEYTERM_MAX_COUNT,
  referenceForReciteSttKeyterms,
  referenceFromLegacyRecitePrompt,
} from './recite-stt-keyterms.ts';

const curatedLower = new Set(
  RECITE_STT_CURATED_KEYTERMS.map((term) => term.toLowerCase()),
);

Deno.test('keyterms stay within the xAI caps', () => {
  assertEquals(RECITE_STT_KEYTERM_MAX_COUNT, 100);
  assertEquals(RECITE_STT_KEYTERM_MAX_CHARS, 50);
  assert(RECITE_STT_CURATED_KEYTERMS.length <= 100);
  assert(RECITE_STT_CURATED_KEYTERMS.length > 0);
  const seen = new Set<string>();
  for (const term of RECITE_STT_CURATED_KEYTERMS) {
    assert(term.length > 0);
    assert(term.length <= RECITE_STT_KEYTERM_MAX_CHARS);
    assert(!seen.has(term.toLowerCase()));
    seen.add(term.toLowerCase());
  }

  for (
    const reference of [
      '',
      'Psalm 131:1',
      '1 Corinthians 13:4-7',
      'John 3:16',
      'Bible Books',
    ]
  ) {
    const terms = buildReciteSttKeyterms(reference);
    assert(terms.length <= RECITE_STT_KEYTERM_MAX_COUNT);
    for (const term of terms) {
      assert(term.length <= RECITE_STT_KEYTERM_MAX_CHARS);
    }
  }
});

Deno.test('appendReciteSttKeyterm drops over-long terms and stops at 100', () => {
  const out: string[] = [];
  const seen = new Set<string>();
  appendReciteSttKeyterm(out, seen, 'x'.repeat(51));
  assertEquals(out, []);
  appendReciteSttKeyterm(out, seen, 'x'.repeat(50));
  appendReciteSttKeyterm(out, seen, 'X'.repeat(50));
  assertEquals(out, ['x'.repeat(50)]);

  const many: string[] = [];
  const seenMany = new Set<string>();
  for (let i = 0; i < 120; i++) {
    appendReciteSttKeyterm(many, seenMany, `term-${i}`);
  }
  assertEquals(many.length, 100);
});

Deno.test('John 3:16 uses the canon name and spoken reference', () => {
  const john = buildReciteSttKeyterms('John 3:16');
  assertEquals(john.slice(0, 2), ['John', 'John 3 16']);
  assert(!john.includes('loved'));
  assert(!john.includes('world'));
  assert(!john.join(' ').includes('For God so loved the world'));
  const hints = john.filter((term) => !curatedLower.has(term.toLowerCase()));
  assertEquals(hints, ['John', 'John 3 16']);
});

Deno.test('1 Corinthians 13:4-7 adds the spoken ordinal', () => {
  const corinthians = buildReciteSttKeyterms('1 Corinthians 13:4-7');
  assertEquals(corinthians.slice(0, 3), [
    '1 Corinthians',
    'First Corinthians',
    '1 Corinthians 13 4 7',
  ]);
});

Deno.test('Psalm 131:1 adds the singular spoken book name', () => {
  const psalm = buildReciteSttKeyterms('Psalm 131:1');
  assertEquals(psalm.slice(0, 3), ['Psalms', 'Psalm', 'Psalms 131 1']);
  assert(!psalm.includes('lifted'));
  assert(!psalm.join(' ').includes('my heart is not lifted up'));
});

Deno.test('empty and Bible Books references return only the curated list', () => {
  assertEquals(buildReciteSttKeyterms(''), [...RECITE_STT_CURATED_KEYTERMS]);
  assertEquals(buildReciteSttKeyterms('Bible Books'), [
    ...RECITE_STT_CURATED_KEYTERMS,
  ]);
  assertEquals(buildReciteSttKeyterms('Bible Books (OT)'), [
    ...RECITE_STT_CURATED_KEYTERMS,
  ]);
});

Deno.test('verse-text-like input adds no terms', () => {
  const smuggled = buildReciteSttKeyterms('For God so loved the world 3:16');
  assertEquals(smuggled, [...RECITE_STT_CURATED_KEYTERMS]);
  assert(!/loved|world/i.test(smuggled.join(' ')));
});

Deno.test('a curated book name is not repeated', () => {
  const terms = buildReciteSttKeyterms('Habakkuk 3:2');
  assertEquals(
    terms.filter((term) => term.toLowerCase() === 'habakkuk').length,
    1,
  );
  assertEquals(terms[0], 'Habakkuk');
  assert(terms.includes('Habakkuk 3 2'));
});

Deno.test('legacy prompt yields a spoken reference and is ignored when reference is present', () => {
  assertEquals(
    referenceFromLegacyRecitePrompt(
      'Contemporary English Bible recitation. 2 Timothy 3 16',
    ),
    '2 Timothy 3:16',
  );
  assertEquals(
    referenceFromLegacyRecitePrompt('King James Bible recitation. Matthew 5 3'),
    'Matthew 5:3',
  );
  assertEquals(
    referenceFromLegacyRecitePrompt(
      'Contemporary English Bible recitation. 1 Corinthians 13 4 7',
    ),
    '1 Corinthians 13:4-7',
  );
  assertEquals(referenceFromLegacyRecitePrompt(''), '');
  assertEquals(
    referenceFromLegacyRecitePrompt('For God so loved the world'),
    '',
  );
  assertEquals(
    referenceFromLegacyRecitePrompt(
      'Contemporary English Bible recitation. not a citation',
    ),
    '',
  );

  const fromPrompt = keytermsForReciteRequest(
    '',
    'Contemporary English Bible recitation. 2 Timothy 3 16',
  );
  assert(fromPrompt.includes('2 Timothy'));
  assert(fromPrompt.includes('Second Timothy'));
  assert(fromPrompt.includes('2 Timothy 3 16'));
  assert(!fromPrompt.some((term) => /recitation|contemporary/i.test(term)));

  const referenceWins = keytermsForReciteRequest(
    'John 3:16',
    'Contemporary English Bible recitation. 2 Timothy 3 16',
  );
  assertEquals(
    referenceForReciteSttKeyterms('John 3:16', 'ignored'),
    'John 3:16',
  );
  assert(referenceWins.includes('John'));
  assert(!referenceWins.includes('2 Timothy'));

  assertEquals(
    keytermsForReciteRequest('', 'For God so loved the world'),
    [...RECITE_STT_CURATED_KEYTERMS],
  );
});
