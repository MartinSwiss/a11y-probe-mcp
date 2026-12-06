import type { PaymentRequirements } from "@x402/core/types";
import { payToAddress } from "./facilitator";

/**
 * Stripe Machine Payments is optional. Anything other than the exact string
 * "true" leaves the CDP x402 flow unchanged.
 *
 * Docs:
 * - https://docs.stripe.com/payments/machine
 * - https://docs.stripe.com/payments/machine/x402
 * - https://docs.stripe.com/payments/machine/mpp
 * - https://mpp.dev/protocol/challenges
 * - https://mpp.dev/payment-methods/stripe
 */
/**
 * Default card-SPT threshold. Stripe's published card minimum is 0.50 USD, but a
 * Swiss CHF account rejects that amount (`amount_too_small`, 50 Rappen). 1.00 USD
 * stays above that merchant-currency minimum. Override with STRIPE_SPT_MINIMUM_USD.
 */
export const SPT_MINIMUM_USD = 1;
/** x402 USDC recording. Left on the x402 guide's version; crypto preview access is still closed. */
const STRIPE_USDC_VERSION = "2026-05-27.preview";
/** SPT PaymentIntent version pinned by mppx (`src/stripe/internal/constants.ts`). */
const STRIPE_SPT_VERSION = "2026-07-29.preview";

export interface StripeSettings {
  enabled: boolean;
  secretKey?: string;
  depositAddress?: `0x${string}`;
  profileId?: string;
  sptMinimumUsd: number;
}

type StripeBindings = {
  STRIPE_MACHINE_PAYMENTS?: string;
  STRIPE_SECRET_KEY?: string;
  STRIPE_DEPOSIT_ADDRESS?: string;
  STRIPE_PROFILE_ID?: string;
  STRIPE_SPT_MINIMUM_USD?: string;
};

export function readStripeSettings(env: Env): StripeSettings {
  const extra = env as Env & StripeBindings;
  const enabled = extra.STRIPE_MACHINE_PAYMENTS === "true";
  const deposit = extra.STRIPE_DEPOSIT_ADDRESS ? payToAddress(extra.STRIPE_DEPOSIT_ADDRESS) : undefined;
  return {
    enabled,
    sptMinimumUsd: sptMinimumUsd(extra.STRIPE_SPT_MINIMUM_USD),
    ...(extra.STRIPE_SECRET_KEY ? { secretKey: extra.STRIPE_SECRET_KEY } : {}),
    ...(deposit ? { depositAddress: deposit } : {}),
    ...(extra.STRIPE_PROFILE_ID ? { profileId: extra.STRIPE_PROFILE_ID } : {}),
  };
}

export function sptMinimumUsd(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === "") return SPT_MINIMUM_USD;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) return SPT_MINIMUM_USD;
  return value;
}

/** Card SPTs are offered only at or above the configured USD threshold. */
export function sptAllowed(priceUsd: number, minimumUsd = SPT_MINIMUM_USD): boolean {
  return Math.round(priceUsd * 100) >= Math.round(minimumUsd * 100);
}

export function usdToCents(priceUsd: number): string {
  return String(Math.round(priceUsd * 100));
}

/**
 * Append a Base USDC exact-scheme requirement paid to the Stripe deposit
 * address. The CDP requirement stays first.
 */
export function withStripeX402Accepts(
  current: PaymentRequirements[],
  stripe: PaymentRequirements[],
  depositAddress: string,
): PaymentRequirements[] {
  const extra = stripe.filter((item) => item.payTo.toLowerCase() === depositAddress.toLowerCase());
  const already = new Set(current.map((item) => `${item.payTo.toLowerCase()}|${item.network}|${item.amount}`));
  return [...current, ...extra.filter((item) => !already.has(`${item.payTo.toLowerCase()}|${item.network}|${item.amount}`))];
}

export interface SptChallenge {
  header: string;
  id: string;
  request: Record<string, unknown>;
}

/**
 * MPP Challenge for a Stripe SPT charge. The Credential comes back in
 * Payment-Authorization. Challenge id binding follows
 * https://mpp.dev/protocol/challenges
 */
export async function stripeSptChallenge(input: {
  secretKey: string;
  profileId: string;
  priceUsd: number;
  resourceUrl: string;
  description: string;
  now: Date;
}): Promise<SptChallenge> {
  const request = {
    amount: usdToCents(input.priceUsd),
    currency: "usd",
    decimals: 2,
    description: input.description,
    methodDetails: {
      networkId: input.profileId,
      paymentMethodTypes: ["card", "link"],
    },
  };
  const encodedRequest = base64url(jcs(request));
  const expires = new Date(input.now.getTime() + 5 * 60 * 1000).toISOString();
  const realm = new URL(input.resourceUrl).host;
  const method = "stripe";
  const intent = "charge";
  const headerName = "Payment-Authorization";
  const id = await hmacId(
    input.secretKey,
    [realm, method, intent, encodedRequest, expires, "", headerName, ""].join("|"),
  );
  // Comma-separated auth-params. mppx Challenge.deserialize rejects spaces between params
  // with "Malformed auth-param." Order matches Challenge.serialize.
  const header = [
    "Payment",
    [
      authParam("id", id),
      authParam("realm", realm),
      authParam("method", method),
      authParam("intent", intent),
      authParam("request", encodedRequest),
      authParam("description", input.description),
      authParam("expires", expires),
      authParam("header", headerName),
    ].join(", "),
  ].join(" ");
  return { header, id, request };
}

export function readSptCredential(request: Request): string | null {
  const dedicated = request.headers.get("payment-authorization");
  if (dedicated) return dedicated;
  const authorization = request.headers.get("authorization");
  if (authorization?.toLowerCase().startsWith("payment ")) return authorization.slice("payment ".length).trim();
  return null;
}

export interface SptVerification {
  ok: true;
  paymentIntentId: string;
}

export interface StripeSptVerifier {
  verify(input: {
    credential: string;
    amountCents: string;
    resourceUrl: string;
    now: Date;
  }): Promise<SptVerification | { ok: false; reason: string }>;
}

/**
 * Confirm an SPT by creating a PaymentIntent.
 *
 * Stripe's seller docs pass the token as
 * `payment_method_data[shared_payment_granted_token]`. `payment_method` is a
 * PaymentMethod id, and a test-mode call with the SPT there returns
 * `resource_missing`. mppx's raw fetch path sends a top-level
 * `shared_payment_granted_token` field; this uses the documented parameter.
 *
 * https://docs.stripe.com/agentic-commerce/concepts/shared-payment-tokens
 */
export function stripeSptVerifier(secretKey: string, fetchImpl: typeof fetch = fetch): StripeSptVerifier {
  return {
    async verify(input) {
      const parsed = await parseSptCredential(input.credential, secretKey, input);
      if (!parsed.ok) return parsed;
      const body = new URLSearchParams({
        amount: input.amountCents,
        currency: "usd",
        confirm: "true",
        "payment_method_data[shared_payment_granted_token]": parsed.spt,
      });
      let response: Response;
      try {
        response = await fetchImpl("https://api.stripe.com/v1/payment_intents", {
          method: "POST",
          headers: {
            authorization: `Bearer ${secretKey}`,
            "content-type": "application/x-www-form-urlencoded",
            "Stripe-Version": STRIPE_SPT_VERSION,
            "Idempotency-Key": `mpp_${parsed.challengeId}_${parsed.spt}`,
          },
          body,
        });
      } catch {
        return { ok: false, reason: "stripe_verification_failed" };
      }
      // https://docs.stripe.com/error-low-level#idempotency
      // The same challenge and SPT return the original PaymentIntent. That is not a new payment.
      if (response.headers.get("idempotent-replayed") === "true") {
        await response.body?.cancel().catch(() => undefined);
        return { ok: false, reason: "spt_replayed" };
      }
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        return { ok: false, reason: "stripe_verification_failed" };
      }
      const payload = (await response.json()) as { id?: string; status?: string };
      if (!payload.id || payload.status !== "succeeded") return { ok: false, reason: "stripe_verification_failed" };
      return { ok: true, paymentIntentId: payload.id };
    },
  };
}

/** MPP Payment-Receipt header value. https://github.com/wevm/mppx/blob/main/src/Receipt.ts */
export function paymentReceiptHeader(receipt: {
  method: "stripe";
  status: "success";
  timestamp: string;
  reference: string;
}): string {
  return base64url(
    JSON.stringify({
      method: receipt.method,
      reference: receipt.reference,
      status: receipt.status,
      timestamp: receipt.timestamp,
    }),
  );
}

/**
 * Record a settled Base USDC transfer as a PaymentIntent. Stripe's x402
 * guide uses transaction_verification mode and skips sub-cent amounts.
 * https://docs.stripe.com/payments/machine/x402
 */
export async function recordStripeUsdcPayment(input: {
  secretKey: string;
  amountAtomic: string;
  transactionHash: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; id: string } | { ok: false }> {
  const amountInCents = Math.round(Number(input.amountAtomic) / 10_000);
  if (!Number.isFinite(amountInCents) || amountInCents < 1) return { ok: false };
  const body = new URLSearchParams({
    amount: String(amountInCents),
    currency: "usd",
    confirm: "true",
    "payment_method_data[type]": "crypto",
    "allowed_payment_method_types[0]": "crypto",
    "payment_method_options[crypto][mode]": "transaction_verification",
    "payment_method_options[crypto][transaction_verification_options][network]": "base",
    "payment_method_options[crypto][transaction_verification_options][transaction_hash]": input.transactionHash,
  });
  const response = await (input.fetchImpl ?? fetch)("https://api.stripe.com/v1/payment_intents", {
    method: "POST",
    headers: {
      authorization: `Bearer ${input.secretKey}`,
      "content-type": "application/x-www-form-urlencoded",
      "stripe-version": STRIPE_USDC_VERSION,
      "idempotency-key": input.transactionHash,
    },
    body,
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    return { ok: false };
  }
  const payload = (await response.json()) as { id?: string };
  return payload.id ? { ok: true, id: payload.id } : { ok: false };
}

interface EchoedChallenge {
  id: string;
  realm: string;
  method: string;
  intent: string;
  request: string;
  expires?: string;
  digest?: string;
  header?: string;
  opaque?: string;
}

async function parseSptCredential(
  credential: string,
  secretKey: string,
  expected: { amountCents: string; resourceUrl: string; now: Date },
): Promise<{ ok: true; spt: string; challengeId: string } | { ok: false; reason: string }> {
  const decoded = credentialJson(credential);
  if (!decoded) return { ok: false, reason: "spt_credential_rejected" };
  const payload = asRecord(decoded.payload);
  const challenge = echoedChallenge(decoded.challenge);
  const spt = payload && typeof payload.spt === "string" && payload.spt.startsWith("spt_") ? payload.spt : undefined;
  if (!challenge || !spt) return { ok: false, reason: "spt_credential_rejected" };
  if (challenge.method !== "stripe" || challenge.intent !== "charge") return { ok: false, reason: "spt_credential_rejected" };
  if (!(await challengeIdMatches(secretKey, challenge))) return { ok: false, reason: "spt_credential_rejected" };

  let realm: string;
  try {
    realm = new URL(expected.resourceUrl).host;
  } catch {
    return { ok: false, reason: "spt_credential_rejected" };
  }
  if (challenge.realm !== realm) return { ok: false, reason: "spt_credential_rejected" };
  const expiresAt = Date.parse(challenge.expires ?? "");
  if (!Number.isFinite(expiresAt) || expiresAt <= expected.now.getTime()) return { ok: false, reason: "spt_credential_rejected" };

  const request = requestObject(challenge.request);
  if (!request || request.amount !== expected.amountCents || request.currency !== "usd") {
    return { ok: false, reason: "spt_credential_rejected" };
  }
  return { ok: true, spt, challengeId: challenge.id };
}

function credentialJson(value: string): { challenge?: unknown; payload?: unknown } | undefined {
  const trimmed = value.trim().replace(/^payment\s+/i, "");
  const decoded = decodeCredential(trimmed);
  if (!decoded) return undefined;
  try {
    const parsed = JSON.parse(decoded) as { challenge?: unknown; payload?: unknown };
    return parsed;
  } catch {
    return undefined;
  }
}

function echoedChallenge(value: unknown): EchoedChallenge | undefined {
  const record = asRecord(value);
  if (!record) return undefined;
  const request = record.request;
  if (typeof record.id !== "string" || typeof record.realm !== "string") return undefined;
  if (typeof record.method !== "string" || typeof record.intent !== "string") return undefined;
  if (typeof request !== "string" || request.length === 0) return undefined;
  return {
    id: record.id,
    realm: record.realm,
    method: record.method,
    intent: record.intent,
    request,
    ...(typeof record.expires === "string" ? { expires: record.expires } : {}),
    ...(typeof record.digest === "string" ? { digest: record.digest } : {}),
    ...(typeof record.header === "string" ? { header: record.header } : {}),
    ...(typeof record.opaque === "string" ? { opaque: record.opaque } : {}),
  };
}

function requestObject(encoded: string): { amount?: unknown; currency?: unknown } | undefined {
  const decoded = decodeCredential(encoded);
  if (!decoded) return undefined;
  try {
    const parsed = JSON.parse(decoded) as { amount?: unknown; currency?: unknown };
    return parsed;
  } catch {
    return undefined;
  }
}

async function challengeIdMatches(secretKey: string, challenge: EchoedChallenge): Promise<boolean> {
  const values = [
    challenge.realm,
    challenge.method,
    challenge.intent,
    challenge.request,
    challenge.expires ?? "",
    challenge.digest ?? "",
  ];
  if (challenge.header !== undefined && !/^authorization$/i.test(challenge.header)) values.push(challenge.header);
  values.push(challenge.opaque ?? "");
  const expected = await hmacId(secretKey, values.join("|"));
  return safeEqual(expected, challenge.id);
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

function authParam(name: string, value: string): string {
  return `${name}="${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function safeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let mismatch = 0;
  for (let i = 0; i < left.length; i += 1) mismatch |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return mismatch === 0;
}

function decodeCredential(value: string): string | undefined {
  if (value.startsWith("{")) return value;
  try {
    const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
    return atob(padded);
  } catch {
    return undefined;
  }
}

function jcs(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => jcs(item)).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${jcs(item)}`).join(",")}}`;
}

function base64url(value: string): string {
  return btoa(value).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function hmacId(secret: string, material: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(material)));
  let binary = "";
  for (const byte of signature) binary += String.fromCharCode(byte);
  return base64url(binary);
}
