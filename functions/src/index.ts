import {
  onCall,
  HttpsError,
  CallableRequest,
} from "firebase-functions/v2/https";
import { defineSecret } from "firebase-functions/params";
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { Resend } from "resend";
import { getMyYalemoji as lookUpMyYalemoji } from "./yalemoji";
import {
  availabilityUpdatedEmail,
  availabilityUpdatedSubject,
} from "./templates/availabilityUpdated";
import {
  invitationEmailHtml,
  invitationEmailSubject,
} from "./templates/invitation";
import {
  inviteRequestedEmail,
  inviteRequestedSubject,
} from "./templates/inviteRequested";

initializeApp();
const db = getFirestore();

const resendApiKey = defineSecret("RESEND_API_KEY");

// Server-only keys for the Yalemoji avatar integration. Bound secrets are
// exposed to the function as process.env.YALEMOJI_API_KEY / YALIES_API_KEY;
// they never reach the browser. YALEMOJI_API_URL / YALIES_API_URL are
// optional plain env vars (defaults: https://www.yalemoji.com, https://api.yalies.io).
const yalemojiApiKey = defineSecret("YALEMOJI_API_KEY");
const yaliesApiKey = defineSecret("YALIES_API_KEY");

/**
 * The signed-in person's Yalemoji: `{ uid, netid, yalemoji }`, where
 * `yalemoji` is `{ version, png_url, svg_url, background_url }` or null.
 * The NetID comes from the verified ID token's email, never from the client.
 * Responds `unavailable` when Yalemoji or Yalies can't answer, so the client
 * keeps its last known avatar instead of offering "Make your Yalemoji".
 */
export const getMyYalemoji = onCall(
  { secrets: [yalemojiApiKey, yaliesApiKey] },
  async (request: CallableRequest<unknown>) => {
    const auth = request.auth;
    if (!auth || auth.token.firebase?.sign_in_provider === "anonymous") {
      throw new HttpsError("unauthenticated", "Sign in to see your Yalemoji");
    }
    const result = await lookUpMyYalemoji({
      email: auth.token.email,
      email_verified: auth.token.email_verified,
    });
    if (result === undefined) {
      throw new HttpsError("unavailable", "Yalemoji lookup unavailable");
    }
    return { uid: auth.uid, ...result };
  },
);

// The emulator never sends real email; it logs what it would have sent.
const IS_EMULATOR = process.env.FUNCTIONS_EMULATOR === "true";

const SITE_URL = "https://ymeets.com";
const FROM = "ymeets <alerts@updates.ymeets.com>";

// Abuse limits
const MAX_INVITES_PER_CALL = 100; // Resend batch limit
const MAX_INVITES_PER_EVENT_PER_DAY = 200;
// Stops one account spamming through many events
const MAX_INVITES_PER_SENDER_PER_DAY = 300;
const MAX_NOTIFICATIONS_PER_EVENT_PER_DAY = 100;
const NOTIFY_COOLDOWN_MS = 10 * 60 * 1000; // per participant, per event

// Event codes are 6 uppercase alphanumerics (generateUniqueEventKey)
const EVENT_ID_PATTERN = /^[A-Z0-9]{6}$/;
const EMAIL_PATTERN = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;

// Server-only collection: no client rule matches it, so clients can't read or write it
const LIMITS_COLLECTION = "_emailLimits";

interface NotifyAdminData {
  eventId: string;
  /** Guest's participant name. Ignored for Google users (their row is keyed by uid). */
  participantName?: string;
}

interface SendInvitesData {
  eventId: string;
  emails: string[];
}

interface EmailResult {
  sent: number;
  reason?: string;
}

interface EventDoc {
  details?: {
    name?: string;
    adminAccountId?: string;
    emailAdmin?: boolean;
    emailAdminLateRequests?: boolean;
    mode?: string;
  };
}

interface LimitsDoc {
  day?: string;
  notifyCount?: number;
  inviteCount?: number;
  lastNotified?: Record<string, number>;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function requireEventId(eventId: unknown): string {
  // Links work in any case (getEventOnPageload upper-cases), so accept lowercase codes too
  const id = typeof eventId === "string" ? eventId.toUpperCase() : "";
  if (!EVENT_ID_PATTERN.test(id)) {
    throw new HttpsError("invalid-argument", "Invalid event code.");
  }
  return id;
}

function isRealAccount(request: CallableRequest<unknown>): boolean {
  return (
    !!request.auth &&
    request.auth.token.firebase?.sign_in_provider !== "anonymous"
  );
}

async function loadEvent(eventId: string): Promise<EventDoc> {
  const snap = await db.collection("events").doc(eventId).get();
  if (!snap.exists) {
    throw new HttpsError("not-found", "Event not found.");
  }
  return snap.data() as EventDoc;
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Sends one email per recipient in a single Resend request (all succeed or all fail). */
async function deliver(
  recipients: string[],
  subject: string,
  html: string,
  eventId: string
): Promise<void> {
  if (IS_EMULATOR) {
    console.log(`[emulator] would email ${recipients.join(", ")}: ${subject}`);
    return;
  }

  // Keeps every email for an event in one thread
  const threadId = `<event-${eventId}-avail-updated-id>`;
  const resend = new Resend(resendApiKey.value());
  const { error } = await resend.batch.send(
    recipients.map((to) => ({
      from: FROM,
      to,
      subject,
      html,
      headers: { "In-Reply-To": threadId, "References": threadId },
    }))
  );
  if (error) {
    console.error("Resend error:", error);
    throw new HttpsError("internal", "Failed to send email.");
  }
}

/**
 * Rate limit for emails to an event's admin: one per sender key per cooldown, and a daily cap
 * per event. Returns false when the email should be skipped.
 */
async function claimAdminNotification(eventId: string, senderKey: string): Promise<boolean> {
  const limitsRef = db.collection(LIMITS_COLLECTION).doc(eventId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(limitsRef);
    const limits = (snap.data() ?? {}) as LimitsDoc;
    const sameDay = limits.day === today();
    const notifyCount = sameDay ? limits.notifyCount ?? 0 : 0;
    const lastNotified = limits.lastNotified ?? {};
    const now = Date.now();

    if (now - (lastNotified[senderKey] ?? 0) < NOTIFY_COOLDOWN_MS) return false;
    if (notifyCount >= MAX_NOTIFICATIONS_PER_EVENT_PER_DAY) return false;

    tx.set(limitsRef, {
      day: today(),
      notifyCount: notifyCount + 1,
      inviteCount: sameDay ? limits.inviteCount ?? 0 : 0,
      lastNotified: { ...lastNotified, [senderKey]: now },
    });
    return true;
  });
}

/**
 * Emails the event's admin when someone saves their availability, if the admin turned
 * notifications on. The server looks up the admin's address; callers never see it.
 */
export const notifyAdminOfResponse = onCall<NotifyAdminData>(
  { secrets: [resendApiKey] },
  async (request): Promise<EmailResult> => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Sign in to respond.");
    }
    const eventId = requireEventId(request.data?.eventId);
    const event = await loadEvent(eventId);
    const details = event.details ?? {};
    const adminId = details.adminAccountId ?? "";

    if (details.mode === "lite" || !adminId || details.emailAdmin !== true) {
      return { sent: 0, reason: "notifications-off" };
    }
    if (adminId === request.auth.uid) {
      return { sent: 0, reason: "admin-self" };
    }

    // The caller must actually have responded to this event
    const participants = db
      .collection("events")
      .doc(eventId)
      .collection("participants");
    let participantKey: string;
    if (isRealAccount(request)) {
      participantKey = request.auth.uid;
    } else {
      const name = request.data?.participantName;
      if (typeof name !== "string" || !name || name.length > 100 || name.includes("/")) {
        throw new HttpsError("invalid-argument", "Missing participant name.");
      }
      participantKey = name;
    }
    const row = await participants.doc(participantKey).get();
    if (!row.exists) {
      throw new HttpsError("failed-precondition", "No response found for this event.");
    }
    if (!isRealAccount(request) && row.get("accountId") !== "") {
      throw new HttpsError("permission-denied", "That response belongs to an account.");
    }
    const participantName = String(row.get("name") || "Someone");

    if (!(await claimAdminNotification(eventId, participantKey))) {
      return { sent: 0, reason: "rate-limited" };
    }
    const adminEmail = (await getAuth().getUser(adminId)).email;
    if (!adminEmail) {
      return { sent: 0, reason: "admin-has-no-email" };
    }

    const eventTitle = details.name ?? "your event";
    const eventUrl = `${SITE_URL}/dashboard/${eventId}`;
    await deliver(
      [adminEmail],
      availabilityUpdatedSubject({ participantName, eventTitle, eventUrl }),
      availabilityUpdatedEmail({
        participantName: escapeHtml(participantName),
        eventTitle: escapeHtml(eventTitle),
        eventUrl,
      }),
      eventId
    );
    return { sent: 1 };
  }
);

/**
 * Emails the event's admin when a Google user asks to be added to the scheduled meeting's
 * calendar invite. On unless the admin turned late-request emails off.
 */
export const notifyAdminOfInviteRequest = onCall<{ eventId: string }>(
  { secrets: [resendApiKey] },
  async (request): Promise<EmailResult> => {
    if (!request.auth || !isRealAccount(request)) {
      throw new HttpsError("unauthenticated", "Sign in with Google to ask for an invite.");
    }
    const uid = request.auth.uid;
    const eventId = requireEventId(request.data?.eventId);
    const details = (await loadEvent(eventId)).details ?? {};
    const adminId = details.adminAccountId ?? "";

    if (details.mode === "lite" || !adminId || details.emailAdminLateRequests === false) {
      return { sent: 0, reason: "notifications-off" };
    }
    if (adminId === uid) {
      return { sent: 0, reason: "admin-self" };
    }

    // The caller must actually have asked (requestInvite sets this on their own row)
    const row = await db
      .collection("events").doc(eventId)
      .collection("participants").doc(uid)
      .get();
    if (!row.exists || !row.get("inviteRequestedAt")) {
      throw new HttpsError("failed-precondition", "No invite request found for this event.");
    }

    if (!(await claimAdminNotification(eventId, `invite:${uid}`))) {
      return { sent: 0, reason: "rate-limited" };
    }
    const adminEmail = (await getAuth().getUser(adminId)).email;
    if (!adminEmail) {
      return { sent: 0, reason: "admin-has-no-email" };
    }

    // The template escapes these itself. The email comes from the verified sign-in.
    const data = {
      participantName: String(row.get("name") || request.auth.token.name || "Someone"),
      participantEmail: String(request.auth.token.email || ""),
      eventTitle: details.name ?? "your event",
      eventUrl: `${SITE_URL}/dashboard/${eventId}`,
    };
    await deliver([adminEmail], inviteRequestedSubject(data), inviteRequestedEmail(data), eventId);
    return { sent: 1 };
  }
);

/** Lets an event's admin email invitations to that event. */
export const sendEventInvites = onCall<SendInvitesData>(
  { secrets: [resendApiKey] },
  async (request): Promise<EmailResult> => {
    if (!request.auth || !isRealAccount(request)) {
      throw new HttpsError("unauthenticated", "Sign in with Google to send invites.");
    }
    const eventId = requireEventId(request.data?.eventId);

    const rawEmails = request.data?.emails;
    if (!Array.isArray(rawEmails) || rawEmails.length === 0) {
      throw new HttpsError("invalid-argument", "No recipients.");
    }
    const emails = [
      ...new Set(
        rawEmails.map((e) => (typeof e === "string" ? e.trim().toLowerCase() : ""))
      ),
    ];
    if (emails.length > MAX_INVITES_PER_CALL) {
      throw new HttpsError(
        "invalid-argument",
        `You can invite up to ${MAX_INVITES_PER_CALL} people at a time.`
      );
    }
    if (emails.some((e) => e.length > 254 || !EMAIL_PATTERN.test(e))) {
      throw new HttpsError("invalid-argument", "One of the email addresses is invalid.");
    }

    const event = await loadEvent(eventId);
    const details = event.details ?? {};
    if (!details.adminAccountId || details.adminAccountId !== request.auth.uid) {
      throw new HttpsError("permission-denied", "Only the event's creator can send invites.");
    }

    const limitsRef = db.collection(LIMITS_COLLECTION).doc(eventId);
    const senderRef = db.collection(LIMITS_COLLECTION).doc(`sender_${request.auth.uid}`);
    const blocked = await db.runTransaction(async (tx) => {
      const [snap, senderSnap] = await Promise.all([tx.get(limitsRef), tx.get(senderRef)]);
      const limits = (snap.data() ?? {}) as LimitsDoc;
      const sameDay = limits.day === today();
      const inviteCount = sameDay ? limits.inviteCount ?? 0 : 0;
      const sender = (senderSnap.data() ?? {}) as LimitsDoc;
      const senderCount = sender.day === today() ? sender.inviteCount ?? 0 : 0;

      if (inviteCount + emails.length > MAX_INVITES_PER_EVENT_PER_DAY) {
        return "This event has reached today's invite limit. Try again tomorrow.";
      }
      if (senderCount + emails.length > MAX_INVITES_PER_SENDER_PER_DAY) {
        return "You've reached today's invite limit. Try again tomorrow.";
      }

      tx.set(limitsRef, {
        day: today(),
        notifyCount: sameDay ? limits.notifyCount ?? 0 : 0,
        inviteCount: inviteCount + emails.length,
        lastNotified: limits.lastNotified ?? {},
      });
      tx.set(senderRef, { day: today(), inviteCount: senderCount + emails.length });
      return null;
    });
    if (blocked) {
      throw new HttpsError("resource-exhausted", blocked);
    }

    // Sender name comes from the verified sign-in, not from the caller
    const senderName = String(request.auth.token.name || "Someone");
    const eventTitle = details.name ?? "an event";
    const subject = invitationEmailSubject({ eventCode: eventId, eventTitle, senderName });
    const html = invitationEmailHtml({
      eventCode: eventId,
      eventTitle: escapeHtml(eventTitle),
      senderName: escapeHtml(senderName),
    });

    await deliver(emails, subject, html, eventId);
    return { sent: emails.length };
  }
);
