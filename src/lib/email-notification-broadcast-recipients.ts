import { filterManualBroadcastRecipientEmails } from '../app/lib/email-notification-broadcast';

export function manualBroadcastRecipientEmails(
  rows: Array<{ email: string }> | null | undefined,
  excludeLower: string | null
): string[] {
  if (!rows?.length) {
    return [];
  }
  return filterManualBroadcastRecipientEmails(
    rows.map((row) => row.email),
    excludeLower
  );
}
