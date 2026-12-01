import { keytermsForReciteRequest } from '../shared/recite-stt-keyterms.ts';

export const XAI_STT_URL = 'https://api.x.ai/v1/stt';
export const STT_MODEL = 'grok-voice-transcribe-2.0';
export const STT_RATE_USD_PER_HOUR = 0.1;
/** $0.10/hour rounded to the usage table's numeric(10, 6) scale. */
export const STT_RATE_USD_PER_MINUTE = 0.001667;

export const XAI_NOT_CONFIGURED_STATUS = 503;
export const XAI_NOT_CONFIGURED_ERROR = 'Speech transcription is not configured on the server.';
export const NO_SPEECH_STATUS = 422;
export const NO_SPEECH_ERROR = 'No speech detected in the recording.';

const RECITE_MAX_AUDIO_SECONDS = 300;
const BYTES_PER_SECOND_ESTIMATE = 8000;

export function readXaiApiKey(raw: string | undefined): string | null {
  const key = raw?.trim() ?? '';
  return key.length > 0 ? key : null;
}

export function estimateAudioSecondsFromBytes(byteSize: number): number {
  if (byteSize <= 0) return 0;
  return Math.min(
    RECITE_MAX_AUDIO_SECONDS,
    Math.max(1, byteSize / BYTES_PER_SECOND_ESTIMATE),
  );
}

export function resolveBilledAudioSeconds(
  clientSeconds: number,
  byteSize: number,
): number {
  const fromFile = estimateAudioSecondsFromBytes(byteSize);
  const client = Number.isFinite(clientSeconds) ? Math.max(0, clientSeconds) : 0;
  // Never bill above what the uploaded bytes could contain; client may report a shorter stop.
  const billable = client > 0 ? Math.min(client, fromFile) : fromFile;
  return Math.min(RECITE_MAX_AUDIO_SECONDS, billable);
}

/** xAI `duration` in seconds when it is a positive finite value, already capped at 300. */
export function readXaiDurationSeconds(payload: unknown): number | null {
  if (!payload || typeof payload !== 'object') return null;
  const raw = (payload as { duration?: unknown }).duration;
  const value = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : Number.NaN;
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.min(RECITE_MAX_AUDIO_SECONDS, value);
}

export function resolveReciteBilledSeconds(
  xaiDurationSeconds: number | null,
  clientSeconds: number,
  byteSize: number,
): number {
  if (
    xaiDurationSeconds != null &&
    Number.isFinite(xaiDurationSeconds) &&
    xaiDurationSeconds > 0
  ) {
    return Math.min(RECITE_MAX_AUDIO_SECONDS, xaiDurationSeconds);
  }
  return resolveBilledAudioSeconds(clientSeconds, byteSize);
}

export function reciteSttEstimatedCostUsd(audioSeconds: number): number {
  return (audioSeconds / 3600) * STT_RATE_USD_PER_HOUR;
}

export function upstreamErrorMessage(payload: unknown): string | undefined {
  if (!payload || typeof payload !== 'object') return undefined;
  const record = payload as { error?: unknown; message?: unknown };
  if (typeof record.message === 'string' && record.message.trim()) {
    return record.message.trim();
  }
  if (typeof record.error === 'string' && record.error.trim()) {
    return record.error.trim();
  }
  if (record.error && typeof record.error === 'object') {
    const message = (record.error as { message?: unknown }).message;
    if (typeof message === 'string' && message.trim()) return message.trim();
  }
  return undefined;
}

export type ReciteSttSuccess = {
  ok: true;
  transcript: string;
  xaiDurationSeconds: number | null;
};

export type ReciteSttFailure = {
  ok: false;
  status: 422 | 502;
  error: string;
  details?: string;
};

/**
 * Classify an xAI STT HTTP body. A failure is not billable: callers must not insert a usage row.
 */
export function interpretXaiSttResponse(
  httpOk: boolean,
  raw: string,
): ReciteSttSuccess | ReciteSttFailure {
  let payload: unknown = {};
  if (raw) {
    try {
      payload = JSON.parse(raw);
    } catch {
      return { ok: false, status: 502, error: 'Transcription failed' };
    }
  }
  if (!httpOk) {
    const details = upstreamErrorMessage(payload);
    return details
      ? { ok: false, status: 502, error: 'Transcription failed', details }
      : { ok: false, status: 502, error: 'Transcription failed' };
  }
  const textRaw = payload && typeof payload === 'object'
    ? (payload as { text?: unknown }).text
    : undefined;
  const transcript = typeof textRaw === 'string' ? textRaw.trim() : '';
  if (!transcript) {
    return { ok: false, status: NO_SPEECH_STATUS, error: NO_SPEECH_ERROR };
  }
  return {
    ok: true,
    transcript,
    xaiDurationSeconds: readXaiDurationSeconds(payload),
  };
}

/**
 * Multipart body for xAI. Field order is required: language, format, keyterms, file last.
 * The legacy prompt is used only to choose keyterms and is never a form field.
 */
export function buildXaiSttForm(
  audio: File,
  keyterms: readonly string[],
): FormData {
  const upstream = new FormData();
  upstream.append('language', 'en');
  upstream.append('format', 'false');
  for (const term of keyterms) {
    upstream.append('keyterm', term);
  }
  upstream.append('file', audio, audio.name || 'recording.webm');
  return upstream;
}

export function prepareReciteSttUpload(input: {
  audio: File;
  reference: string;
  legacyPrompt: string;
}): FormData {
  const keyterms = keytermsForReciteRequest(
    input.reference,
    input.legacyPrompt,
  );
  return buildXaiSttForm(input.audio, keyterms);
}
