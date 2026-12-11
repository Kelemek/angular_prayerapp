import { describe, expect, it } from 'vitest';
import { applyEmailTemplateVariables } from '../app/lib/email-notification-template';
import type {
  DeniedPrayerPayload,
  DeniedUpdatePayload,
  RequesterApprovalPayload,
  UpdateAuthorApprovalPayload,
} from '../app/lib/email-notification-types';
import {
  deniedPrayerFallbackMail,
  deniedPrayerTemplateVariables,
  deniedUpdateFallbackMail,
  deniedUpdateTemplateVariables,
  directRecipientList,
  requesterApprovalFallbackMail,
  requesterApprovalTemplateVariables,
  updateAuthorApprovalFallbackMail,
  updateAuthorApprovalTemplateVariables,
} from './email-notification-direct-mail';

const BASE = 'https://prayer.example.com';

const requester: RequesterApprovalPayload = {
  title: 'Sunday healing',
  description: 'Please **pray**',
  requester: 'Ada Lovelace',
  requesterEmail: '  Ada@Example.com ',
  prayerFor: 'Ada',
};

const deniedPrayer: DeniedPrayerPayload = {
  title: 'Sunday healing',
  description: 'Please **pray**',
  requester: 'Ada Lovelace',
  requesterEmail: 'ada@example.com',
  denialReason: 'Needs more detail',
};

const deniedUpdate: DeniedUpdatePayload = {
  prayerTitle: 'Sunday healing',
  content: 'Now **better**',
  author: 'Grace',
  authorEmail: 'grace@example.com',
  denialReason: 'Off topic',
};

const authorApproval: UpdateAuthorApprovalPayload = {
  prayerTitle: 'Sunday healing',
  content: 'Now **better**',
  author: 'Grace',
  authorEmail: 'grace@example.com',
};

describe('email-notification-direct-mail', () => {
  it('keeps a direct recipient exactly as stored', () => {
    expect(directRecipientList('  Ada@Example.com ')).toEqual(['  Ada@Example.com ']);
    expect(directRecipientList('')).toEqual(['']);
  });

  it('pins requester approval fallback subject, text, recipient, and HTML', () => {
    const mail = requesterApprovalFallbackMail(requester, BASE);
    expect(mail.to).toEqual(['  Ada@Example.com ']);
    expect(mail.subject).toBe('Your Prayer Request Has Been Approved: Sunday healing');
    expect(mail.textBody).toBe(
      'Great news! Your prayer request has been approved and is now live on the prayer app.\n\nTitle: Sunday healing\nFor: Ada\n\nYour prayer is now being lifted up by our community. You will receive updates via email when the prayer status changes or when updates are posted.'
    );
    expect(mail.htmlBody).toContain('Prayer for:</strong> Ada');
    expect(mail.htmlBody).toContain(`${BASE}/`);
    expect(mail.htmlBody).toMatchInlineSnapshot(`
      "
            <!DOCTYPE html>
            <html>
              <head>
                <meta charset="utf-8">
                <meta name="viewport" content="width=device-width, initial-scale=1.0">
                <title>Prayer Request Approved</title>
              </head>
              <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
                <div style="background: linear-gradient(to right, #10b981, #059669); padding: 20px; border-radius: 8px 8px 0 0;">
                  <h1 style="color: white; margin: 0; font-size: 24px;">✅ Prayer Request Approved!</h1>
                </div>
                <div style="background: #f9fafb; padding: 20px; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 8px 8px;">
                  <h2 style="color: #1f2937; margin-top: 0;">Great news, Ada Lovelace!</h2>
                  <p style="margin-bottom: 20px;">Your prayer request has been approved and is now active in our prayer community.</p>
                  
                  <div style="background: #ecfdf5; border-left: 4px solid #10b981; padding: 15px; border-radius: 6px; margin: 20px 0;">
                    <p style="margin: 0 0 10px 0; color: #065f46; font-size: 14px;"><strong>Your Prayer Request:</strong></p>
                    <p style="margin: 0 0 5px 0; color: #065f46; font-weight: 600; font-size: 18px;">Sunday healing</p>
                    <p style="margin: 0 0 10px 0; color: #047857; font-size: 14px;"><strong>Prayer for:</strong> Ada</p>
                    <div style="color: #047857;"><p>Please <strong>pray</strong></p>
      </div>
                  </div>
                  
                  <div style="background: #f0f9ff; border: 1px solid #bae6fd; border-radius: 6px; padding: 15px; margin: 20px 0;">
                    <p style="margin: 0; color: #0c4a6e; font-size: 14px;">
                      <strong>What happens next?</strong><br>
                      • Your prayer is now visible to our community<br>
                      • People can pray for this request and post updates<br>
                      • You'll receive email notifications when updates are posted<br>
                      • You can visit the app anytime to see the latest
                    </p>
                  </div>

                  <p style="margin-top: 20px; font-size: 14px; color: #6b7280;">Thank you for sharing this prayer need with our community. We are honored to pray alongside you!</p>
                  
                  <div style="margin-top: 30px; text-align: center;">
                    <a href="https://prayer.example.com/" style="background: #10b981; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; display: inline-block; font-weight: 600;">View Your Prayer</a>
                  </div>
                </div>
                <div style="margin-top: 20px; text-align: center; color: #6b7280; font-size: 14px;">
                  <p>You're receiving this because you submitted a prayer request to our prayer app.</p>
                </div>
              </body>
            </html>
          "
    `);
  });

  it('renders requester approval template subject and HTML from separate text and html variables', () => {
    const pair = requesterApprovalTemplateVariables(requester, BASE);
    expect(pair.textVariables).toEqual({
      prayerTitle: 'Sunday healing',
      prayerFor: 'Ada',
      prayerDescription: 'Please pray',
      appLink: `${BASE}/`,
    });
    expect(pair.htmlVariables.prayerTitle).toBe('Sunday healing');
    expect(pair.htmlVariables.prayerFor).toBe('Ada');
    expect(pair.htmlVariables.appLink).toBe(`${BASE}/`);
    expect(pair.htmlVariables.prayerDescription).not.toBe(pair.textVariables.prayerDescription);
    expect(pair.htmlVariables.prayerDescription).toMatchInlineSnapshot(`
      "<p>Please <strong>pray</strong></p>
      "
    `);

    expect(
      applyEmailTemplateVariables(
        'Your Prayer Request Has Been Approved: {{prayerTitle}}',
        pair.textVariables
      )
    ).toBe('Your Prayer Request Has Been Approved: Sunday healing');
    expect(
      applyEmailTemplateVariables('For: {{prayerFor}}\n\n{{prayerDescription}}', pair.textVariables)
    ).toBe('For: Ada\n\nPlease pray');
    expect(
      applyEmailTemplateVariables(
        '<p>{{prayerDescription}}</p><a href="{{appLink}}">{{prayerFor}}</a>',
        pair.htmlVariables
      )
    ).toMatchInlineSnapshot(`
      "<p><p>Please <strong>pray</strong></p>
      </p><a href="https://prayer.example.com/">Ada</a>"
    `);
  });

  it('pins denied prayer fallback subject, text, recipient, and HTML', () => {
    const mail = deniedPrayerFallbackMail(deniedPrayer, BASE);
    expect(mail.to).toEqual(['ada@example.com']);
    expect(mail.subject).toBe('Prayer Request Not Approved: Sunday healing');
    expect(mail.textBody).toBe(
      'Unfortunately, your prayer request could not be approved at this time.\n\nTitle: Sunday healing\nRequested by: Ada Lovelace\n\nReason: Needs more detail\n\nIf you have questions, please contact the administrator.'
    );
    expect(mail.htmlBody).toMatchInlineSnapshot(`
      "
            <!DOCTYPE html>
            <html>
              <head>
                <meta charset="utf-8">
                <meta name="viewport" content="width=device-width, initial-scale=1.0">
                <title>Prayer Request Not Approved</title>
              </head>
              <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
                <div style="background: linear-gradient(to right, #ef4444, #dc2626); padding: 20px; border-radius: 8px 8px 0 0;">
                  <h1 style="color: white; margin: 0; font-size: 24px;">📋 Prayer Request Status</h1>
                </div>
                <div style="background: #f9fafb; padding: 20px; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 8px 8px;">
                  <h2 style="color: #1f2937; margin-top: 0;">Sunday healing</h2>
                  <p style="margin-bottom: 15px;">Thank you for submitting your prayer request. After careful review, we are unable to approve this request at this time.</p>
                  <div style="background: #fef2f2; border-left: 4px solid #ef4444; padding: 15px; border-radius: 6px; margin: 20px 0;">
                    <p style="margin: 0; color: #991b1b;"><strong>Reason:</strong></p>
                    <p style="margin: 10px 0 0 0; color: #991b1b;">Needs more detail</p>
                  </div>
                  <p style="margin-top: 20px;"><strong>Your Submission:</strong></p>
                  <div style="background: white; padding: 15px; border-radius: 6px; border: 1px solid #e5e7eb;"><p>Please <strong>pray</strong></p>
      </div>
                  <p style="margin-top: 20px; font-size: 14px; color: #6b7280;">If you have questions or would like to discuss this decision, please feel free to contact the administrator.</p>
                  <div style="margin-top: 30px; text-align: center;">
                    <a href="https://prayer.example.com/" style="background: #6b7280; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; display: inline-block; font-weight: 600;">Visit Prayer App</a>
                  </div>
                </div>
                <div style="margin-top: 20px; text-align: center; color: #6b7280; font-size: 14px;">
                  <p>This is an automated notification from your prayer app.</p>
                </div>
              </body>
            </html>
          "
    `);

    const pair = deniedPrayerTemplateVariables(deniedPrayer, BASE);
    expect(pair.textVariables).toEqual({
      prayerTitle: 'Sunday healing',
      prayerDescription: 'Please pray',
      denialReason: 'Needs more detail',
      appLink: `${BASE}/`,
    });
    expect(
      applyEmailTemplateVariables('Denied {{prayerTitle}}: {{denialReason}}', pair.textVariables)
    ).toBe('Denied Sunday healing: Needs more detail');
    expect(
      applyEmailTemplateVariables('<div>{{prayerDescription}}</div>', pair.htmlVariables)
    ).toMatchInlineSnapshot(`
      "<div><p>Please <strong>pray</strong></p>
      </div>"
    `);
  });

  it('pins denied update fallback subject, text, recipient, and HTML', () => {
    const mail = deniedUpdateFallbackMail(deniedUpdate, BASE);
    expect(mail.to).toEqual(['grace@example.com']);
    expect(mail.subject).toBe('Prayer Update Not Approved: Sunday healing');
    expect(mail.textBody).toBe(
      'Unfortunately, your update for "Sunday healing" could not be approved at this time.\n\nUpdate by: Grace\n\nReason: Off topic\n\nIf you have questions, please contact the administrator.'
    );
    expect(mail.htmlBody).toMatchInlineSnapshot(`
      "
            <!DOCTYPE html>
            <html>
              <head>
                <meta charset="utf-8">
                <meta name="viewport" content="width=device-width, initial-scale=1.0">
                <title>Prayer Update Not Approved</title>
              </head>
              <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
                <div style="background: linear-gradient(to right, #ef4444, #dc2626); padding: 20px; border-radius: 8px 8px 0 0;">
                  <h1 style="color: white; margin: 0; font-size: 24px;">💬 Update Status</h1>
                </div>
                <div style="background: #f9fafb; padding: 20px; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 8px 8px;">
                  <h2 style="color: #1f2937; margin-top: 0;">Update for: Sunday healing</h2>
                  <p style="margin-bottom: 15px;">Thank you for submitting an update. After careful review, we are unable to approve this update at this time.</p>
                  <div style="background: #fef2f2; border-left: 4px solid #ef4444; padding: 15px; border-radius: 6px; margin: 20px 0;">
                    <p style="margin: 0; color: #991b1b;"><strong>Reason:</strong></p>
                    <p style="margin: 10px 0 0 0; color: #991b1b;">Off topic</p>
                  </div>
                  <p style="margin-top: 20px;"><strong>Your Update:</strong></p>
                  <div style="background: white; padding: 15px; border-radius: 6px; border: 1px solid #e5e7eb;"><p>Now <strong>better</strong></p>
      </div>
                  <p style="margin-top: 20px; font-size: 14px; color: #6b7280;">If you have questions or would like to discuss this decision, please feel free to contact the administrator.</p>
                  <div style="margin-top: 30px; text-align: center;">
                    <a href="https://prayer.example.com/" style="background: #6b7280; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; display: inline-block; font-weight: 600;">Visit Prayer App</a>
                  </div>
                </div>
                <div style="margin-top: 20px; text-align: center; color: #6b7280; font-size: 14px;">
                  <p>This is an automated notification from your prayer app.</p>
                </div>
              </body>
            </html>
          "
    `);

    const pair = deniedUpdateTemplateVariables(deniedUpdate, BASE);
    expect(pair.textVariables.updateContent).toBe('Now better');
    expect(pair.textVariables.denialReason).toBe('Off topic');
    expect(pair.htmlVariables.updateContent).toMatchInlineSnapshot(`
      "<p>Now <strong>better</strong></p>
      "
    `);
    expect(
      applyEmailTemplateVariables('{{prayerTitle}} — {{updateContent}}', pair.textVariables)
    ).toBe('Sunday healing — Now better');
  });

  it('pins update-author approval fallback subject, text, recipient, and HTML', () => {
    const mail = updateAuthorApprovalFallbackMail(authorApproval, BASE);
    expect(mail.to).toEqual(['grace@example.com']);
    expect(mail.subject).toBe('Your Update Has Been Approved: Sunday healing');
    expect(mail.textBody).toBe(
      'Great news! Your update for "Sunday healing" has been approved and is now live on the prayer app.\n\nUpdate: Now better\n\nThank you for keeping our community updated!'
    );
    expect(mail.htmlBody).toMatchInlineSnapshot(`
      "
            <!DOCTYPE html>
            <html>
              <head>
                <meta charset="utf-8">
                <meta name="viewport" content="width=device-width, initial-scale=1.0">
                <title>Update Approved</title>
              </head>
              <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
                <div style="background: linear-gradient(to right, #10b981, #059669); padding: 20px; border-radius: 8px 8px 0 0;">
                  <h1 style="color: white; margin: 0; font-size: 24px;">✅ Update Approved</h1>
                </div>
                <div style="background: #f9fafb; padding: 20px; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 8px 8px;">
                  <h2 style="color: #1f2937; margin-top: 0;">Update for: Sunday healing</h2>
                  <p style="margin-bottom: 15px;">Great news! Your update has been approved and is now live on the prayer app.</p>
                  <p style="margin-top: 20px;"><strong>Your Update:</strong></p>
                  <div style="background: white; padding: 15px; border-radius: 6px; border: 1px solid #e5e7eb;"><p>Now <strong>better</strong></p>
      </div>
                  <p style="margin-top: 20px; font-size: 14px; color: #6b7280;">Thank you for keeping our community updated on this prayer!</p>
                  <div style="margin-top: 30px; text-align: center;">
                    <a href="https://prayer.example.com/" style="background: #10b981; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; display: inline-block; font-weight: 600;">Visit Prayer App</a>
                  </div>
                </div>
                <div style="margin-top: 20px; text-align: center; color: #6b7280; font-size: 14px;">
                  <p>This is an automated notification from your prayer app.</p>
                </div>
              </body>
            </html>
          "
    `);

    const pair = updateAuthorApprovalTemplateVariables(authorApproval, BASE);
    expect(pair.textVariables).toEqual({
      prayerTitle: 'Sunday healing',
      updateContent: 'Now better',
      author: 'Grace',
      appLink: `${BASE}/`,
    });
    expect(pair.htmlVariables.author).toBe('Grace');
    expect(pair.htmlVariables.updateContent).not.toBe('Now better');
  });
});
