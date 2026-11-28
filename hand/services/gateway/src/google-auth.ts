import { OAuth2Client } from "google-auth-library";
import { config } from "./config.js";

const client = new OAuth2Client(config.googleClientId);

const ALLOWED_EMAIL_DOMAINS = new Set(
  config.googleAllowedDomains.map((d) => d.toLowerCase()),
);

export type GoogleIdentity = {
  email: string;
  name: string | undefined;
  sub: string;
  hd: string | undefined;
};

export function isAllowedWorkspaceEmail(email: string): boolean {
  if (ALLOWED_EMAIL_DOMAINS.size === 0) return true;
  const at = email.lastIndexOf("@");
  if (at < 0) return false;
  return ALLOWED_EMAIL_DOMAINS.has(email.slice(at + 1).toLowerCase());
}

/** Verify a Google Identity Services ID token; enforce Workspace email domains. */
export async function verifyGoogleIdToken(idToken: string): Promise<GoogleIdentity> {
  if (!config.googleClientId) {
    throw Object.assign(new Error("Google sign-in is not configured"), {
      code: "google_not_configured",
      status: 503,
    });
  }

  let payload;
  try {
    const ticket = await client.verifyIdToken({
      idToken,
      audience: config.googleClientId,
    });
    payload = ticket.getPayload();
  } catch {
    throw Object.assign(new Error("Invalid Google credential"), {
      code: "invalid_google_token",
      status: 401,
    });
  }

  if (!payload?.email || !payload.email_verified) {
    throw Object.assign(new Error("Google account email is not verified"), {
      code: "email_unverified",
      status: 403,
    });
  }

  const email = payload.email.trim().toLowerCase();
  if (!isAllowedWorkspaceEmail(email)) {
    throw Object.assign(
      new Error(`Only ${[...ALLOWED_EMAIL_DOMAINS].join(" / ")} Google accounts can sign in`),
      { code: "domain_not_allowed", status: 403 },
    );
  }

  // Prefer hosted-domain claim when present (Workspace accounts).
  if (
    ALLOWED_EMAIL_DOMAINS.size > 0
    && payload.hd
    && !ALLOWED_EMAIL_DOMAINS.has(payload.hd.toLowerCase())
  ) {
    throw Object.assign(
      new Error(`Workspace domain ${payload.hd} is not allowed`),
      { code: "hd_not_allowed", status: 403 },
    );
  }

  return {
    email,
    name: payload.name,
    sub: payload.sub,
    hd: payload.hd,
  };
}
