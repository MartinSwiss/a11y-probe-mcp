/** The only fields this worker logs. No URLs, page content, or IP addresses. The only request header stored is the User-Agent. */
export interface PaymentLog {
  timestamp: string;
  tool: string;
  price: number;
  tx: string;
  payer: string;
  domainHash: string;
  /** Caller User-Agent, truncated and stripped of control characters, or null when the header is absent. */
  ua: string | null;
}

const ALLOWED = new Set(["timestamp", "tool", "price", "tx", "payer", "domainHash", "ua"]);

/** Logged User-Agent length. Longer values are cut, not rejected. */
const MAX_USER_AGENT_LENGTH = 200;

/** C0 controls (including tab and newline), DEL, and C1 controls. */
const CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F]/g;

/**
 * User-Agent for the payment log.
 * A missing header is null. Control characters are removed, then the value is cut to 200 characters.
 */
export function callerUserAgent(request: Request): string | null {
  return sanitizeUserAgent(request.headers.get("user-agent"));
}

function sanitizeUserAgent(value: string | null): string | null {
  if (value == null) return null;
  return value.replace(CONTROL_CHARS, "").slice(0, MAX_USER_AGENT_LENGTH);
}

export function logPayment(entry: PaymentLog): void {
  const safe: Record<string, string | number | null> = {};
  for (const key of ALLOWED) {
    if (key === "ua") {
      safe.ua = sanitizeUserAgent(typeof entry.ua === "string" ? entry.ua : null);
      continue;
    }
    const value = entry[key as keyof PaymentLog];
    if (typeof value === "string" || typeof value === "number") safe[key] = value;
  }
  console.log(JSON.stringify(safe));
}
