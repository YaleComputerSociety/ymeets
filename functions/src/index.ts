import {
  onCall,
  HttpsError,
  CallableRequest,
} from "firebase-functions/v2/https";
import { defineSecret } from "firebase-functions/params";
import { Resend } from "resend";
import { getMyYalemoji as lookUpMyYalemoji } from "./yalemoji";

// Define the secret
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

// Define the type for your email data
interface EmailData {
  to: string;
  subject: string;
  html: string;
  headers?: Record<string, string>;
}

// Export the function
export const sendEmail = onCall<EmailData>(
  { secrets: [resendApiKey] },
  async (request: CallableRequest<EmailData>) => {
    // Optional: Check if user is authenticated
    // if (!request.auth) {
    //   throw new HttpsError(
    //     "unauthenticated",
    //     "User must be authenticated to send emails"
    //   );
    // }

    // Get data from the request
    const { to, subject, html, headers } = request.data;

    // Validate inputs
    if (!to || !subject || !html) {
      throw new HttpsError(
        "invalid-argument",
        "Missing required fields: to, subject, html",
      );
    }

    // Initialize Resend with the API key
    const resend = new Resend(resendApiKey.value());

    try {
      // Send the email
      const result = await resend.emails.send({
        from: "ymeets <alerts@updates.ymeets.com>",
        to: to,
        subject: subject,
        html: html,
        ...(headers && { headers }),
      });

      return {
        success: true,
        id: result.data?.id,
      };
    } catch (error) {
      console.error("Error sending email:", error);
      throw new HttpsError("internal", "Failed to send email");
    }
  },
);
