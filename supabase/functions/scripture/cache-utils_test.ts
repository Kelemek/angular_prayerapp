import { assertEquals } from 'https://deno.land/std@0.224.0/assert/assert_equals.ts';
import {
  cacheVerseCount,
  verseCountFromReference,
  verseCountInEsvText,
} from './cache-utils.ts';

Deno.test('verseCountFromReference counts single verses', () => {
  assertEquals(verseCountFromReference('John 3:16'), 1);
});

Deno.test('verseCountFromReference counts verse ranges', () => {
  assertEquals(verseCountFromReference('Romans 8:28-30'), 3);
});

Deno.test('verseCountFromReference counts single-chapter books expanded to full chapter', () => {
  assertEquals(verseCountFromReference('Jude 1:1-25'), 25);
});

Deno.test('verseCountInEsvText counts numbered verse markers', () => {
  assertEquals(
    verseCountInEsvText('[1] In the beginning [2] And the earth was without form'),
    2,
  );
});

Deno.test('cacheVerseCount uses the larger of reference and text estimates', () => {
  assertEquals(
    cacheVerseCount('John 3:16', '[16] For God so loved the world'),
    1,
  );
  assertEquals(
    cacheVerseCount('Romans 8:28-30', '[28] And we know [29] For those whom [30] And those whom'),
    3,
  );
});

/**
 * Counts taken from the inlined helpers in scripture/index.ts before that
 * function imported this module. USFM strings are the cache keys the handler
 * passes (canonicalScriptureCacheReference), not the user's typed reference.
 */
Deno.test('verseCountFromReference matches the live scripture function', () => {
  const cases: Array<[string, number]> = [
    ['John 3:16', 1],
    ['  John 3:16  ', 1],
    ['Romans 8:28-30', 3],
    ['Romans 8:28–30', 3],
    ['John 3:16 - 18', 3],
    ['John 3:16a', 1],
    ['John 3:16a-18b', 3],
    ['John 3:16-16', 1],
    ['Romans 8:30-28', 1],
    ['Psalm 119:1-176', 176],
    ['Song of Solomon 2:1-4', 4],
    ['Matt. 5:3-5', 3],
    ['1 Corinthians 13:4-7', 4],
    ['1 John 3:1-2', 2],
    ['1 Samuel 1:1-3', 3],
    ['Jude 1', 25],
    ['Obadiah 1', 21],
    ['Philemon 1', 25],
    ['2 John 1', 13],
    ['3 John 1', 15],
    ['Obadiah 1:1-21', 21],
    ['2 John 1:1-13', 13],
    ['Jude 1:5', 1],
    ['Philemon 1:1', 1],
    ['1 John 1', 1],
    ['Psalm 23', 1],
    ['John 3', 1],
    ['2 John 13', 1],
    ['III John 1', 1],
    ['Genesis 1:1-2:3', 1],
    ['Psalm 23-24', 1],
    ['John 3:16-4:6', 1],
    ['2 John', 1],
    ['John3:16', 1],
    ['', 1],
    ['   ', 1],
    ['not a reference', 1],
    ['JHN.3.16', 1],
    ['JHN.3.16-JHN.3.18', 1],
    ['ROM.8.28-ROM.8.30', 1],
    ['PSA.23', 1],
    ['1CO.13.4-1CO.13.7', 1],
    ['OBA.1.1-OBA.1.21', 1],
    ['2JN.1', 1],
    ['JUD.1.1-JUD.1.25', 1],
  ];

  for (const [reference, expected] of cases) {
    assertEquals(verseCountFromReference(reference), expected, reference);
  }
});

Deno.test('verseCountInEsvText matches the live bracket counter', () => {
  const cases: Array<[string, number]> = [
    ['', 1],
    ['For God so loved', 1],
    ['verse 16 without brackets', 1],
    ['[16] For God so loved the world', 1],
    ['[16] text [16a] no', 1],
    ['[1] a [1] b', 1],
    ['[10] [10] [11]', 2],
    ['[3] c [1] d [2] e', 3],
    ['[28] And we know [29] For those [30] And those', 3],
  ];

  for (const [text, expected] of cases) {
    assertEquals(verseCountInEsvText(text), expected, text);
  }
});

Deno.test('cacheVerseCount matches the live scripture cache row count', () => {
  const obadiahMarkers = Array.from({ length: 21 }, (_, index) => `[${index + 1}] v`).join(' ');
  const cases: Array<[string, string, number]> = [
    ['JHN.3.16', '[16] For God so loved the world', 1],
    ['ROM.8.28-ROM.8.30', '[28] a [29] b [30] c', 3],
    ['PSA.23', '[1] a [2] b [3] c [4] d [5] e [6] f', 6],
    ['1CO.13.4-1CO.13.7', '[4] a [5] b [6] c [7] d', 4],
    ['OBA.1.1-OBA.1.21', obadiahMarkers, 21],
    ['OBA.1.1-OBA.1.21', 'no markers', 1],
    ['JUD.1', '[1] a [2] b', 2],
    ['Jude 1', 'no markers', 25],
    ['Romans 8:28-30', '[28] only', 3],
    ['John 3:16', '[16] a [17] b', 2],
    ['Genesis 1:1-2:3', '[1] a [2] b [3] c', 3],
    ['1 Enoch 1:1-5', '[1] a', 5],
    ['not a reference', 'plain', 1],
  ];

  for (const [reference, text, expected] of cases) {
    assertEquals(cacheVerseCount(reference, text), expected, reference);
  }
});
