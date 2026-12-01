/**
 * Book-name lookup for Recite speech-to-text keyterms.
 * Copied from supabase/functions/scripture/index.ts so this module can be imported
 * without starting that function's Deno.serve handler.
 */

export function parseReference(
  reference: string,
): {
  book: string;
  chapter: number;
  verseStart: number | null;
  verseEnd: number | null;
} | null {
  const normalized = reference.replace(/–/g, '-').replace(/(\d+)[a-z]+/g, '$1');

  const match = normalized.match(
    /^(.+?)\s+(\d+)(?::\s*(\d+)(?:\s*-\s*(\d+))?)?$/,
  );
  if (!match) return null;

  return {
    book: match[1].trim(),
    chapter: parseInt(match[2], 10),
    verseStart: match[3] ? parseInt(match[3], 10) : null,
    verseEnd: match[4] ? parseInt(match[4], 10) : null,
  };
}

const BOOK_ALIAS_TO_USFM: Record<string, string> = {
  genesis: 'GEN',
  ge: 'GEN',
  ac: 'ACT',
  habak: 'HAB',
  exodus: 'EXO',
  leviticus: 'LEV',
  numbers: 'NUM',
  deuteronomy: 'DEU',
  deut: 'DEU',
  deu: 'DEU',
  dut: 'DEU',
  joshua: 'JOS',
  judges: 'JDG',
  ruth: 'RUT',
  '1 samuel': '1SA',
  '2 samuel': '2SA',
  '1 kings': '1KI',
  '2 kings': '2KI',
  '1 chronicles': '1CH',
  '2 chronicles': '2CH',
  chron: '1CH',
  '1 chron': '1CH',
  '2 chron': '2CH',
  ezra: 'EZR',
  nehemiah: 'NEH',
  esther: 'EST',
  job: 'JOB',
  psalm: 'PSA',
  psalms: 'PSA',
  psa: 'PSA',
  psal: 'PSA',
  proverbs: 'PRO',
  ecclesiastes: 'ECC',
  eccles: 'ECC',
  'song of solomon': 'SNG',
  'song of songs': 'SNG',
  isaiah: 'ISA',
  jeremiah: 'JER',
  lamentations: 'LAM',
  ezekiel: 'EZK',
  daniel: 'DAN',
  hosea: 'HOS',
  joel: 'JOL',
  amos: 'AMO',
  obadiah: 'OBA',
  jonah: 'JON',
  micah: 'MIC',
  nahum: 'NAM',
  habakkuk: 'HAB',
  zephaniah: 'ZEP',
  haggai: 'HAG',
  hag: 'HAG',
  zechariah: 'ZEC',
  malachi: 'MAL',
  matthew: 'MAT',
  mark: 'MRK',
  luke: 'LUK',
  john: 'JHN',
  acts: 'ACT',
  act: 'ACT',
  /** Common abbreviation (e.g. "Rom 8:28") */
  rom: 'ROM',
  '1 cor': '1CO',
  '2 cor': '2CO',
  '1 thess': '1TH',
  '2 thess': '2TH',
  '1 tim': '1TI',
  '2 tim': '2TI',
  '1 pet': '1PE',
  '2 pet': '2PE',
  prov: 'PRO',
  pro: 'PRO',
  matt: 'MAT',
  phil: 'PHP',
  philip: 'PHP',
  'i cor': '1CO',
  'ii cor': '2CO',
  'i pet': '1PE',
  'ii pet': '2PE',
  'i thess': '1TH',
  'ii thess': '2TH',
  'i tim': '1TI',
  'ii tim': '2TI',
  'i sam': '1SA',
  'ii sam': '2SA',
  'i ki': '1KI',
  'ii ki': '2KI',
  'i chr': '1CH',
  'ii chr': '2CH',
  numb: 'NUM',
  num: 'NUM',
  cant: 'SNG',
  canticles: 'SNG',
  song: 'SNG',
  songs: 'SNG',
  exod: 'EXO',
  heb: 'HEB',
  romans: 'ROM',
  '1 corinthians': '1CO',
  '2 corinthians': '2CO',
  galatians: 'GAL',
  ephesians: 'EPH',
  philippians: 'PHP',
  colossians: 'COL',
  colos: 'COL',
  '1 thessalonians': '1TH',
  '2 thessalonians': '2TH',
  '1 timothy': '1TI',
  '2 timothy': '2TI',
  titus: 'TIT',
  philemon: 'PHM',
  hebrews: 'HEB',
  james: 'JAS',
  '1 peter': '1PE',
  '2 peter': '2PE',
  '1 john': '1JN',
  '2 john': '2JN',
  '3 john': '3JN',
  jude: 'JUD',
  revelation: 'REV',
  'revelation of john': 'REV',
  // KJV-style names from DB / users
  'i samuel': '1SA',
  'ii samuel': '2SA',
  'i kings': '1KI',
  'ii kings': '2KI',
  'i chronicles': '1CH',
  'ii chronicles': '2CH',
  'i corinthians': '1CO',
  'ii corinthians': '2CO',
  'i thessalonians': '1TH',
  'ii thessalonians': '2TH',
  'i timothy': '1TI',
  'ii timothy': '2TI',
  'i peter': '1PE',
  'ii peter': '2PE',
  'i john': '1JN',
  'ii john': '2JN',
  'iii john': '3JN',
};

function normalizeBookKey(book: string): string {
  return book.toLowerCase().trim().replace(/\s+/g, ' ');
}

/** CCEL Matthew Henry div1 titles use "First Samuel" / "Third John" instead of "1 Samuel". */
function expandFirstSecondThirdBookPrefix(key: string): string {
  return key
    .replace(/^first /, '1 ')
    .replace(/^second /, '2 ')
    .replace(/^third /, '3 ');
}

export function bookNameToUsfm(book: string): string | null {
  const key = normalizeBookKey(book);
  if (BOOK_ALIAS_TO_USFM[key]) return BOOK_ALIAS_TO_USFM[key];
  const expanded = expandFirstSecondThirdBookPrefix(key);
  if (expanded !== key && BOOK_ALIAS_TO_USFM[expanded]) {
    return BOOK_ALIAS_TO_USFM[expanded];
  }
  return null;
}
