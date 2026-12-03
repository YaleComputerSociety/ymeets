import { getFunctions, httpsCallable } from 'firebase/functions';

// Emails are built and sent by Cloud Functions (functions/src/index.ts). The server checks who
// is asking, looks up recipients itself and rate-limits, so the browser never sends raw email.

interface EmailResult {
  sent: number;
  reason?: string;
}

/** Emails the event's creator that someone responded, if they turned notifications on. */
export async function notifyAdminOfNewResponse(
  adminAccountId: string,
  currentUserAccountId: string,
  participantName: string,
  eventId: string
): Promise<void> {
  // Don't email the admin when they save their own availability
  // Lite events have no admin to notify
  if (!adminAccountId || adminAccountId === currentUserAccountId) {
    return;
  }

  try {
    const notify = httpsCallable<
      { eventId: string; participantName: string },
      EmailResult
    >(getFunctions(), 'notifyAdminOfResponse');
    await notify({ eventId, participantName });
  } catch (error) {
    console.error('Failed to send availability notification email:', error);
  }
}

/** Emails the event's creator that the signed-in user asked to be added to the calendar invite. */
export async function notifyAdminOfInviteRequest(
  adminAccountId: string,
  eventId: string
): Promise<void> {
  // Lite events have no admin to notify
  if (!adminAccountId) {
    return;
  }

  try {
    const notify = httpsCallable<{ eventId: string }, EmailResult>(
      getFunctions(),
      'notifyAdminOfInviteRequest'
    );
    await notify({ eventId });
  } catch (error) {
    console.error('Failed to send invite request email:', error);
  }
}

/**
 * Emails invitations to an event. Only the event's creator can send them.
 * @returns how many invitations were sent
 */
export async function sendInvitationEmails(
  eventId: string,
  emails: string[]
): Promise<number> {
  const sendInvites = httpsCallable<
    { eventId: string; emails: string[] },
    EmailResult
  >(getFunctions(), 'sendEventInvites');
  const result = await sendInvites({ eventId, emails });
  return result.data.sent;
}
