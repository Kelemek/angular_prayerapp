import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.110.0';
import {
  interpretXaiSttResponse,
  prepareReciteSttUpload,
  readXaiApiKey,
  reciteSttEstimatedCostUsd,
  resolveReciteBilledSeconds,
  STT_MODEL,
  STT_RATE_USD_PER_MINUTE,
  XAI_NOT_CONFIGURED_ERROR,
  XAI_NOT_CONFIGURED_STATUS,
  XAI_STT_URL,
} from './stt.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-supabase-client-platform',
};

const MAX_BYTES = 10 * 1024 * 1024;

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

async function isKnownSubscriber(
  adminClient: SupabaseClient,
  email: string,
): Promise<boolean> {
  const { data: subscriber, error } = await adminClient
    .from('email_subscribers')
    .select('email')
    .eq('email', email)
    .maybeSingle();

  if (error) {
    console.error('email_subscribers lookup failed:', error);
    return false;
  }

  return !!subscriber;
}

async function resolveAuthenticatedEmail(
  userClient: SupabaseClient,
  adminClient: SupabaseClient,
  formUserEmail: FormDataEntryValue | null,
): Promise<string | null> {
  const { data: userData } = await userClient.auth.getUser();
  const jwtEmail = userData?.user?.email?.toLowerCase().trim();
  if (jwtEmail) {
    if (!(await isKnownSubscriber(adminClient, jwtEmail))) return null;
    return jwtEmail;
  }

  const email = String(formUserEmail ?? '').trim().toLowerCase();
  if (!email || !email.includes('@')) return null;

  if (!(await isKnownSubscriber(adminClient, email))) return null;

  return email;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const xaiKey = readXaiApiKey(Deno.env.get('XAI_API_KEY'));

  if (!supabaseUrl || !serviceKey) {
    return jsonResponse({ error: 'Server configuration error' }, 500);
  }

  if (!xaiKey) {
    return jsonResponse(
      { error: XAI_NOT_CONFIGURED_ERROR },
      XAI_NOT_CONFIGURED_STATUS,
    );
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return jsonResponse({ error: 'Unauthorized' }, 401);
  }

  const userClient = createClient(
    supabaseUrl,
    Deno.env.get('SUPABASE_ANON_KEY') ?? serviceKey,
    {
      global: { headers: { Authorization: authHeader } },
    },
  );
  const adminClient = createClient(supabaseUrl, serviceKey);

  try {
    const form = await req.formData();
    const userEmail = await resolveAuthenticatedEmail(
      userClient,
      adminClient,
      form.get('user_email'),
    );
    if (!userEmail) {
      return jsonResponse({ error: 'Sign in to use Recite mode.' }, 401);
    }

    const audio = form.get('audio');
    const reference = String(form.get('reference') ?? '');
    // Older native apps send `prompt` instead of `reference`. It is never forwarded upstream.
    const legacyPrompt = String(form.get('prompt') ?? '');
    const memorizedItemId = String(form.get('memorized_item_id') ?? '').trim() || null;
    const audioSecondsRaw = Number(form.get('audio_seconds'));
    const clientAudioSeconds = Number.isFinite(audioSecondsRaw) ? Math.max(0, audioSecondsRaw) : 0;

    if (!(audio instanceof File)) {
      return jsonResponse({ error: 'audio file is required' }, 400);
    }

    if (audio.size === 0) {
      return jsonResponse({ error: 'No audio recorded. Try again.' }, 400);
    }

    if (audio.size > MAX_BYTES) {
      return jsonResponse({ error: 'Audio file too large' }, 400);
    }

    const { data: settings, error: settingsError } = await adminClient
      .from('admin_settings')
      .select('memorization_recite_enabled')
      .eq('id', 1)
      .maybeSingle();

    if (settingsError) {
      console.error('admin_settings read failed:', settingsError);
      return jsonResponse({ error: 'Could not verify recite settings' }, 500);
    }

    if (!settings?.memorization_recite_enabled) {
      return jsonResponse({ error: 'Recite mode is not enabled' }, 403);
    }

    const upstream = prepareReciteSttUpload({ audio, reference, legacyPrompt });
    const xaiRes = await fetch(XAI_STT_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${xaiKey}` },
      body: upstream,
    });

    const raw = await xaiRes.text();
    const outcome = interpretXaiSttResponse(xaiRes.ok, raw);
    if (outcome.ok === false) {
      if (outcome.status === 502) {
        console.error('xAI transcription failed', {
          status: xaiRes.status,
          details: outcome.details,
        });
      }
      return jsonResponse(
        outcome.details
          ? { error: outcome.error, details: outcome.details }
          : { error: outcome.error },
        outcome.status,
      );
    }

    const billedAudioSeconds = resolveReciteBilledSeconds(
      outcome.xaiDurationSeconds,
      clientAudioSeconds,
      audio.size,
    );
    const estimatedCost = reciteSttEstimatedCostUsd(billedAudioSeconds);

    const { error: insertError } = await adminClient.from(
      'memorization_recite_usage',
    ).insert({
      user_email: userEmail,
      memorized_item_id: memorizedItemId,
      audio_seconds: billedAudioSeconds,
      model: STT_MODEL,
      rate_usd_per_minute: STT_RATE_USD_PER_MINUTE,
      estimated_cost_usd: estimatedCost,
    });

    if (insertError) {
      console.error('usage insert failed:', insertError);
    }

    return jsonResponse({ transcript: outcome.transcript }, 200);
  } catch (err) {
    console.error('transcribe-audio error:', err);
    return jsonResponse({ error: 'Failed to transcribe audio' }, 500);
  }
});
