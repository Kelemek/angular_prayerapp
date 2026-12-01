import { bookNameToUsfm, parseReference } from './scripture-book-usfm.ts';

/** xAI STT allows at most this many `keyterm` fields. */
export const RECITE_STT_KEYTERM_MAX_COUNT = 100;

/** xAI STT allows at most this many characters in one `keyterm`. */
export const RECITE_STT_KEYTERM_MAX_CHARS = 50;

const CANON_NAME_BY_USFM = new Map<string, string>([
  ['GEN', 'Genesis'],
  ['EXO', 'Exodus'],
  ['LEV', 'Leviticus'],
  ['NUM', 'Numbers'],
  ['DEU', 'Deuteronomy'],
  ['JOS', 'Joshua'],
  ['JDG', 'Judges'],
  ['RUT', 'Ruth'],
  ['1SA', '1 Samuel'],
  ['2SA', '2 Samuel'],
  ['1KI', '1 Kings'],
  ['2KI', '2 Kings'],
  ['1CH', '1 Chronicles'],
  ['2CH', '2 Chronicles'],
  ['EZR', 'Ezra'],
  ['NEH', 'Nehemiah'],
  ['EST', 'Esther'],
  ['JOB', 'Job'],
  ['PSA', 'Psalms'],
  ['PRO', 'Proverbs'],
  ['ECC', 'Ecclesiastes'],
  ['SNG', 'Song of Solomon'],
  ['ISA', 'Isaiah'],
  ['JER', 'Jeremiah'],
  ['LAM', 'Lamentations'],
  ['EZK', 'Ezekiel'],
  ['DAN', 'Daniel'],
  ['HOS', 'Hosea'],
  ['JOL', 'Joel'],
  ['AMO', 'Amos'],
  ['OBA', 'Obadiah'],
  ['JON', 'Jonah'],
  ['MIC', 'Micah'],
  ['NAM', 'Nahum'],
  ['HAB', 'Habakkuk'],
  ['ZEP', 'Zephaniah'],
  ['HAG', 'Haggai'],
  ['ZEC', 'Zechariah'],
  ['MAL', 'Malachi'],
  ['MAT', 'Matthew'],
  ['MRK', 'Mark'],
  ['LUK', 'Luke'],
  ['JHN', 'John'],
  ['ACT', 'Acts'],
  ['ROM', 'Romans'],
  ['1CO', '1 Corinthians'],
  ['2CO', '2 Corinthians'],
  ['GAL', 'Galatians'],
  ['EPH', 'Ephesians'],
  ['PHP', 'Philippians'],
  ['COL', 'Colossians'],
  ['1TH', '1 Thessalonians'],
  ['2TH', '2 Thessalonians'],
  ['1TI', '1 Timothy'],
  ['2TI', '2 Timothy'],
  ['TIT', 'Titus'],
  ['PHM', 'Philemon'],
  ['HEB', 'Hebrews'],
  ['JAS', 'James'],
  ['1PE', '1 Peter'],
  ['2PE', '2 Peter'],
  ['1JN', '1 John'],
  ['2JN', '2 John'],
  ['3JN', '3 John'],
  ['JUD', 'Jude'],
  ['REV', 'Revelation'],
]);

const SPOKEN_BOOK_ORDINALS = ['First', 'Second', 'Third'] as const;

const EXTRA_SPOKEN_BOOK_NAMES: Readonly<Record<string, readonly string[]>> = {
  PSA: ['Psalm'],
  SNG: ['Song of Songs'],
};

/**
 * Curated hard names and theological terms.
 * Copied exactly from gospel_presentation `RECITE_STT_CURATED_KEYTERMS` (no KJV-only extras).
 */
export const RECITE_STT_CURATED_KEYTERMS: readonly string[] = [
  'Melchizedek',
  'Mephibosheth',
  'Nebuchadnezzar',
  'Zerubbabel',
  'Artaxerxes',
  'Ahasuerus',
  'Belshazzar',
  'Belteshazzar',
  'Epaphroditus',
  'Maher-shalal-hash-baz',
  'Shear-jashub',
  'Chushan-rishathaim',
  'Tiglath-pileser',
  'Sanballat',
  'Bartimaeus',
  'Zacchaeus',
  'Caiaphas',
  'Onesimus',
  'Habakkuk',
  'Zephaniah',
  'Methuselah',
  'Jehoiachin',
  'Capernaum',
  'Gethsemane',
  'Golgotha',
  'Laodicea',
  'Thessalonica',
  'Colossae',
  'Nicodemus',
  'Gamaliel',
  'Beelzebub',
  'Armageddon',
  'Gehazi',
  'Naaman',
  'Nebuzaradan',
  'Diotrephes',
  'Epaphras',
  'Phinehas',
  'Chorazin',
  'Bethsaida',
  'propitiation',
  'sanctification',
  'justification',
  'imputation',
  'predestination',
  'lovingkindness',
  'longsuffering',
  'concupiscence',
  'lasciviousness',
  'shewbread',
  'cherubim',
  'seraphim',
  'hallelujah',
  'hosanna',
  'phylacteries',
  'forasmuch',
  'holpen',
  'bewray',
  'quicken',
  'godhead',
  'begotten',
  'unleavened',
  'righteousness',
  'atonement',
  'redemption',
  'reconciliation',
  'tabernacle',
  'passover',
  'Ascents',
  'whosoever',
  'saith',
  'verily',
  'supplication',
  'intercession',
  'mediator',
  'principalities',
  'Mammon',
  'publicans',
  'Sadducees',
  'Pharisees',
];

/** Prefixes written by the previous native clients' Whisper prompt. */
const LEGACY_RECITE_PROMPT_PREFIXES = [
  'King James Bible recitation.',
  'Contemporary English Bible recitation.',
] as const;

function spokenOrdinalBookName(canonName: string): string | null {
  const match = /^([123]) (.+)$/.exec(canonName);
  if (!match) return null;
  const ordinal = SPOKEN_BOOK_ORDINALS[Number(match[1]) - 1];
  if (!ordinal) return null;
  return `${ordinal} ${match[2]}`;
}

function spokenReferenceKeyterm(
  canonName: string,
  parsed: {
    chapter: number;
    verseStart: number | null;
    verseEnd: number | null;
  },
): string {
  const parts = [canonName, String(parsed.chapter)];
  if (parsed.verseStart != null) {
    parts.push(String(parsed.verseStart));
    if (parsed.verseEnd != null && parsed.verseEnd !== parsed.verseStart) {
      parts.push(String(parsed.verseEnd));
    }
  }
  return parts.join(' ');
}

export function appendReciteSttKeyterm(
  out: string[],
  seen: Set<string>,
  term: string,
): void {
  const trimmed = term.trim();
  if (!trimmed || trimmed.length > RECITE_STT_KEYTERM_MAX_CHARS) return;
  if (out.length >= RECITE_STT_KEYTERM_MAX_COUNT) return;
  const key = trimmed.toLowerCase();
  if (seen.has(key)) return;
  seen.add(key);
  out.push(trimmed);
}

/** Server-built keyterms for one reference. Verse text is never included. */
export function buildReciteSttKeyterms(reference: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const parsed = parseReference(reference.trim());
  if (parsed) {
    const usfm = bookNameToUsfm(parsed.book);
    const canonName = usfm ? CANON_NAME_BY_USFM.get(usfm) : undefined;
    if (usfm && canonName) {
      appendReciteSttKeyterm(out, seen, canonName);
      const ordinalName = spokenOrdinalBookName(canonName);
      if (ordinalName) appendReciteSttKeyterm(out, seen, ordinalName);
      for (const extra of EXTRA_SPOKEN_BOOK_NAMES[usfm] ?? []) {
        appendReciteSttKeyterm(out, seen, extra);
      }
      appendReciteSttKeyterm(
        out,
        seen,
        spokenReferenceKeyterm(canonName, parsed),
      );
    }
  }
  for (const term of RECITE_STT_CURATED_KEYTERMS) {
    appendReciteSttKeyterm(out, seen, term);
  }
  return out;
}

function isResolvableScriptureReference(reference: string): boolean {
  const parsed = parseReference(reference);
  if (!parsed) return false;
  return bookNameToUsfm(parsed.book) != null;
}

/**
 * Turn a spoken reference (`2 Timothy 3 16`, `1 Corinthians 13 4 7`) into a parseable citation.
 * Returns '' when the book is not in the canon.
 */
function canonicalizeSpokenScriptureReference(spoken: string): string {
  const direct = spoken.trim().replace(/\s+/g, ' ');
  if (!direct) return '';
  if (isResolvableScriptureReference(direct)) return direct;
  const tokens = direct.split(' ').filter(Boolean);
  const numbers: number[] = [];
  let end = tokens.length;
  while (end > 0 && numbers.length < 3 && /^\d+$/.test(tokens[end - 1] ?? '')) {
    numbers.unshift(Number(tokens[end - 1]));
    end -= 1;
  }
  if (numbers.length === 0 || end === 0) return '';
  const book = tokens.slice(0, end).join(' ');
  let canonical = '';
  if (numbers.length === 1) canonical = `${book} ${numbers[0]}`;
  else if (numbers.length === 2) {
    canonical = `${book} ${numbers[0]}:${numbers[1]}`;
  } else canonical = `${book} ${numbers[0]}:${numbers[1]}-${numbers[2]}`;
  return isResolvableScriptureReference(canonical) ? canonical : '';
}

/**
 * Installed iOS/Android builds send `prompt` and no `reference`.
 * The prompt is a translation-style prefix plus a spoken reference. Anything else yields ''.
 */
export function referenceFromLegacyRecitePrompt(prompt: string): string {
  const trimmed = prompt.trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  for (const prefix of LEGACY_RECITE_PROMPT_PREFIXES) {
    if (lower.startsWith(prefix.toLowerCase())) {
      return canonicalizeSpokenScriptureReference(
        trimmed.slice(prefix.length).trim(),
      );
    }
  }
  return '';
}

/** Prefer `reference`. When it is missing, derive one from the legacy Whisper prompt. */
export function referenceForReciteSttKeyterms(
  reference: string,
  legacyPrompt: string,
): string {
  const ref = reference.trim();
  if (ref) return ref;
  return referenceFromLegacyRecitePrompt(legacyPrompt);
}

export function keytermsForReciteRequest(
  reference: string,
  legacyPrompt: string,
): string[] {
  return buildReciteSttKeyterms(
    referenceForReciteSttKeyterms(reference, legacyPrompt),
  );
}
