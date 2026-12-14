// Email sign-in through the Supabase project's Auth (server migration 022): sign up, sign in, password reset. Only the
// Auth user's access token is used, once, to get the game's own session (POST /api/auth/link); the page keeps no
// Supabase session. Talks to Auth's REST endpoints directly with the publishable key from config.json.

export class AuthError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

let site = "";
let key = "";

// From config.json's "rpc" {url, key}: Auth is on the same project.
export function configure(rpcUrl: string, publishableKey: string): void {
  try {
    site = new URL(rpcUrl).origin;
    key = publishableKey;
  } catch {
    site = "";
  }
}

export function available(): boolean {
  return site !== "" && key !== "";
}

// Where Auth's emails send the player back to: this page.
export function returnUrl(): string {
  return location.origin + location.pathname;
}

async function call(path: string, method: string, body: unknown, bearer = ""): Promise<Record<string, unknown>> {
  const headers: Record<string, string> = { apikey: key, "Content-Type": "application/json" };
  if (bearer) headers.Authorization = "Bearer " + bearer;
  let res: Response;
  try {
    res = await fetch(site + "/auth/v1" + path, { method, headers, body: JSON.stringify(body) });
  } catch {
    // dropped or blocked: once more, then a plain message
    await new Promise((r) => setTimeout(r, 900));
    try {
      res = await fetch(site + "/auth/v1" + path, { method, headers, body: JSON.stringify(body) });
    } catch {
      throw new AuthError("Can't reach the sign-in service. Check your internet connection and try again.", 0);
    }
  }
  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    // not JSON
  }
  if (!res.ok) throw new AuthError(friendly(data, res.status), res.status);
  return data;
}

function friendly(d: Record<string, unknown>, status: number): string {
  const code = String(d.error_code ?? d.code ?? "");
  const raw = String(d.msg ?? d.error_description ?? d.message ?? d.error ?? "");
  if (code === "invalid_credentials" || /invalid login/i.test(raw)) return "Wrong email or password.";
  if (code === "user_already_exists" || /already registered/i.test(raw)) return "That email already has an account.";
  if (code === "weak_password" || /password should/i.test(raw)) {
    const why = ((d.weak_password as { reasons?: string[] } | undefined)?.reasons ?? []).join(" ");
    if (/characters/.test(why) || /contain/i.test(raw)) return "Use upper and lower case letters, a digit and a symbol in your password.";
    return "Choose a longer password (at least 8 characters).";
  }
  if (code === "email_address_invalid" || /invalid.*email|email.*invalid/i.test(raw)) return "That doesn't look like an email address.";
  if (code === "email_not_confirmed" || /not confirmed/i.test(raw)) return "Confirm your email first: open the link we sent you.";
  if (status === 429 || /rate limit/i.test(raw)) return "Too many emails sent just now. Try again in a while.";
  return raw || `sign-in failed (${status})`;
}

// A new Auth user. The access token, or "" when the project wants the email confirmed first (a link is sent).
export async function signUp(email: string, password: string): Promise<string> {
  const d = await call(`/signup?redirect_to=${encodeURIComponent(returnUrl())}`, "POST", { email, password });
  return typeof d.access_token === "string" ? d.access_token : "";
}

export async function signIn(email: string, password: string): Promise<string> {
  const d = await call("/token?grant_type=password", "POST", { email, password });
  if (typeof d.access_token !== "string") throw new AuthError("sign-in failed", 500);
  return d.access_token;
}

// Sends a password-reset link that comes back to this page.
export async function sendReset(email: string): Promise<void> {
  await call(`/recover?redirect_to=${encodeURIComponent(returnUrl())}`, "POST", { email });
}

export async function setPassword(accessToken: string, password: string): Promise<void> {
  await call("/user", "PUT", { password }, accessToken);
}

// A link from one of Auth's emails that brought the player back here: its access token and kind ("recovery",
// "signup", ...), taken out of the address bar. Null when the page was opened normally.
export function fromLink(): { token: string; kind: string } | null {
  const h = location.hash.startsWith("#") ? location.hash.slice(1) : "";
  if (!h.includes("access_token=") && !h.includes("error=")) return null;
  const p = new URLSearchParams(h);
  history.replaceState(null, "", location.pathname + location.search);
  if (p.get("error")) throw new AuthError(p.get("error_description") ?? "that link has expired", 400);
  return { token: p.get("access_token") ?? "", kind: p.get("type") ?? "" };
}
