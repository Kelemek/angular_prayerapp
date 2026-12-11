import { describe, expect, it } from 'vitest';
import type {
  ApprovedPrayerPayload,
  ApprovedUpdatePayload,
  VerseMemorizationPrayerPayload,
} from '../app/lib/email-notification-types';
import {
  approvedPrayerQueue,
  approvedUpdateQueue,
  verseMemorizationQueue,
} from './email-notification-queue-payload';

const BASE = 'https://prayer.example.com';

const prayer: ApprovedPrayerPayload = {
  title: 'Sunday healing',
  description: 'Please **pray**',
  requester: 'Ada Lovelace',
  prayerFor: 'Ada',
  status: 'current',
};

describe('email-notification-queue-payload', () => {
  it('pins the current-prayer subscriber queue', () => {
    const queued = approvedPrayerQueue(prayer, BASE);
    expect(queued.templateKey).toBe('approved_prayer');
    expect(queued.variables.prayerTitle).toBe('Sunday healing');
    expect(queued.variables.prayerFor).toBe('Ada');
    expect(queued.variables.requesterName).toBe('Ada Lovelace');
    expect(queued.variables.prayerDescription).toBe('Please **pray**');
    expect(queued.variables.status).toBe('current');
    expect(queued.variables.appLink).toBe(`${BASE}/?filter=current`);
    expect(queued.variables.prayerDescriptionText).toBe('Please pray');
    expect(queued.variables.prayerDescriptionHtml).toBe('<p>Please <strong>pray</strong></p>\n');
  });

  it('pins answered prayers onto the answered template and filter', () => {
    const queued = approvedPrayerQueue({ ...prayer, status: 'answered' }, `${BASE}/`);
    expect(queued.templateKey).toBe('prayer_answered');
    expect(queued.variables.status).toBe('answered');
    expect(queued.variables.appLink).toBe(`${BASE}/?filter=answered`);
  });

  it('keeps a non-exact answered status on the approval template', () => {
    const queued = approvedPrayerQueue({ ...prayer, status: 'Answered' }, BASE);
    expect(queued.templateKey).toBe('approved_prayer');
    expect(queued.variables.appLink).toBe(`${BASE}/?filter=current`);
  });

  it('pins the approved-update subscriber queue', () => {
    const payload: ApprovedUpdatePayload = {
      prayerTitle: 'Sunday healing',
      prayerDescription: 'Original need',
      content: 'Now **better**',
      author: 'Grace',
      prayerStatus: 'current',
    };
    const queued = approvedUpdateQueue(payload, BASE);
    expect(queued.templateKey).toBe('approved_update');
    expect(queued.variables).toMatchObject({
      prayerTitle: 'Sunday healing',
      prayerDescription: 'Original need',
      prayerDescriptionText: 'Original need',
      authorName: 'Grace',
      updateContent: 'Now **better**',
      updateContentText: 'Now better',
      prayerStatus: 'current',
      appLink: `${BASE}/?filter=current`,
    });
    expect(queued.variables.updateContentHtml).toBe('<p>Now <strong>better</strong></p>\n');
    expect(queued.variables.prayerDescriptionHtml).toBe('<p>Original need</p>\n');
  });

  it('uses prayer_answered when the update is marked answered', () => {
    const payload: ApprovedUpdatePayload = {
      prayerTitle: 'Sunday healing',
      prayerDescription: 'Original need',
      content: 'Answered',
      author: 'Grace',
      prayerStatus: 'answered',
      markedAsAnswered: true,
    };
    const queued = approvedUpdateQueue(payload, BASE);
    expect(queued.templateKey).toBe('prayer_answered');
    expect(queued.variables.prayerStatus).toBe('answered');
    expect(queued.variables.appLink).toBe(`${BASE}/?filter=answered`);
  });

  it('fills a missing prayer status in the variable and still links to current', () => {
    const payload = {
      prayerTitle: 'Sunday healing',
      prayerDescription: 'Original need',
      content: 'Note',
      author: 'Grace',
      prayerStatus: undefined,
    } as unknown as ApprovedUpdatePayload;
    const queued = approvedUpdateQueue(payload, BASE);
    expect(queued.variables.prayerStatus).toBe('current');
    expect(queued.variables.appLink).toBe(`${BASE}/?filter=current`);
  });

  it('pins verse memorization links, text, and the admin message block', () => {
    const payload: VerseMemorizationPrayerPayload = {
      prayerId: 'prayer-9',
      verseReference: 'John 3:16',
      verseTranslation: 'ESV',
      verseText: 'For God **so** loved',
      adminMessage: '  Please **join** us  ',
    };
    const queued = verseMemorizationQueue(payload, BASE);
    expect(queued.templateKey).toBe('verse_memorization_prayer');
    expect(queued.variables.verseReference).toBe('John 3:16');
    expect(queued.variables.verseTextText).toBe('For God so loved');
    expect(queued.variables.memorizeAppLink).toBe(
      `${BASE}/?filter=memorize&verseRef=John+3%3A16&verseTranslation=ESV`
    );
    expect(queued.variables.viewPrayerAppLink).toBe(
      `${BASE}/?filter=current&prayerId=prayer-9`
    );
    expect(queued.variables.verseTextHtml).toBe('<p>For God <strong>so</strong> loved</p>\n');
    expect(queued.variables.adminMessageBlock).toBe(
      '<div style="background-color:#ffffff;padding:15px;border-radius:6px;border-left:4px solid #C9A961;margin-bottom:16px;"><p>Please <strong>join</strong> us</p>\n</div>'
    );
  });

  it('omits the admin message block when the note is blank', () => {
    const payload: VerseMemorizationPrayerPayload = {
      prayerId: 'prayer-9',
      verseReference: 'John 3:16',
      verseTranslation: 'ESV',
      verseText: 'For God so loved',
      adminMessage: '   ',
    };
    expect(verseMemorizationQueue(payload, BASE).variables.adminMessageBlock).toBe('');
    expect(
      verseMemorizationQueue({ ...payload, adminMessage: null }, BASE).variables
        .adminMessageBlock
    ).toBe('');
  });
});
