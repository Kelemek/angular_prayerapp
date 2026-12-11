import { Injectable } from "@angular/core";
import { environment } from "../../environments/environment";
import { prepareManualBroadcastVariables } from "../../lib/email-notification-broadcast-body";
import { manualBroadcastRecipientEmails } from "../../lib/email-notification-broadcast-recipients";
import {
  deniedPrayerFallbackMail,
  deniedPrayerTemplateVariables,
  deniedUpdateFallbackMail,
  deniedUpdateTemplateVariables,
  directRecipientList,
  requesterApprovalFallbackMail,
  requesterApprovalTemplateVariables,
  updateAuthorApprovalFallbackMail,
  updateAuthorApprovalTemplateVariables } from "../../lib/email-notification-direct-mail";
import {
  accountApprovalInvokeBody,
  accountApprovalQueuedCount,
  formatAccountApprovalRequestedDate,
  notifyAdminsInvokeBody,
  subscriberWelcomeInvokeBody } from "../../lib/email-notification-edge-payload";
import {
  approvedPrayerQueue,
  approvedUpdateQueue,
  verseMemorizationQueue } from "../../lib/email-notification-queue-payload";
import { adminNotificationPushBody } from "../lib/email-notification-admin-push";
import { normalizeTestAccountEmail } from "../lib/email-notification-broadcast";
import {
  buildAdminPortalLink,
  resolveEmailBaseUrl } from "../lib/email-notification-links";
import {
  applyEmailTemplateVariables,
  stringifyEmailTemplateVariables } from "../lib/email-notification-template";
import {
  ADMIN_SUBSCRIBER_MANUAL_BROADCAST_TEMPLATE_KEY,
  type AdminNotificationPayload,
  type ApprovedPrayerPayload,
  type ApprovedUpdatePayload,
  type DeniedPrayerPayload,
  type DeniedUpdatePayload,
  type EmailTemplate,
  type RequesterApprovalPayload,
  type SendEmailOptions,
  type UpdateAuthorApprovalPayload,
  type VerseMemorizationPrayerPayload } from "../lib/email-notification-types";
import { PushNotificationService } from "./push-notification.service";
import { SupabaseService } from "./supabase.service";

export {
  ADMIN_SUBSCRIBER_MANUAL_BROADCAST_TEMPLATE_KEY,
  type AdminNotificationPayload,
  type ApprovedPrayerPayload,
  type ApprovedUpdatePayload,
  type DeniedPrayerPayload,
  type DeniedUpdatePayload,
  type EmailTemplate,
  type RequesterApprovalPayload,
  type SendEmailOptions,
  type UpdateAuthorApprovalPayload } from "../lib/email-notification-types";

@Injectable({
  providedIn: "root" })
export class EmailNotificationService {
  constructor(
    private supabase: SupabaseService,
    private pushNotification: PushNotificationService
  ) {}

  /**
   * Base URL for links in emails. Website (browser): uses current origin.
   * Native app (Capacitor): origin can be capacitor://localhost or https://localhost (Android),
   * so we use environment.appUrl when origin is localhost or non-http(s) so links always point to the real web app.
   */
  getEmailBaseUrl(): string {
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    return resolveEmailBaseUrl({
      origin,
      appUrl:
        typeof environment !== "undefined" ? environment.appUrl : undefined });
  }

  /**
   * Send a single email using Supabase edge function
   */
  async sendEmail(options: SendEmailOptions): Promise<void> {
    const { data, error } = await this.supabase.client.functions.invoke(
      "send-email",
      {
        body: {
          to: options.to,
          subject: options.subject,
          htmlBody: options.htmlBody,
          textBody: options.textBody,
          replyTo: options.replyTo,
          fromName: options.fromName } }
    );

    if (error) {
      console.error("Failed to send email:", error);
      throw new Error(error.message || "Failed to send email");
    }

    if (!data?.success) {
      throw new Error(data?.error || "Failed to send email");
    }
  }

  /**
   * Get email template by key
   */
  async getTemplate(templateKey: string): Promise<EmailTemplate | null> {
    const { data, error } = await (await this.supabase.db())
      .from("email_templates")
      .select("*")
      .eq("template_key", templateKey)
      .single();

    if (error) {
      console.error("Error fetching template:", error);
      return null;
    }

    return data;
  }

  /**
   * Apply template variables to a string with {{variableName}} syntax
   */
  applyTemplateVariables(
    content: string,
    variables: Record<string, string>
  ): string {
    return applyEmailTemplateVariables(content, variables);
  }

  /**
   * Queue an email for processing by the email queue system
   * Used for bulk notifications to improve deliverability
   */
  async enqueueEmail(
    recipient: string,
    templateKey: string,
    variables: Record<string, string | null | undefined> = {}
  ): Promise<void> {
    const stringifiedVariables = stringifyEmailTemplateVariables(variables);

    const { error } = await (await this.supabase.from("email_queue")).insert({
      recipient,
      template_key: templateKey,
      template_variables: stringifiedVariables,
      status: "pending",
      attempts: 0 });

    if (error) {
      console.error("Failed to enqueue email:", error);
      throw new Error(error.message || "Failed to enqueue email");
    }

    console.log(
      `📧 Email queued for ${recipient} with template ${templateKey}`
    );
  }

  /**
   * Trigger email processor workflow via Supabase Edge Function
   */
  private async triggerEmailProcessor(): Promise<void> {
    try {
      console.log("🚀 Triggering email processor via Edge Function...");

      const response = await this.supabase.client.functions.invoke(
        "trigger-email-processor",
        {
          method: "POST" }
      );

      if (response.error) {
        console.error("❌ Edge Function error:", response.error);
        return;
      }

      console.log("📊 Edge Function response:", response.data);
      console.log("✅ Email processor workflow triggered successfully");
    } catch (error) {
      console.error(
        "❌ Failed to trigger email processor:",
        error instanceof Error ? error.message : error
      );
    }
  }

  /**
   * Send email to all active subscribers
   */
  async sendEmailToAllSubscribers(options: {
    subject: string;
    htmlBody?: string;
    textBody?: string;
    replyTo?: string;
    fromName?: string;
  }): Promise<void> {
    const { data, error } = await this.supabase.client.functions.invoke(
      "send-email",
      {
        body: {
          action: "send_to_all_subscribers",
          subject: options.subject,
          htmlBody: options.htmlBody,
          textBody: options.textBody,
          replyTo: options.replyTo,
          fromName: options.fromName } }
    );

    if (error) {
      console.error("Failed to send bulk email:", error);
      throw new Error(error.message || "Failed to send bulk email");
    }

    if (!data?.success) {
      throw new Error(data?.error || "Failed to send bulk email");
    }
  }

  /**
   * Tester email from Admin → Security → Test Account (excluded from manual subscriber broadcasts).
   */
  private async getConfiguredTestAccountEmailLower(): Promise<string | null> {
    const { data, error } = await (await this.supabase.db())
      .from("admin_settings")
      .select("test_account_email")
      .eq("id", 1)
      .maybeSingle();

    if (error) {
      console.error(
        "Failed to load test_account_email for broadcast exclusion:",
        error
      );
      return null;
    }
    return normalizeTestAccountEmail(data?.test_account_email);
  }

  /**
   * Non-blocked subscriber emails for the admin manual broadcast, excluding the configured app test account.
   */
  async getManualBroadcastRecipientEmails(): Promise<string[]> {
    const excludeLower = await this.getConfiguredTestAccountEmailLower();
    const { data: rows, error } = await (await this.supabase.db())
      .from("email_subscribers")
      .select("email")
      .eq("is_blocked", false)
      .eq("is_church_member", true);

    if (error) {
      throw error;
    }
    return manualBroadcastRecipientEmails(rows, excludeLower);
  }

  /** Count of recipients that would receive `queueAdminManualBroadcastToSubscribers`. */
  async getManualBroadcastRecipientCount(): Promise<number> {
    const emails = await this.getManualBroadcastRecipientEmails();
    return emails.length;
  }

  /**
   * Queue one email per non-blocked subscriber (ignores mass-email opt-out / is_active).
   * Uses the same email_queue + process-email-queue pipeline as prayer/update notifications.
   * Excludes `admin_settings.test_account_email` when set (Admin → Security → Test Account).
   */
  async queueAdminManualBroadcastToSubscribers(options: {
    subject: string;
    /** TipTap / Markdown body (converted with markdownToSafeHtml). */
    bodyMarkdown?: string;
    /** Pasted HTML body (sanitized with the broadcast allowlist in sanitizeEmailHtml). Prefer for marketing emails with screenshots. */
    bodyHtml?: string;
  }): Promise<{ queued: number }> {
    const variables = prepareManualBroadcastVariables(options);

    const recipientEmails = await this.getManualBroadcastRecipientEmails();

    if (recipientEmails.length === 0) {
      return { queued: 0 };
    }

    const queuePromises = recipientEmails.map((email) =>
      this.enqueueEmail(
        email,
        ADMIN_SUBSCRIBER_MANUAL_BROADCAST_TEMPLATE_KEY,
        variables
      ).catch((err) =>
        console.error(`Failed to queue admin broadcast for ${email}:`, err)
      )
    );

    await Promise.all(queuePromises);

    console.log(
      `📧 Queued admin manual broadcast to ${recipientEmails.length} subscriber(s)`
    );

    await this.triggerEmailProcessor().catch((err) =>
      console.error("Failed to trigger email processor:", err)
    );

    return { queued: recipientEmails.length };
  }

  private async queueTemplateToActiveSubscribers(
    templateKey: string,
    variables: Record<string, string | null | undefined>,
    logLabel: string
  ): Promise<void> {
    const { data: subscribers, error: fetchError } = await (await this.supabase.db())
      .from("email_subscribers")
      .select("email")
      .eq("is_active", true)
      .eq("is_blocked", false)
      .eq("is_church_member", true);

    if (fetchError) {
      throw fetchError;
    }

    if (!subscribers || subscribers.length === 0) {
      console.log("No active subscribers to notify");
      return;
    }

    const queuePromises = subscribers.map((sub) =>
      this.enqueueEmail(sub.email, templateKey, variables).catch((err) =>
        console.error(`Failed to queue email for ${sub.email}:`, err)
      )
    );

    await Promise.all(queuePromises);
    console.log(`📧 Queued ${logLabel} to ${subscribers.length} subscriber(s)`);

    await this.triggerEmailProcessor().catch((err) =>
      console.error("Failed to trigger email processor:", err)
    );
  }

  /**
   * Send notification when a prayer is approved
   * Queues emails to all active subscribers for processing
   */
  async sendApprovedPrayerNotification(
    payload: ApprovedPrayerPayload
  ): Promise<void> {
    try {
      const queued = approvedPrayerQueue(payload, this.getEmailBaseUrl());
      await this.queueTemplateToActiveSubscribers(
        queued.templateKey,
        queued.variables,
        "approved prayer notification"
      );
    } catch (error) {
      console.error("Error in sendApprovedPrayerNotification:", error);
      // Don't re-throw - let the error be logged but don't block approval
    }
  }

  /**
   * Send notification when a prayer update is approved
   * Queues emails to all active subscribers for processing
   */
  async sendApprovedUpdateNotification(
    payload: ApprovedUpdatePayload
  ): Promise<void> {
    try {
      const queued = approvedUpdateQueue(payload, this.getEmailBaseUrl());
      await this.queueTemplateToActiveSubscribers(
        queued.templateKey,
        queued.variables,
        "approved update notification"
      );
    } catch (error) {
      console.error("Error in sendApprovedUpdateNotification:", error);
    }
  }

  /**
   * Broadcast when admin sends a verse memorization prayer (immediate, no approval queue).
   */
  async sendVerseMemorizationPrayerNotification(
    payload: VerseMemorizationPrayerPayload
  ): Promise<void> {
    try {
      const queued = verseMemorizationQueue(payload, this.getEmailBaseUrl());
      await this.queueTemplateToActiveSubscribers(
        queued.templateKey,
        queued.variables,
        "verse memorization prayer notification"
      );
    } catch (error) {
      console.error("Error in sendVerseMemorizationPrayerNotification:", error);
    }
  }

  /**
   * Send notification to requester when their prayer is approved
   */
  async sendRequesterApprovalNotification(
    payload: RequesterApprovalPayload
  ): Promise<void> {
    try {
      if (!payload.requesterEmail) {
        console.warn("No email address for prayer requester");
        return;
      }

      let subject: string;
      let body: string;
      let html: string;

      try {
        const template = await this.getTemplate("requester_approval");
        if (template) {
          const { textVariables, htmlVariables } =
            requesterApprovalTemplateVariables(
              payload,
              this.getEmailBaseUrl()
            );
          console.log(
            "[EmailNotificationService.sendRequesterApprovalNotification] Template variables:",
            textVariables
          );
          console.log(
            "[EmailNotificationService.sendRequesterApprovalNotification] Template HTML before substitution:",
            template.html_body.substring(0, 200)
          );
          subject = this.applyTemplateVariables(
            template.subject,
            textVariables
          );
          body = this.applyTemplateVariables(template.text_body, textVariables);
          html = this.applyTemplateVariables(template.html_body, htmlVariables);
          console.log(
            "[EmailNotificationService.sendRequesterApprovalNotification] HTML after substitution contains prayerFor:",
            html.includes(payload.prayerFor)
          );
        } else {
          throw new Error("Template not found");
        }
      } catch (error) {
        console.warn(
          "Failed to load requester_approval template, using fallback:",
          error
        );
        const fallback = requesterApprovalFallbackMail(
          payload,
          this.getEmailBaseUrl()
        );
        subject = fallback.subject;
        body = fallback.textBody;
        html = fallback.htmlBody;
        console.log(
          "[EmailNotificationService.sendRequesterApprovalNotification] Using fallback HTML, html contains prayerFor:",
          html.includes(payload.prayerFor)
        );
      }

      await this.sendEmail({
        to: directRecipientList(payload.requesterEmail),
        subject,
        textBody: body,
        htmlBody: html });
    } catch (error) {
      console.error("Error in sendRequesterApprovalNotification:", error);
    }
  }

  /**
   * Send notification when a prayer is denied
   */
  async sendDeniedPrayerNotification(
    payload: DeniedPrayerPayload
  ): Promise<void> {
    try {
      if (!payload.requesterEmail) {
        console.warn("No email address for denied prayer requester");
        return;
      }

      const fallback = deniedPrayerFallbackMail(
        payload,
        this.getEmailBaseUrl()
      );
      let subject = fallback.subject;
      let body = fallback.textBody;
      let html = fallback.htmlBody;

      try {
        const template = await this.getTemplate("denied_prayer");
        if (template) {
          const { textVariables, htmlVariables } =
            deniedPrayerTemplateVariables(payload, this.getEmailBaseUrl());
          subject = this.applyTemplateVariables(
            template.subject,
            textVariables
          );
          body = this.applyTemplateVariables(template.text_body, textVariables);
          html = this.applyTemplateVariables(template.html_body, htmlVariables);
        }
      } catch (templateError) {
        console.warn(
          "Failed to fetch denied_prayer template, using fallback:",
          templateError
        );
      }

      await this.sendEmail({
        to: directRecipientList(payload.requesterEmail),
        subject,
        textBody: body,
        htmlBody: html });
    } catch (error) {
      console.error("Error in sendDeniedPrayerNotification:", error);
    }
  }

  /**
   * Send notification when an update is denied
   */
  async sendDeniedUpdateNotification(
    payload: DeniedUpdatePayload
  ): Promise<void> {
    try {
      if (!payload.authorEmail) {
        console.warn("No email address for denied update author");
        return;
      }

      const fallback = deniedUpdateFallbackMail(
        payload,
        this.getEmailBaseUrl()
      );
      let subject = fallback.subject;
      let body = fallback.textBody;
      let html = fallback.htmlBody;

      try {
        const template = await this.getTemplate("denied_update");
        if (template) {
          const { textVariables, htmlVariables } =
            deniedUpdateTemplateVariables(payload, this.getEmailBaseUrl());
          subject = this.applyTemplateVariables(
            template.subject,
            textVariables
          );
          body = this.applyTemplateVariables(template.text_body, textVariables);
          html = this.applyTemplateVariables(template.html_body, htmlVariables);
        }
      } catch (templateError) {
        console.warn(
          "Failed to fetch denied_update template, using fallback:",
          templateError
        );
      }

      await this.sendEmail({
        to: directRecipientList(payload.authorEmail),
        subject,
        textBody: body,
        htmlBody: html });
    } catch (error) {
      console.error("Error in sendDeniedUpdateNotification:", error);
    }
  }

  /**
   * Send notification to update author when their update is approved
   */
  async sendUpdateAuthorApprovalNotification(
    payload: UpdateAuthorApprovalPayload
  ): Promise<void> {
    try {
      if (!payload.authorEmail) {
        console.warn("No email address for update author");
        return;
      }

      let subject: string;
      let body: string;
      let html: string;

      try {
        const template = await this.getTemplate("update_author_approval");
        if (template) {
          const { textVariables, htmlVariables } =
            updateAuthorApprovalTemplateVariables(
              payload,
              this.getEmailBaseUrl()
            );
          subject = this.applyTemplateVariables(
            template.subject,
            textVariables
          );
          body = this.applyTemplateVariables(template.text_body, textVariables);
          html = this.applyTemplateVariables(template.html_body, htmlVariables);
        } else {
          throw new Error("Template not found");
        }
      } catch (error) {
        console.warn(
          "Failed to load update_author_approval template, using fallback:",
          error
        );
        const fallback = updateAuthorApprovalFallbackMail(
          payload,
          this.getEmailBaseUrl()
        );
        subject = fallback.subject;
        body = fallback.textBody;
        html = fallback.htmlBody;
      }

      await this.sendEmail({
        to: directRecipientList(payload.authorEmail),
        subject,
        textBody: body,
        htmlBody: html });
    } catch (error) {
      console.error("Error in sendUpdateAuthorApprovalNotification:", error);
    }
  }

  /**
   * Send notification to admins when new items need approval.
   * The edge function chooses the recipients and the template.
   */
  async sendAdminNotification(
    payload: AdminNotificationPayload
  ): Promise<void> {
    try {
      const { error } = await this.supabase.client.functions.invoke(
        "send-email",
        {
          body: notifyAdminsInvokeBody(
            payload,
            buildAdminPortalLink(this.getEmailBaseUrl())
          ) }
      );

      if (error) {
        console.error("Error sending admin notification:", error);
      }

      try {
        const body = adminNotificationPushBody(payload);
        await this.pushNotification.sendPushToAdmins({
          title: payload.title,
          body,
          data: {
            type: payload.type,
            ...(payload.requestId && { requestId: payload.requestId }) } });
      } catch (pushErr) {
        console.error("Error sending admin push notification:", pushErr);
      }
    } catch (error) {
      console.error("Error in sendAdminNotification:", error);
      // Don't throw - we don't want email failures to break the app
    }
  }

  /**
   * Queue the account-approval email and push. The edge function chooses admins.
   */
  async sendAccountApprovalNotification(
    email: string,
    firstName: string,
    lastName: string,
    affiliationReason?: string
  ): Promise<void> {
    try {
      const requestedDate = formatAccountApprovalRequestedDate(new Date());
      const { data, error } = await this.supabase.client.functions.invoke(
        "notify-account-approval",
        {
          body: accountApprovalInvokeBody({
            email,
            firstName,
            lastName,
            affiliationReason,
            adminLink: buildAdminPortalLink(this.getEmailBaseUrl()),
            requestedDate }) }
      );

      if (error) {
        console.error("Account approval notification failed:", error);
        return;
      }

      const queued = accountApprovalQueuedCount(data);
      if (queued > 0) {
        await this.triggerEmailProcessor().catch((err) =>
          console.error("Failed to trigger email processor:", err)
        );
      }
    } catch (error) {
      console.error("Error in sendAccountApprovalNotification:", error);
    }
  }

  /**
   * Send welcome email to a new subscriber
   */
  async sendSubscriberWelcomeNotification(email: string): Promise<void> {
    try {
      if (!email) {
        console.warn(
          "No email address provided for subscriber welcome notification"
        );
        return;
      }

      const { error } = await this.supabase.client.functions.invoke(
        "send-email",
        {
          body: subscriberWelcomeInvokeBody(email, this.getEmailBaseUrl()) }
      );
      if (error) {
        throw new Error(error.message || "Failed to send welcome email");
      }
    } catch (error) {
      console.error("Error in sendSubscriberWelcomeNotification:", error);
      // Don't re-throw - let the error be logged but don't block subscriber addition
    }
  }
}
