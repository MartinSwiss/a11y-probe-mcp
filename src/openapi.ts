import type { ContrastPairInput, ContrastPairResult, ContrastRequest } from "./check/contrast";
import type { LinkCheck, LinksMetaResult } from "./check/links";
import {
  COVERAGE_NOTE,
  DEFAULT_STANDARD,
  LIMITS,
  PRICES_USD,
  PRODUCT,
  REPORT_LANGUAGES,
  STANDARDS,
  type PaidToolName,
  type Pricing,
} from "./config";
import type { ReportInput } from "./scan/report";
import type { ScanPageInput, ScanSiteInput } from "./scan/scan";
import type { ImpactSummary, ScanPageResult, ScanSiteResult, TopIssue, Violation } from "./scan/types";
import type { SettledPayment } from "./payments/gate";
import {
  AGENT_CARD_PATH,
  AGENT_CARD_WELL_KNOWN_PATH,
  OPENAPI_PATH,
  OPENAPI_WELL_KNOWN_PATH,
} from "./discovery";

/**
 * OpenAPI 3.1 document for the REST routes. Prices are PRICES_USD.
 * Request and response properties are checked against the TypeScript types
 * with `satisfies`, so a new field fails typecheck until the schema grows.
 */

type Schema = { [key: string]: unknown };

type LevelFlags = ContrastPairResult["aa"];
type SkippedPage = ScanSiteResult["skipped"][number];

/** HTTP body of POST /api/v1/report. finishPaid returns `{ markdown }` and nothing else. */
export interface ReportHttpResult {
  markdown: string;
}

const SKIP_REASONS = {
  robots: true,
  fetch_failed: true,
  timeout: true,
} satisfies Record<SkippedPage["reason"], true>;

function networkLabel(network: string): string {
  if (network === "eip155:8453") return "Base";
  if (network === "eip155:84532") return "Base Sepolia";
  return network;
}

function usd(amount: number): string {
  return amount === 0 ? "0 USD" : `${amount.toFixed(2)} USD`;
}

/**
 * Decimal USD string for x402scan. The discovery spec example uses six
 * fractional digits ("0.010000"). This is not the atomic token amount.
 */
function decimalUsd(amount: number): string {
  return amount.toFixed(6);
}

/** Shape from https://www.x402scan.com/discovery/spec.md */
function paymentInfo(amount: number): Schema {
  return {
    price: { mode: "fixed", currency: "USD", amount: decimalUsd(amount) },
    protocols: [{ x402: {} }],
  };
}

function priced(tool: PaidToolName, operation: Schema): Schema {
  const amount = PRICES_USD[tool];
  return {
    ...operation,
    "x-pricing": { price: amount, currency: "USD" },
    "x-payment-info": paymentInfo(amount),
  };
}

/** Empty security tells x402scan this operation is public, so it does not probe for 402. */
const free = { "x-pricing": { price: 0, currency: "USD" }, security: [] as unknown[] };

/** Already published on the imprint, terms, and privacy notice. */
const CONTACT_EMAIL = "kontakt@aiagentpay.cloud";

function discoveryGuidance(): string {
  return (
    `GET /api/v1/pricing is free and lists prices and limits. ` +
    `POST /api/v1/check/contrast (${usd(PRICES_USD.check_contrast)}) checks up to 50 color pairs and fetches no page. ` +
    `POST /api/v1/check/links-meta (${usd(PRICES_USD.check_links_meta)}) checks links and meta tags on one public page. ` +
    `POST /api/v1/scan/page (${usd(PRICES_USD.scan_page)}) audits one public page. ` +
    `POST /api/v1/scan/site (${usd(PRICES_USD.scan_site)}) audits up to 10 same-origin pages. ` +
    `POST /api/v1/report (${usd(PRICES_USD.report)}) returns a Markdown report. ` +
    `A paid route with no payment-signature returns 402. The payment-required header is the base64 x402 PaymentRequired challenge. ` +
    `Retry with payment-signature or x-payment. Settlement runs after the check succeeds. The same tools are at /mcp.`
  );
}

const levelProperties = {
  normal: { type: "boolean" },
  large: { type: "boolean" },
} satisfies Record<keyof LevelFlags, Schema>;

const contrastPairInputProperties = {
  foreground: {
    type: "string",
    description: "CSS color the checker can parse: hex, rgb(), rgba(), hsl(), hsla(), or a supported color name.",
  },
  background: {
    type: "string",
    description: "CSS color the checker can parse: hex, rgb(), rgba(), hsl(), hsla(), or a supported color name.",
  },
  fontSizePx: {
    type: "number",
    exclusiveMinimum: 0,
    description: "Font size in CSS pixels for this pair. Overrides the request fontSizePx. Omitted means normal text unless the request sets a size.",
  },
  bold: {
    type: "boolean",
    description: "True when this pair is bold. Overrides the request bold. Omitted uses the request bold, or false.",
  },
} satisfies Record<keyof ContrastPairInput, Schema>;

const contrastRequestProperties = {
  pairs: {
    type: "array",
    minItems: 1,
    maxItems: 50,
    description: "1 to 50 color pairs. readPaidRequest rejects any other length.",
    items: {
      type: "object",
      properties: contrastPairInputProperties,
      required: ["foreground", "background"],
    },
  },
  fontSizePx: {
    type: "number",
    exclusiveMinimum: 0,
    description: "Default font size in CSS pixels. A pair fontSizePx overrides it. Large text is 24px, or 18.67px when bold.",
  },
  bold: {
    type: "boolean",
    description: "Default bold flag. A pair bold overrides it. Defaults to false.",
  },
} satisfies Record<keyof ContrastRequest, Schema>;

const contrastPairProperties = {
  foreground: {
    type: "string",
    description: "Foreground as #rrggbb after its alpha is composited onto the background.",
  },
  background: {
    type: "string",
    description: "Background as #rrggbb after its alpha is composited onto white.",
  },
  ratio: { type: "number", description: "Contrast ratio, rounded to two decimal places." },
  aa: {
    type: "object",
    description: "True when the ratio is at least 4.5:1 (normal) or 3:1 (large).",
    properties: levelProperties,
    required: ["normal", "large"],
  },
  aaa: {
    type: "object",
    description: "True when the ratio is at least 7:1 (normal) or 4.5:1 (large).",
    properties: levelProperties,
    required: ["normal", "large"],
  },
  nonText: { type: "boolean", description: "True when the ratio is at least 3:1." },
  suggestion: {
    type: ["string", "null"],
    description:
      "Hex color of the same hue and saturation that meets AA, at the lightness closest to the original. Null when AA is already met for the text size in use, or when no such color is found.",
  },
} satisfies Record<keyof ContrastPairResult, Schema>;

const linkCheckProperties = {
  href: { type: "string", description: "Absolute http(s) URL that was checked." },
  status: {
    type: ["integer", "null"],
    description: "HTTP status, or null when the request was blocked, timed out, or failed.",
  },
  broken: {
    type: "boolean",
    description: "True when the status is 400 or higher, or the request timed out or failed. False when the URL was blocked.",
  },
  blocked: {
    type: "boolean",
    description: "True when the URL was not fetched because it failed the public-URL checks.",
  },
} satisfies Record<keyof LinkCheck, Schema>;

const linksResultProperties = {
  url: { type: "string", description: "Final page URL after redirects." },
  title: { type: "string" },
  metaDescription: { type: "string" },
  metaDescriptionLength: { type: "integer", description: "Length of metaDescription." },
  lang: { type: "string", description: "html lang attribute, or an empty string." },
  viewport: { type: "string", description: "viewport meta content, or an empty string." },
  canonical: { type: "string", description: "canonical link href, or an empty string." },
  h1Count: { type: "integer" },
  ogTitle: { type: "string" },
  ogDescription: { type: "string" },
  linksChecked: { type: "integer", description: "How many links were checked. At most 50." },
  links: {
    type: "array",
    maxItems: 50,
    items: { type: "object", properties: linkCheckProperties, required: ["href", "status", "broken", "blocked"] },
  },
} satisfies Record<keyof LinksMetaResult, Schema>;

const impactSummaryProperties = {
  critical: { type: "integer" },
  serious: { type: "integer" },
  moderate: { type: "integer" },
  minor: { type: "integer" },
} satisfies Record<keyof ImpactSummary, Schema>;

const violationProperties = {
  ruleId: { type: "string" },
  impact: {
    type: ["string", "null"],
    enum: ["critical", "serious", "moderate", "minor", null],
    description: "Impact, or null when the rule engine did not report one of the four levels.",
  },
  wcagTags: {
    type: "array",
    items: { type: "string" },
    description: "Rule tags that start with wcag.",
  },
  help: { type: "string" },
  helpUrl: { type: "string" },
  nodeCount: { type: "integer" },
  selectors: {
    type: "array",
    maxItems: LIMITS.selectorsPerViolation,
    items: { type: "string" },
    description: `At most ${LIMITS.selectorsPerViolation} CSS selectors.`,
  },
  html: {
    type: "string",
    description: `Element HTML, truncated to ${LIMITS.snippetMaxChars} characters.`,
  },
} satisfies Record<keyof Violation, Schema>;

const pageResultProperties = {
  url: { type: "string", description: "Public URL that was scanned, after redirects." },
  standard: { type: "string", enum: [...STANDARDS] },
  summary: { type: "object", properties: impactSummaryProperties, required: ["critical", "serious", "moderate", "minor"] },
  violations: {
    type: "array",
    items: { type: "object", properties: violationProperties, required: Object.keys(violationProperties) },
  },
  incompleteCount: { type: "integer", description: "Checks the rule engine could not complete." },
  passCount: { type: "integer", description: "Checks that passed." },
  engineVersion: { type: "string", description: "Version string reported by the rule engine." },
  timestamp: { type: "string", format: "date-time", description: "UTC timestamp of the scan." },
} satisfies Record<keyof ScanPageResult, Schema>;

const topIssueProperties = {
  ruleId: { type: "string" },
  impact: {
    type: ["string", "null"],
    enum: ["critical", "serious", "moderate", "minor", null],
  },
  help: { type: "string" },
  helpUrl: { type: "string" },
  pageCount: { type: "integer", description: "Pages in this scan where the rule failed." },
  nodeCount: { type: "integer" },
} satisfies Record<keyof TopIssue, Schema>;

const skippedProperties = {
  url: { type: "string" },
  reason: { type: "string", enum: Object.keys(SKIP_REASONS) },
} satisfies Record<keyof SkippedPage, Schema>;

const siteResultProperties = {
  startUrl: { type: "string", description: "Final URL of the first page, after redirects." },
  standard: { type: "string", enum: [...STANDARDS] },
  pagesScanned: { type: "integer" },
  pages: {
    type: "array",
    items: { type: "object", properties: pageResultProperties, required: Object.keys(pageResultProperties) },
  },
  topIssues: {
    type: "array",
    items: { type: "object", properties: topIssueProperties, required: Object.keys(topIssueProperties) },
  },
  skipped: {
    type: "array",
    description: "Same-origin URLs that were not scanned. A later page that exhausts browser capacity is recorded as timeout.",
    items: { type: "object", properties: skippedProperties, required: ["url", "reason"] },
  },
  engineVersion: { type: "string", description: "Version string reported by the rule engine." },
  timestamp: { type: "string", format: "date-time" },
} satisfies Record<keyof ScanSiteResult, Schema>;

const standardSchema: Schema = {
  type: "string",
  enum: [...STANDARDS],
  description: `WCAG tag set. Defaults to ${DEFAULT_STANDARD}.`,
};

const authorizedSchema: Schema = {
  type: "boolean",
  const: true,
  description: "Must be true. The caller confirms they may scan this URL.",
};

const pageRequestProperties = {
  url: { type: "string", description: "Public http or https URL on port 80 or 443." },
  standard: standardSchema,
  authorized: authorizedSchema,
} satisfies Record<keyof ScanPageInput, Schema>;

const siteRequestProperties = {
  start_url: {
    type: "string",
    description: "Public page where the scan starts. Later pages stay on this origin.",
  },
  max_pages: {
    type: "integer",
    minimum: 1,
    maximum: LIMITS.maxPagesPerCall,
    default: 1,
    description: `Pages to scan, from 1 to ${LIMITS.maxPagesPerCall}. Defaults to 1.`,
  },
  standard: standardSchema,
  authorized: authorizedSchema,
} satisfies Record<keyof ScanSiteInput, Schema>;

const reportRequestProperties = {
  ...siteRequestProperties,
  language: {
    type: "string",
    enum: [...REPORT_LANGUAGES],
    default: "en",
    description: "Report language. Defaults to en.",
  },
} satisfies Record<keyof ReportInput, Schema>;

const reportResultProperties = {
  markdown: {
    type: "string",
    description: "Markdown report. It includes the line: not legal advice, no compliance guarantee.",
  },
} satisfies Record<keyof ReportHttpResult, Schema>;

const priceProperties = {
  get_pricing: { type: "number", const: PRICES_USD.get_pricing },
  check_contrast: { type: "number", const: PRICES_USD.check_contrast },
  scan_page: { type: "number", const: PRICES_USD.scan_page },
  check_links_meta: { type: "number", const: PRICES_USD.check_links_meta },
  scan_site: { type: "number", const: PRICES_USD.scan_site },
  report: { type: "number", const: PRICES_USD.report },
} satisfies Record<keyof typeof PRICES_USD, Schema>;

const limitProperties = {
  pageTimeoutMs: { type: "integer", const: LIMITS.pageTimeoutMs },
  maxPagesPerCall: { type: "integer", const: LIMITS.maxPagesPerCall },
  callsPerMinute: { type: "integer", const: LIMITS.callsPerMinute },
  pagesPerDomainPerDay: { type: "integer", const: LIMITS.pagesPerDomainPerDay },
  globalDailyPageCap: {
    type: "integer",
    description: "GLOBAL_DAILY_PAGE_CAP when that value is a positive number, otherwise the default in config.",
  },
  maxRedirects: { type: "integer", const: LIMITS.maxRedirects },
} satisfies Record<keyof Pricing["limits"], Schema>;

const linkProperties = {
  terms: { type: "string", description: "Absolute URL of the terms." },
  privacy: { type: "string", description: "Absolute URL of the privacy notice." },
  imprint: { type: "string", description: "Absolute URL of the imprint." },
} satisfies Record<keyof Pricing["links"], Schema>;

const pricingProperties = {
  prices: {
    type: "object",
    properties: priceProperties,
    required: Object.keys(priceProperties),
  },
  currency: { type: "string", const: "USD" },
  limits: {
    type: "object",
    properties: limitProperties,
    required: Object.keys(limitProperties),
  },
  links: {
    type: "object",
    properties: linkProperties,
    required: Object.keys(linkProperties),
  },
  coverageNote: { type: "string", const: COVERAGE_NOTE },
  standards: {
    type: "array",
    items: { type: "string", enum: [...STANDARDS] },
  },
  defaultStandard: { type: "string", const: DEFAULT_STANDARD },
  userAgent: { type: "string", description: "User-Agent sent when fetching a public page." },
} satisfies Record<keyof Pricing, Schema>;

const resourceProperties: Schema = {
  url: { type: "string", description: "URL of the route that required payment." },
  description: { type: "string" },
  mimeType: { type: "string", description: "This server sets application/json." },
  serviceName: {
    type: "string",
    maxLength: 32,
    description: "Human-readable service name. This server sets A11y Probe.",
  },
  tags: {
    type: "array",
    maxItems: 5,
    items: { type: "string", maxLength: 32 },
    description: "Up to five topical tags for this route.",
  },
  iconUrl: {
    type: "string",
    description: "Absolute URL of /icon.png on this host. Omitted for an IP address or a blocked hostname such as localhost.",
  },
};

const requirementProperties: Schema = {
  scheme: { type: "string", description: "This server asks for the exact scheme." },
  network: { type: "string", description: "CAIP-2 network from X402_NETWORK." },
  amount: { type: "string", description: "Atomic token units for the USD price." },
  asset: { type: "string", description: "Token the facilitator selects for that network." },
  payTo: { type: "string", description: "Configured PAY_TO address." },
  maxTimeoutSeconds: { type: "integer", description: "This server sets 300." },
  extra: { type: "object", description: "Scheme-specific data. May be omitted." },
};

const paymentRequiredProperties: Schema = {
  x402Version: { type: "integer", const: 2 },
  error: {
    type: "string",
    description: "Why payment is still required. This server uses PAYMENT_REQUIRED, INVALID_PAYMENT, or a facilitator invalidReason.",
  },
  resource: {
    type: "object",
    description: "This server sets url, description, mimeType, serviceName, and tags. iconUrl points at /icon.png on this host, except for an IP address or a blocked hostname.",
    properties: resourceProperties,
    required: ["url"],
  },
  accepts: {
    type: "array",
    items: {
      type: "object",
      properties: requirementProperties,
      required: ["scheme", "network", "amount", "asset", "payTo", "maxTimeoutSeconds"],
    },
  },
  extensions: {
    type: "object",
    description: "May include a bazaar discovery object for the route.",
  },
};

const settlementProperties = {
  transaction: { type: "string", description: "Transaction hash from the facilitator." },
  network: { type: "string", description: "CAIP-2 network the facilitator settled on." },
  payer: { type: "string", description: "Payer address. Empty when the facilitator omits it." },
} satisfies Record<keyof SettledPayment, Schema>;

const errorProperties: Schema = {
  error: {
    type: "object",
    properties: {
      code: { type: "string" },
      message: { type: "string" },
    },
    required: ["code", "message"],
  },
};

const schemas: Record<string, Schema> = {
  Pricing: { type: "object", properties: pricingProperties, required: Object.keys(pricingProperties) },
  ContrastRequest: {
    type: "object",
    properties: contrastRequestProperties,
    required: ["pairs"],
  },
  ContrastResult: {
    type: "object",
    properties: {
      pairs: {
        type: "array",
        items: {
          type: "object",
          properties: contrastPairProperties,
          required: Object.keys(contrastPairProperties),
        },
      },
    },
    required: ["pairs"],
  },
  LinksRequest: {
    type: "object",
    properties: {
      url: pageRequestProperties.url,
      authorized: authorizedSchema,
    },
    required: ["url", "authorized"],
  },
  LinksResult: { type: "object", properties: linksResultProperties, required: Object.keys(linksResultProperties) },
  PageRequest: { type: "object", properties: pageRequestProperties, required: ["url", "authorized"] },
  PageResult: { type: "object", properties: pageResultProperties, required: Object.keys(pageResultProperties) },
  SiteRequest: { type: "object", properties: siteRequestProperties, required: ["start_url", "authorized"] },
  SiteResult: { type: "object", properties: siteResultProperties, required: Object.keys(siteResultProperties) },
  ReportRequest: { type: "object", properties: reportRequestProperties, required: ["start_url", "authorized"] },
  ReportResult: { type: "object", properties: reportResultProperties, required: ["markdown"] },
  Error: { type: "object", properties: errorProperties, required: ["error"] },
  PaymentRequired: {
    type: "object",
    description:
      "x402 v2 payment challenge, as returned by this server. A settlement failure uses the Error schema instead and does not send payment-required.",
    properties: paymentRequiredProperties,
    required: ["x402Version", "resource", "accepts"],
  },
  SettlementReceipt: {
    type: "object",
    description: "JSON object encoded in the payment-response header after a settled call.",
    properties: settlementProperties,
    required: Object.keys(settlementProperties),
  },
};

const paymentParameters: Schema[] = [
  { $ref: "#/components/parameters/PaymentSignature" },
  { $ref: "#/components/parameters/XPayment" },
];

const paymentResponseHeader: Schema = {
  "payment-response": { $ref: "#/components/headers/PaymentResponse" },
};

const challengeHeader: Schema = {
  "payment-required": { $ref: "#/components/headers/PaymentRequired" },
};

function jsonContent(ref: string, example?: unknown): Schema {
  return {
    "application/json": {
      schema: { $ref: ref },
      ...(example !== undefined ? { example } : {}),
    },
  };
}

function errorResponse(description: string): Schema {
  return {
    description,
    content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
  };
}

const challengeResponse: Schema = {
  description:
    "Payment was not settled. When the body is PaymentRequired, the payment-required header is the standard base64 of that same JSON. " +
    "When settlement fails after the check succeeds, the body is an Error with code settlement and the header is absent. " +
    "A request with no payment token returns this challenge when the body is empty, not JSON, missing authorized: true, or a contrast body that fails validation. " +
    "Other invalid bodies return 400 before any challenge. Robots, SSRF, and daily-cap checks run before the challenge when the body is valid, and those failures are not a 402.",
  headers: challengeHeader,
  content: {
    "application/json": {
      schema: {
        oneOf: [{ $ref: "#/components/schemas/PaymentRequired" }, { $ref: "#/components/schemas/Error" }],
      },
    },
  },
};

const paidSuccess = (ref: string): Schema => ({
  description: "The check succeeded and the facilitator settled. payment-response is the standard base64 of a SettlementReceipt.",
  headers: paymentResponseHeader,
  content: jsonContent(ref),
});

const contrastExample = {
  pairs: [{ foreground: "#767676", background: "#ffffff", fontSizePx: 16, bold: false }],
  fontSizePx: 16,
  bold: false,
};

const linksExample = { url: "https://example.com/", authorized: true };
const pageExample = { url: "https://example.com/", standard: "wcag22aa", authorized: true };
const siteExample = { start_url: "https://example.com/", max_pages: 1, standard: "wcag22aa", authorized: true };
const reportExample = {
  start_url: "https://example.com/",
  max_pages: 1,
  standard: "wcag22aa",
  language: "en",
  authorized: true,
};

const fetchErrors: Schema = {
  "400": errorResponse("invalid_input, or unauthorized when a payment token was sent. Nothing is settled."),
  "403": errorResponse("ssrf or robots. The URL is not public, or robots.txt disallows the fetcher. Nothing is charged."),
  "429": errorResponse("rate_limit (10 paid calls a minute for that payer or IP) or cap (daily page budget). Nothing is charged."),
  "502": errorResponse("fetch_failed. Nothing is settled."),
  "503": errorResponse("payee (PAY_TO is not configured) or facilitator (the facilitator could not build or verify requirements)."),
  "504": errorResponse("timeout. The page exceeded the 30s limit. Nothing is settled."),
};

const scanErrors: Schema = {
  ...fetchErrors,
  "503": errorResponse(
    "payee, facilitator, or browser_busy. browser_busy means Browser Run refused another session. A later page that hits it is recorded as a skipped timeout instead of failing the call.",
  ),
};

function paidOperation(input: {
  tool: PaidToolName;
  operationId: string;
  summary: string;
  description: string;
  schema: string;
  example: unknown;
  result: string;
  errors: Schema;
}): Schema {
  return priced(input.tool, {
    operationId: input.operationId,
    summary: input.summary,
    description: `${input.description} Price ${usd(PRICES_USD[input.tool])}. Send payment-signature or x-payment (the same base64 or base64url x402 payment payload) to settle. Header names are case-insensitive.`,
    parameters: paymentParameters,
    requestBody: {
      required: true,
      content: jsonContent(`#/components/schemas/${input.schema}`, input.example),
    },
    responses: {
      "200": paidSuccess(`#/components/schemas/${input.result}`),
      "402": challengeResponse,
      ...input.errors,
    },
  });
}

export interface OpenApiDocument extends Schema {
  openapi: "3.1.0";
  paths: Record<string, Schema>;
}

export function buildOpenApiDocument(input: { origin: string; network: string }): OpenApiDocument {
  const chain = networkLabel(input.network);
  return {
    openapi: "3.1.0",
    info: {
      title: PRODUCT.name,
      version: PRODUCT.version,
      "x-guidance": discoveryGuidance(),
      contact: { email: CONTACT_EMAIL },
      description:
        `Automated WCAG scans for AI agents. Paid routes settle with x402 USDC on ${chain} (${input.network}) after the check succeeds. ` +
        `${COVERAGE_NOTE} A report is a template: not legal advice, no compliance guarantee. ` +
        `The MCP endpoint is /mcp (Streamable HTTP) and is not an operation in this document. ` +
        `JSON responses include a Link header: rel="service-desc" for ${OPENAPI_PATH} and rel="describedby" for ${AGENT_CARD_PATH}. ` +
        `They also send access-control-allow-origin: * and allow the payment-signature and x-payment request headers. ` +
        `Paid operations declare x-payment-info (fixed USD from the pricing config, protocol x402) and a 402 response. Free operations set security to an empty array. ` +
        `Each operation has x-pricing with a USD price from the pricing config. ` +
        `Request headers payment-signature and x-payment carry a base64 or base64url x402 payment payload. ` +
        `A 402 body is PaymentRequired, and the payment-required response header is the standard base64 of that JSON. ` +
        `After settlement, payment-response is the standard base64 of a SettlementReceipt (transaction, network, payer).`,
      license: {
        name: "MIT",
        url: "https://github.com/MartinSwiss/a11y-probe-mcp/blob/main/LICENSE",
      },
    },
    servers: [{ url: input.origin }],
    paths: {
      "/api/v1/pricing": {
        get: {
          ...free,
          operationId: "getPricing",
          summary: "Prices, limits, and legal links",
          description: `Free. Price ${usd(PRICES_USD.get_pricing)}. Returns the pricing config, including ${COVERAGE_NOTE} No payment header is required.`,
          responses: {
            "200": {
              description: "Current prices and limits.",
              content: jsonContent("#/components/schemas/Pricing"),
            },
            "503": errorResponse("payee. PAY_TO is not a valid address."),
          },
        },
      },
      "/api/v1/check/contrast": {
        post: paidOperation({
          tool: "check_contrast",
          operationId: "checkContrast",
          summary: "Color contrast for caller-supplied pairs",
          description:
            "WCAG 2.2 contrast for 1 to 50 color pairs. No page is fetched. A color that cannot be parsed returns 400 after verification and is not settled.",
          schema: "ContrastRequest",
          example: contrastExample,
          result: "ContrastResult",
          errors: {
            "400": errorResponse("invalid_input. Includes a color that cannot be parsed. Nothing is settled."),
            "429": errorResponse("rate_limit. Nothing is charged."),
            "503": errorResponse("payee or facilitator."),
          },
        }),
      },
      "/api/v1/check/links-meta": {
        post: paidOperation({
          tool: "check_links_meta",
          operationId: "checkLinksMeta",
          summary: "Broken links and meta tags for one page",
          description:
            "Fetches one public HTML page and checks up to 50 links on that page. Does not crawl further. Does not run the page audit.",
          schema: "LinksRequest",
          example: linksExample,
          result: "LinksResult",
          errors: fetchErrors,
        }),
      },
      "/api/v1/scan/page": {
        post: paidOperation({
          tool: "scan_page",
          operationId: "scanPage",
          summary: "WCAG audit of one public page",
          description: "Audits one public page. No login, cookies, or stored page content.",
          schema: "PageRequest",
          example: pageExample,
          result: "PageResult",
          errors: scanErrors,
        }),
      },
      "/api/v1/scan/site": {
        post: paidOperation({
          tool: "scan_site",
          operationId: "scanSite",
          summary: "WCAG audit of up to 10 same-origin pages",
          description: "Starts at start_url and follows same-origin links, up to max_pages.",
          schema: "SiteRequest",
          example: siteExample,
          result: "SiteResult",
          errors: scanErrors,
        }),
      },
      "/api/v1/report": {
        post: paidOperation({
          tool: "report",
          operationId: "report",
          summary: "Markdown accessibility report",
          description:
            "Same-origin scan of up to 10 pages, returned as Markdown inside JSON. Languages: de, fr, en. Not legal advice and no compliance guarantee.",
          schema: "ReportRequest",
          example: reportExample,
          result: "ReportResult",
          errors: scanErrors,
        }),
      },
      [OPENAPI_PATH]: { get: openApiOperation("getOpenApi") },
      [OPENAPI_WELL_KNOWN_PATH]: { get: openApiOperation("getOpenApiWellKnown") },
      [AGENT_CARD_PATH]: { get: agentCardOperation("getAgentCard", "A2A agent card. Same document as the agent-card.json path.") },
      [AGENT_CARD_WELL_KNOWN_PATH]: {
        get: agentCardOperation("getAgentCardWellKnown", "A2A agent card at the current well-known URI. Same document as agent.json."),
      },
    },
    components: {
      schemas,
      parameters: {
        PaymentSignature: {
          name: "payment-signature",
          in: "header",
          required: false,
          description:
            "Base64 or base64url JSON of an x402 payment payload. Also accepted as the header x-payment. Case-insensitive.",
          schema: { type: "string" },
        },
        XPayment: {
          name: "x-payment",
          in: "header",
          required: false,
          description: "Alias of payment-signature. Same base64 or base64url x402 payment payload.",
          schema: { type: "string" },
        },
      },
      headers: {
        PaymentRequired: {
          description: "Standard base64 of the PaymentRequired JSON body. Absent when the 402 is a settlement Error.",
          required: false,
          schema: { type: "string" },
        },
        PaymentResponse: {
          description: "Standard base64 of a SettlementReceipt: transaction, network, and payer.",
          required: true,
          schema: { type: "string" },
        },
      },
    },
  };
}

function openApiOperation(operationId: string): Schema {
  return {
    ...free,
    operationId,
    summary: "OpenAPI document",
    description: "This document. GET /.well-known/openapi.json returns the same JSON.",
    responses: {
      "200": {
        description: "OpenAPI 3.1 document.",
        content: { "application/json": { schema: { type: "object" } } },
      },
      "503": errorResponse("payee. PAY_TO is not a valid address."),
    },
  };
}

function agentCardOperation(operationId: string, description: string): Schema {
  return {
    ...free,
    operationId,
    summary: "A2A agent card",
    description,
    responses: {
      "200": {
        description: "A2A AgentCard. Skills describe MCP and the REST routes. The service does not accept A2A task messages.",
        content: { "application/json": { schema: { type: "object" } } },
      },
      "503": errorResponse("payee. PAY_TO is not a valid address."),
    },
  };
}
