import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { buildReciteSttKeyterms } from '../shared/recite-stt-keyterms.ts';
import {
  interpretXaiSttResponse,
  prepareReciteSttUpload,
  readXaiApiKey,
  reciteSttEstimatedCostUsd,
  resolveReciteBilledSeconds,
  STT_MODEL,
  STT_RATE_USD_PER_HOUR,
  STT_RATE_USD_PER_MINUTE,
  XAI_NOT_CONFIGURED_ERROR,
  XAI_NOT_CONFIGURED_STATUS,
  XAI_STT_URL,
} from './stt.ts';

function audioFile(): File {
  return new File([new Uint8Array([1, 2, 3, 4])], 'recording.webm', {
    type: 'audio/webm',
  });
}

function formKeys(form: FormData): string[] {
  return [...form.keys()];
}

Deno.test('xAI upload puts the file last and never sends prompt, model, or temperature', () => {
  const verse = 'For God so loved the world, that he gave his only begotten Son';
  const form = prepareReciteSttUpload({
    audio: audioFile(),
    reference: 'John 3:16',
    legacyPrompt: verse,
  });
  const keys = formKeys(form);
  assertEquals(keys[0], 'language');
  assertEquals(keys[1], 'format');
  assertEquals(form.get('language'), 'en');
  assertEquals(form.get('format'), 'false');
  assertEquals(keys.at(-1), 'file');
  assert(keys.slice(2, -1).every((key) => key === 'keyterm'));
  assertEquals(form.get('prompt'), null);
  assertEquals(form.get('temperature'), null);
  assertEquals(form.get('model'), null);
  assertEquals(form.getAll('keyterm'), buildReciteSttKeyterms('John 3:16'));
  assert(!form.getAll('keyterm').join('\n').includes('For God so loved'));
  assertEquals(XAI_STT_URL, 'https://api.x.ai/v1/stt');
  assertEquals(STT_MODEL, 'grok-voice-transcribe-2.0');
});

Deno.test('legacy prompt path builds keyterms and does not send the prompt text', () => {
  const prompt = 'Contemporary English Bible recitation. 2 Timothy 3 16';
  const form = prepareReciteSttUpload({
    audio: audioFile(),
    reference: '',
    legacyPrompt: prompt,
  });
  const keys = formKeys(form);
  assertEquals(keys[0], 'language');
  assertEquals(keys[1], 'format');
  assertEquals(keys.at(-1), 'file');
  assertEquals(form.get('prompt'), null);
  assertEquals(form.get('temperature'), null);
  assertEquals(form.get('model'), null);
  const terms = form.getAll('keyterm').map((value) => String(value));
  assert(terms.includes('2 Timothy'));
  assert(terms.includes('Second Timothy'));
  assert(terms.includes('2 Timothy 3 16'));
  assert(!terms.some((term) => /recitation|Contemporary English/i.test(term)));
  for (const value of form.values()) {
    if (typeof value === 'string') {
      assert(!value.includes('Contemporary English Bible recitation'));
    }
  }
});

Deno.test('a present reference ignores the legacy prompt', () => {
  const form = prepareReciteSttUpload({
    audio: audioFile(),
    reference: 'John 3:16',
    legacyPrompt: 'King James Bible recitation. Matthew 5 3',
  });
  const terms = form.getAll('keyterm').map((value) => String(value));
  assert(terms.includes('John'));
  assert(!terms.includes('Matthew'));
  assertEquals(form.get('prompt'), null);
});

Deno.test('missing or blank XAI_API_KEY is not configured', () => {
  assertEquals(readXaiApiKey(undefined), null);
  assertEquals(readXaiApiKey(''), null);
  assertEquals(readXaiApiKey('   '), null);
  assertEquals(readXaiApiKey('test-key'), 'test-key');
  assertEquals(XAI_NOT_CONFIGURED_STATUS, 503);
  assertEquals(
    XAI_NOT_CONFIGURED_ERROR,
    'Speech transcription is not configured on the server.',
  );
});

Deno.test('empty xAI text is 422 and is not a billable transcript', () => {
  const outcome = interpretXaiSttResponse(
    true,
    JSON.stringify({ text: '   ', duration: 4 }),
  );
  assertEquals(outcome.ok, false);
  if (outcome.ok === false) {
    assertEquals(outcome.status, 422);
    assertEquals(outcome.error, 'No speech detected in the recording.');
    assertEquals(outcome.details, undefined);
  }
});

Deno.test('non-JSON and upstream errors are 502 with details from message then error', () => {
  const malformed = interpretXaiSttResponse(true, 'not-json');
  assertEquals(malformed.ok, false);
  if (malformed.ok === false) assertEquals(malformed.status, 502);

  const fromMessage = interpretXaiSttResponse(
    false,
    JSON.stringify({ message: 'rate limited', error: 'other' }),
  );
  assertEquals(fromMessage.ok, false);
  if (fromMessage.ok === false) {
    assertEquals(fromMessage.status, 502);
    assertEquals(fromMessage.details, 'rate limited');
  }

  const fromErrorString = interpretXaiSttResponse(
    false,
    JSON.stringify({ error: 'bad request' }),
  );
  if (fromErrorString.ok === false) {
    assertEquals(fromErrorString.details, 'bad request');
  }

  const fromNested = interpretXaiSttResponse(
    false,
    JSON.stringify({ error: { message: 'nested' } }),
  );
  if (fromNested.ok === false) assertEquals(fromNested.details, 'nested');
});

Deno.test('billed seconds prefer xAI duration and otherwise the byte estimate', () => {
  assertEquals(resolveReciteBilledSeconds(12.5, 3, 11), 12.5);
  assertEquals(resolveReciteBilledSeconds(400, 3, 11), 300);
  assertEquals(resolveReciteBilledSeconds(null, 3, 11), 1);
  assertEquals(resolveReciteBilledSeconds(0, 9, 16000), 2);
  const withDuration = interpretXaiSttResponse(
    true,
    JSON.stringify({ text: 'hello', duration: '8.5' }),
  );
  assert(withDuration.ok);
  if (withDuration.ok) assertEquals(withDuration.xaiDurationSeconds, 8.5);
});

Deno.test('estimated cost is seconds over 3600 times $0.10 per hour', () => {
  assertEquals(STT_RATE_USD_PER_HOUR, 0.1);
  assertEquals(STT_RATE_USD_PER_MINUTE, 0.001667);
  assertEquals(reciteSttEstimatedCostUsd(3600), 0.1);
  assertEquals(reciteSttEstimatedCostUsd(60), 0.1 / 60);
});
