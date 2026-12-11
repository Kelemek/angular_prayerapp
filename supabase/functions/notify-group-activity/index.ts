import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.110.0';
import {
  escapeIlikeExactEmail,
  normalizeSubscriberEmailForQuery,
  normalizeSubscriberEmailsForQuery,
  type SubscriberNotifyRow,
} from '../shared/safe-subscriber-email.ts';
import {
  escapeHtml,
  renderNotifyGroupActivityPrayerMarkdown,
  renderNotifyGroupActivityUpdateMarkdown,
} from '../shared/email-markdown.ts';
import { consumeRateLimit, policyErrorToResponse } from '../shared/policy-rpc.ts';
import {
  assertInviteSendable,
  claimNotifyRecipients,
  insertGroupMail,
} from './gates.ts';
import {
  GROUP_WELCOME_TEMPLATE_KEY,
  buildGroupInviteAppLink,
  buildGroupPrayerAppLink,
  buildSubscriberTemplateVariables,
  claimedDelivery,
  memberEmailsExceptActor,
  normalizeAppUrl,
  planEmailRecipients,
  planPushForKind,
  planPushRecipients,
  uniqueNotifyRecipients,
  renderGroupWelcomeEmail,
  subscriberTemplateKeyForKind,
  updateContentForAnswered,
  type GroupActivityNotifyKind,
  type PrayerFields,
  type RenderedContent,
  type SubscriberDeliveryRow,
  type UpdateFields,
} from './plan.ts';

const NOTIFY_UPDATE_SENTINEL = '00000000-0000-0000-0000-000000000000';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

type Kind = 'invite' | GroupActivityNotifyKind;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const body = await req.json();
    const kind = body.kind as Kind;
    const url = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const authHeader = req.headers.get('Authorization') ?? '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    const adminForUser = createClient(url, serviceKey);
    const { data: userData, error: userError } = await adminForUser.auth.getUser(token);
    const actor = userData.user?.email?.trim().toLowerCase() ?? '';
    if (userError || !actor) {
      return json({ error: 'Not authorized' }, 401);
    }

    const admin = createClient(url, serviceKey);

    if (kind === 'invite') {
      return await handleInvite(admin, url, serviceKey, body, actor);
    }

    if (kind === 'prayer_added' || kind === 'prayer_update' || kind === 'prayer_answered') {
      return await handleGroupPrayerNotify(admin, url, serviceKey, kind, body, actor);
    }

    return json({ error: 'Unknown kind' }, 400);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Unknown error' }, 500);
  }
});

async function handleInvite(
  admin: ReturnType<typeof createClient>,
  url: string,
  serviceKey: string,
  body: Record<string, unknown>,
  actor: string,
): Promise<Response> {
  const groupId = String(body.groupId ?? '');
  if (!groupId) {
    return json({ error: 'Not authorized' }, 401);
  }

  const { data: group, error: groupError } = await admin
    .from('prayer_groups')
    .select('id, name')
    .eq('id', groupId)
    .maybeSingle();
  if (groupError) return json({ error: groupError.message }, 500);
  if (!group) return json({ error: 'Group not found' }, 404);

  const { data: members } = await admin
    .from('prayer_group_members')
    .select('user_email, role, is_active, name')
    .eq('group_id', groupId)
    .eq('is_active', true);
  const actorRow = (members ?? []).find(
    (member) => String(member.user_email).toLowerCase() === actor,
  );
  if (!actorRow) return json({ error: 'Not authorized' }, 403);
  if (actorRow.role !== 'owner') {
    return json({ error: 'Only the owner can invite' }, 403);
  }

  const appBase = normalizeAppUrl(Deno.env.get('APP_URL'), 'https://cpprayer.cp-church.org');
  const appLink = buildGroupInviteAppLink(appBase, groupId);
  const inviteEmail = normalizeSubscriberEmailForQuery(String(body.email ?? ''));
  if (!inviteEmail) {
    return json({ error: 'Invalid email address' }, 400);
  }

  const subscriber = await lookupSubscriberByEmail(admin, inviteEmail);
  if (
    subscriber &&
    (subscriber.is_blocked === true || subscriber.is_active === false)
  ) {
    return json({ error: 'That address cannot receive invitations.' }, 400);
  }

  const deliveryEmail = subscriber?.email ?? inviteEmail;
  const receivePush = subscriber?.receive_push === true;
  const inviterName = String(actorRow.name ?? '').trim() || 'A group owner';
  const groupName = String(group.name ?? 'your group');

  let subject = `You are invited to ${groupName}`;
  let text = `You have been invited to the prayer group ${groupName}. Sign in: ${appLink}`;
  let htmlBody = `<p>${escapeHtml(text)}</p>`;

  const { data: welcomeTemplate, error: templateError } = await admin
    .from('email_templates')
    .select('subject, html_body, text_body')
    .eq('template_key', GROUP_WELCOME_TEMPLATE_KEY)
    .maybeSingle();
  if (templateError) {
    return json({ error: templateError.message }, 500);
  }
  if (welcomeTemplate) {
    const rendered = renderGroupWelcomeEmail(welcomeTemplate, {
      groupName,
      inviterName,
      appLink,
      escapeHtml,
    });
    subject = rendered.subject;
    text = rendered.textBody;
    htmlBody = rendered.htmlBody;
  }

  try {
    await assertInviteSendable(admin, groupId, actor, inviteEmail);
    if (!(await consumeRateLimit(admin, 'invite_owner', actor, 10))) {
      return json({ error: 'Too many invitations. Try again later.' }, 429);
    }
    if (!(await consumeRateLimit(admin, 'invite_recipient', inviteEmail, 5))) {
      return json(
        { error: 'That address was invited too many times. Try later.' },
        429,
      );
    }
  } catch (error) {
    return policyErrorToResponse(error);
  }

  const emailResponse = await fetch(`${url}/functions/v1/send-email`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      to: deliveryEmail,
      subject,
      textBody: text,
      htmlBody,
    }),
  });
  if (!emailResponse.ok) {
    const detail = (await emailResponse.text()).slice(0, 300);
    return json({ error: `Invitation email could not be sent. ${detail}` }, 502);
  }
  if (receivePush) {
    await fetch(`${url}/functions/v1/send-push-notification`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        emails: [deliveryEmail],
        title: subject,
        body: String(body.title ?? group.name),
      }),
    });
  }

  return json({ success: true, notified: 1 });
}

async function handleGroupPrayerNotify(
  admin: ReturnType<typeof createClient>,
  url: string,
  serviceKey: string,
  kind: GroupActivityNotifyKind,
  body: Record<string, unknown>,
  actor: string,
): Promise<Response> {
  const prayerId = String(body.prayerId ?? '');
  if (!prayerId) {
    return json({ error: 'prayerId is required' }, 400);
  }

  const { data: prayerRow, error: prayerError } = await admin
    .from('group_prayers')
    .select('id, group_id, title, description, prayer_for, requester, status')
    .eq('id', prayerId)
    .maybeSingle();
  if (prayerError) return json({ error: prayerError.message }, 500);
  if (!prayerRow) return json({ error: 'Prayer not found' }, 404);

  const prayer = prayerRow as PrayerFields;
  const groupId = prayer.group_id;

  if (kind === 'prayer_added') {
    const bodyGroupId = String(body.groupId ?? '');
    if (!bodyGroupId || bodyGroupId !== groupId) {
      return json({ error: 'Group mismatch' }, 400);
    }
  }

  const updateId = body.updateId != null ? String(body.updateId) : '';
  if (kind === 'prayer_update' && !updateId) {
    return json({ error: 'updateId is required' }, 400);
  }

  const { data: members } = await admin
    .from('prayer_group_members')
    .select('user_email, role, is_active, name')
    .eq('group_id', groupId)
    .eq('is_active', true);
  const actorRow = (members ?? []).find(
    (member) => String(member.user_email).toLowerCase() === actor,
  );
  if (!actorRow) return json({ error: 'Not authorized' }, 403);

  const memberEmails = normalizeSubscriberEmailsForQuery(
    (members ?? []).map((member) => String(member.user_email)),
  );
  const recipientEmails = memberEmailsExceptActor(memberEmails, actor);
  if (recipientEmails.length === 0) {
    return json({ success: true, notified: 0, queued: 0 });
  }

  const subscribers = await lookupSubscribersByEmails(admin, recipientEmails);
  const deliveryRows: SubscriberDeliveryRow[] = subscribers.map((row) => ({
    email: row.email,
    is_active: row.is_active,
    is_blocked: row.is_blocked,
    receive_push: row.receive_push,
  }));

  const emailRecipients = planEmailRecipients(deliveryRows);
  const pushRecipients = planPushRecipients(deliveryRows);

  let update: UpdateFields | null = null;
  if (updateId) {
    const { data: updateRow, error: updateError } = await admin
      .from('group_prayer_updates')
      .select('id, content, author, group_prayer_id')
      .eq('id', updateId)
      .maybeSingle();
    if (updateError) return json({ error: updateError.message }, 500);
    if (!updateRow || updateRow.group_prayer_id !== prayerId) {
      return json({ error: 'Update not found' }, 404);
    }
    update = {
      id: String(updateRow.id),
      content: String(updateRow.content ?? ''),
      author: String(updateRow.author ?? 'Group member'),
    };
  } else if (kind === 'prayer_answered') {
    const { data: latest } = await admin
      .from('group_prayer_updates')
      .select('id, content, author')
      .eq('group_prayer_id', prayerId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (latest) {
      update = {
        id: String(latest.id),
        content: String(latest.content ?? ''),
        author: String(latest.author ?? 'Group member'),
      };
    }
  }

  const actorDisplayName =
    String(actorRow.name ?? '').trim() ||
    subscribers.find((row) => row.email.toLowerCase() === actor)?.name?.trim() ||
    'Group member';

  const descriptionRaw = prayer.description ?? '';
  const renderedPrayer: RenderedContent = {
    prayerDescription: descriptionRaw,
    ...renderNotifyGroupActivityPrayerMarkdown(descriptionRaw),
  };

  let authorName = prayer.requester;
  let updatePlain = '';
  const rendered: RenderedContent = { ...renderedPrayer };

  if (kind === 'prayer_update' && update) {
    authorName = update.author;
    rendered.updateContent = update.content;
    const updateRendered = renderNotifyGroupActivityUpdateMarkdown(update.content);
    rendered.updateContentText = updateRendered.updateContentText;
    rendered.updateContentHtml = updateRendered.updateContentHtml;
    updatePlain = rendered.updateContentText;
  } else if (kind === 'prayer_answered') {
    const answered = updateContentForAnswered(update, actorDisplayName);
    authorName = answered.authorName;
    rendered.updateContent = answered.content;
    const answeredRendered = renderNotifyGroupActivityUpdateMarkdown(answered.content);
    rendered.updateContentText = answeredRendered.updateContentText;
    rendered.updateContentHtml = answeredRendered.updateContentHtml;
    updatePlain = rendered.updateContentText;
  }

  const appBase = normalizeAppUrl(Deno.env.get('APP_URL'), 'https://cpprayer.cp-church.org');
  const appLink = buildGroupPrayerAppLink(appBase, groupId, prayerId);
  const templateKey = subscriberTemplateKeyForKind(kind);
  const templateVariables = buildSubscriberTemplateVariables({
    kind,
    prayer: { ...prayer, status: kind === 'prayer_answered' ? 'answered' : prayer.status },
    appLink,
    authorName,
    rendered,
  });

  const notifyUpdateId =
    kind === 'prayer_update' ? updateId : NOTIFY_UPDATE_SENTINEL;
  const deliveryRecipients = uniqueNotifyRecipients(
    emailRecipients,
    pushRecipients,
  );
  let claimed: string[] = [];
  if (deliveryRecipients.length > 0) {
    try {
      if (!(await consumeRateLimit(admin, 'group_notify_actor', actor, 20))) {
        return json({ error: 'Too many notifications. Try again later.' }, 429);
      }
      claimed = await claimNotifyRecipients(
        admin,
        kind,
        prayerId,
        notifyUpdateId,
        deliveryRecipients,
      );
    } catch (error) {
      return policyErrorToResponse(error);
    }
  }
  const emailNow = claimedDelivery(emailRecipients, claimed);
  const pushNow = claimedDelivery(pushRecipients, claimed);

  let queuedCount = 0;
  if (emailNow.length > 0) {
    try {
      const queued = await insertGroupMail(admin, {
        recipients: emailNow,
        templateKey,
        templateVariables,
      });
      if (queued.error) {
        if (queued.queued > 0) {
          await triggerEmailProcessor(url, serviceKey);
        }
        return json({ error: queued.error }, 500);
      }
      queuedCount = queued.queued;
    } catch (error) {
      return policyErrorToResponse(error);
    }
    if (queuedCount > 0) {
      await triggerEmailProcessor(url, serviceKey);
    }
  }

  if (pushNow.length > 0) {
    const pushPlan = planPushForKind(
      kind,
      prayer,
      rendered.prayerDescriptionText,
      updatePlain,
    );
    await fetch(`${url}/functions/v1/send-push-notification`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        emails: pushNow,
        title: pushPlan.title,
        body: pushPlan.body,
        data: {
          type: pushPlan.pushType,
          prayerId,
          groupId,
        },
      }),
    });
  }

  return json({
    success: true,
    notified: queuedCount,
    queued: queuedCount,
    pushed: pushNow.length,
  });
}

async function triggerEmailProcessor(supabaseUrl: string, serviceKey: string): Promise<void> {
  try {
    await fetch(`${supabaseUrl}/functions/v1/trigger-email-processor`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
      },
    });
  } catch {
    // Queue rows remain pending; processor can be triggered manually.
  }
}

async function lookupSubscriberByEmail(
  admin: ReturnType<typeof createClient>,
  email: string,
): Promise<SubscriberNotifyRow | null> {
  const { data: exact, error: exactError } = await admin
    .from('email_subscribers')
    .select('email, is_active, is_blocked, receive_push, name')
    .eq('email', email)
    .maybeSingle();
  if (exactError) {
    throw exactError;
  }
  if (exact) {
    return exact as SubscriberNotifyRow;
  }
  const { data: matches, error: ilikeError } = await admin
    .from('email_subscribers')
    .select('email, is_active, is_blocked, receive_push, name')
    .ilike('email', escapeIlikeExactEmail(email))
    .limit(2);
  if (ilikeError) {
    throw ilikeError;
  }
  const rows = (matches ?? []) as SubscriberNotifyRow[];
  if (rows.length === 0) {
    return null;
  }
  const canonical = rows.find((row) => row.email.toLowerCase() === email);
  return canonical ?? (rows.length === 1 ? rows[0] : null);
}

async function lookupSubscribersByEmails(
  admin: ReturnType<typeof createClient>,
  emails: string[],
): Promise<SubscriberNotifyRow[]> {
  const rows: SubscriberNotifyRow[] = [];
  for (const email of emails) {
    const row = await lookupSubscriberByEmail(admin, email);
    if (row) {
      rows.push(row);
    }
  }
  return rows;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}
