import { declareDiscoveryExtension } from "@x402/extensions/bazaar";
import { PRICES_USD, PRODUCT } from "../config";
import { isBlockedHostname, isIpLiteral } from "../scan/ssrf";

const standardSchema = {
  type: "string",
  enum: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"],
  description: "WCAG conformance target. Defaults to wcag22aa.",
};

const pageProperties = {
  url: { type: "string", description: "Public http or https URL." },
  standard: standardSchema,
  authorized: {
    type: "boolean",
    const: true,
    description: "True when the caller may scan this URL.",
  },
};

const pageExample = { url: "https://example.com/", standard: "wcag22aa", authorized: true };
const siteExample = { start_url: "https://example.com/", max_pages: 1, standard: "wcag22aa", authorized: true };
const reportExample = { start_url: "https://example.com/", max_pages: 1, language: "en", authorized: true };
const contrastExample = { pairs: [{ foreground: "#767676", background: "#ffffff" }], fontSizePx: 16 };
const linksExample = { url: "https://example.com/", authorized: true };

const META_DESCRIPTION = "This domain is for use in illustrative examples.";
const IMAGE_ALT_HELP = "Images must have alternative text";
const IMAGE_ALT_HELP_URL = "https://dequeuniversity.com/rules/axe/4.14/image-alt?application=axeAPI";

const contrastOutputExample = {
  pairs: [
    {
      foreground: "#767676",
      background: "#ffffff",
      ratio: 4.54,
      aa: { normal: true, large: true },
      aaa: { normal: false, large: true },
      nonText: true,
      suggestion: null,
    },
  ],
};

const linksOutputExample = {
  url: "https://example.com/",
  title: "Example Domain",
  metaDescription: META_DESCRIPTION,
  metaDescriptionLength: META_DESCRIPTION.length,
  lang: "en",
  viewport: "width=device-width, initial-scale=1",
  canonical: "https://example.com/",
  h1Count: 1,
  ogTitle: "Example Domain",
  ogDescription: META_DESCRIPTION,
  linksChecked: 1,
  links: [{ href: "https://www.iana.org/domains/example", status: 200, broken: false, blocked: false }],
};

const pageOutputExample = {
  url: "https://example.com/",
  standard: "wcag22aa",
  summary: { critical: 1, serious: 0, moderate: 0, minor: 0 },
  violations: [
    {
      ruleId: "image-alt",
      impact: "critical",
      wcagTags: ["wcag2a", "wcag111"],
      help: IMAGE_ALT_HELP,
      helpUrl: IMAGE_ALT_HELP_URL,
      nodeCount: 1,
      selectors: ["img.hero"],
      html: '<img class="hero" src="hero.png">',
    },
  ],
  incompleteCount: 0,
  passCount: 24,
  engineVersion: "4.14.1",
  timestamp: "2026-06-01T12:00:00.000Z",
};

const siteOutputExample = {
  startUrl: "https://example.com/",
  standard: "wcag22aa",
  pagesScanned: 1,
  pages: [pageOutputExample],
  topIssues: [
    {
      ruleId: "image-alt",
      impact: "critical",
      help: IMAGE_ALT_HELP,
      helpUrl: IMAGE_ALT_HELP_URL,
      pageCount: 1,
      nodeCount: 1,
    },
  ],
  skipped: [],
  engineVersion: "4.14.1",
  timestamp: "2026-06-01T12:00:00.000Z",
};

const reportOutputExample = {
  markdown: [
    "# Accessibility scan report",
    "",
    "- Pages scanned: 1",
    "- Standard: wcag22aa",
    "- Generated: 2026-06-01T12:00:00.000Z",
    "",
    "Automated checks find roughly 57% of WCAG issues.",
    "",
    "## Prioritised fixes",
    "",
    "### Critical",
    "",
    `- **image-alt** (1 nodes, 1 pages): ${IMAGE_ALT_HELP}`,
    `  - ${IMAGE_ALT_HELP_URL}`,
    "  - https://example.com/",
    "  - `img.hero`",
    "## Pages",
    "",
    "### https://example.com/",
    "",
    "- Violations: 1",
    "- Incomplete: 0",
    "- Passes: 24",
    "",
    "not legal advice, no compliance guarantee",
    "",
  ].join("\n"),
};

const contrastProperties = {
  pairs: {
    type: "array",
    maxItems: 50,
    items: {
      type: "object",
      properties: {
        foreground: { type: "string", description: "CSS color: hex, rgb, hsl, or a CSS color name." },
        background: { type: "string", description: "CSS color: hex, rgb, hsl, or a CSS color name." },
        fontSizePx: { type: "number", description: "Font size in CSS pixels for this pair." },
        bold: { type: "boolean", description: "True when this pair is bold." },
      },
      required: ["foreground", "background"],
    },
  },
  fontSizePx: { type: "number", description: "Default font size in CSS pixels." },
  bold: { type: "boolean", description: "True when the default text is bold." },
};

export function bazaarForTool(tool: keyof typeof PRICES_USD): Record<string, unknown> {
  if (tool === "get_pricing") return {};
  if (tool === "check_contrast") {
    return declareDiscoveryExtension({
      toolName: "check_contrast",
      description: contrastDescription(),
      inputSchema: { type: "object", properties: contrastProperties, required: ["pairs"] },
      example: contrastExample,
      output: { example: contrastOutputExample, schema: contrastOutputSchema },
    });
  }
  if (tool === "check_links_meta") {
    return declareDiscoveryExtension({
      toolName: "check_links_meta",
      description: linksDescription(),
      inputSchema: {
        type: "object",
        properties: {
          url: pageProperties.url,
          authorized: pageProperties.authorized,
        },
        required: ["url", "authorized"],
      },
      example: linksExample,
      output: { example: linksOutputExample, schema: linksOutputSchema },
    });
  }
  if (tool === "scan_page") {
    return declareDiscoveryExtension({
      toolName: "scan_page",
      description: pageDescription(),
      inputSchema: {
        type: "object",
        properties: pageProperties,
        required: ["url", "authorized"],
      },
      example: pageExample,
      output: { example: pageOutputExample, schema: pageOutputSchema },
    });
  }
  const siteProperties = {
    start_url: { type: "string", description: "Public page to start from. Later pages stay on this origin." },
    max_pages: { type: "integer", minimum: 1, maximum: 10, description: "Pages to scan, at most 10." },
    standard: standardSchema,
    authorized: pageProperties.authorized,
  };
  if (tool === "scan_site") {
    return declareDiscoveryExtension({
      toolName: "scan_site",
      description: siteDescription(),
      inputSchema: {
        type: "object",
        properties: siteProperties,
        required: ["start_url", "authorized"],
      },
      example: siteExample,
      output: { example: siteOutputExample, schema: siteOutputSchema },
    });
  }
  return declareDiscoveryExtension({
    toolName: "report",
    description: reportDescription(),
    inputSchema: {
      type: "object",
      properties: {
        ...siteProperties,
        language: { type: "string", enum: ["de", "fr", "en"], description: "Report language. Defaults to en." },
      },
      required: ["start_url", "authorized"],
    },
    example: reportExample,
    output: { example: reportOutputExample, schema: reportOutputSchema },
  });
}

export function bazaarForHttp(path: string): Record<string, unknown> {
  if (path.endsWith("/check/contrast")) {
    return declareDiscoveryExtension({
      bodyType: "json",
      input: contrastExample,
      inputSchema: { type: "object", properties: contrastProperties, required: ["pairs"] },
      output: { example: contrastOutputExample, schema: contrastOutputSchema },
    });
  }
  if (path.endsWith("/check/links-meta")) {
    return declareDiscoveryExtension({
      bodyType: "json",
      input: linksExample,
      inputSchema: {
        type: "object",
        properties: { url: pageProperties.url, authorized: pageProperties.authorized },
        required: ["url", "authorized"],
      },
      output: { example: linksOutputExample, schema: linksOutputSchema },
    });
  }
  if (path.endsWith("/scan/page")) {
    return declareDiscoveryExtension({
      bodyType: "json",
      input: pageExample,
      inputSchema: { type: "object", properties: pageProperties, required: ["url", "authorized"] },
      output: { example: pageOutputExample, schema: pageOutputSchema },
    });
  }
  if (path.endsWith("/scan/site")) {
    return declareDiscoveryExtension({
      bodyType: "json",
      input: siteExample,
      inputSchema: {
        type: "object",
        properties: {
          start_url: { type: "string", description: "Public page where the scan starts. Later pages stay on this origin." },
          max_pages: { type: "integer", minimum: 1, maximum: 10, description: "Page count, at most 10." },
          standard: standardSchema,
          authorized: pageProperties.authorized,
        },
        required: ["start_url", "authorized"],
      },
      output: { example: siteOutputExample, schema: siteOutputSchema },
    });
  }
  return declareDiscoveryExtension({
    bodyType: "json",
    input: reportExample,
    inputSchema: {
      type: "object",
      properties: {
        start_url: { type: "string", description: "Public page where the scan starts. Later pages stay on this origin." },
        max_pages: { type: "integer", minimum: 1, maximum: 10, description: "Page count, at most 10." },
        language: { type: "string", enum: ["de", "fr", "en"], description: "Report language. The default is en." },
        standard: standardSchema,
        authorized: pageProperties.authorized,
      },
      required: ["start_url", "authorized"],
    },
    output: { example: reportOutputExample, schema: reportOutputSchema },
  });
}

const textLevelProperties = {
  normal: { type: "boolean", description: "True when the ratio meets the threshold for normal text." },
  large: { type: "boolean", description: "True when the ratio meets the threshold for large text (18pt, or 14pt bold)." },
};

const contrastOutputSchema = {
  type: "object",
  properties: {
    pairs: {
      type: "array",
      maxItems: 50,
      items: {
        type: "object",
        properties: {
          foreground: { type: "string", description: "Foreground as #rrggbb after alpha is composited onto the background." },
          background: { type: "string", description: "Background as #rrggbb after alpha is composited onto white." },
          ratio: { type: "number", description: "Contrast ratio, rounded to two decimal places." },
          aa: {
            type: "object",
            description: "True when the ratio is at least 4.5:1 for normal text or 3:1 for large text.",
            properties: textLevelProperties,
            required: ["normal", "large"],
          },
          aaa: {
            type: "object",
            description: "True when the ratio is at least 7:1 for normal text or 4.5:1 for large text.",
            properties: textLevelProperties,
            required: ["normal", "large"],
          },
          nonText: { type: "boolean", description: "True when the ratio is at least 3:1." },
          suggestion: {
            type: ["string", "null"],
            description: "Nearer foreground hex of the same hue that meets AA, or null when AA is already met for the text size in use.",
          },
        },
        required: ["foreground", "background", "ratio", "aa", "aaa", "nonText", "suggestion"],
      },
    },
  },
  required: ["pairs"],
};

const linksOutputSchema = {
  type: "object",
  properties: {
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
      items: {
        type: "object",
        properties: {
          href: { type: "string", description: "Absolute http(s) URL that was checked." },
          status: { type: ["integer", "null"], description: "HTTP status, or null when the request was blocked, timed out, or failed." },
          broken: { type: "boolean", description: "True when the status is 400 or higher, or the request timed out or failed." },
          blocked: { type: "boolean", description: "True when the URL was not fetched because it failed the public-URL checks." },
        },
        required: ["href", "status", "broken", "blocked"],
      },
    },
  },
  required: ["url", "title", "metaDescription", "metaDescriptionLength", "lang", "viewport", "canonical", "h1Count", "ogTitle", "ogDescription", "linksChecked", "links"],
};

const impactProperties = {
  critical: { type: "integer" },
  serious: { type: "integer" },
  moderate: { type: "integer" },
  minor: { type: "integer" },
};

const violationProperties = {
  ruleId: { type: "string" },
  impact: {
    type: ["string", "null"],
    enum: ["critical", "serious", "moderate", "minor", null],
    description: "Impact, or null when the rule engine did not report one of the four levels.",
  },
  wcagTags: { type: "array", items: { type: "string" }, description: "Rule tags that start with wcag." },
  help: { type: "string" },
  helpUrl: { type: "string" },
  nodeCount: { type: "integer" },
  selectors: { type: "array", maxItems: 3, items: { type: "string" }, description: "At most three CSS selectors." },
  html: { type: "string", description: "Element HTML, truncated to 200 characters." },
};

const reportedStandard = { ...standardSchema, description: "WCAG tag set used for this scan." };

const pageResultProperties = {
  url: { type: "string", description: "Public URL that was scanned, after redirects." },
  standard: reportedStandard,
  summary: { type: "object", properties: impactProperties, required: ["critical", "serious", "moderate", "minor"] },
  violations: {
    type: "array",
    items: { type: "object", properties: violationProperties, required: Object.keys(violationProperties) },
  },
  incompleteCount: { type: "integer", description: "Checks the rule engine could not complete." },
  passCount: { type: "integer", description: "Checks that passed." },
  engineVersion: { type: "string", description: "Version string reported by the rule engine." },
  timestamp: { type: "string", description: "UTC timestamp of the scan." },
};

const pageOutputSchema = {
  type: "object",
  properties: pageResultProperties,
  required: Object.keys(pageResultProperties),
};

const siteOutputSchema = {
  type: "object",
  properties: {
    startUrl: { type: "string", description: "Final URL of the first page, after redirects." },
    standard: reportedStandard,
    pagesScanned: { type: "integer" },
    pages: {
      type: "array",
      items: { type: "object", properties: pageResultProperties, required: Object.keys(pageResultProperties) },
    },
    topIssues: {
      type: "array",
      items: {
        type: "object",
        properties: {
          ruleId: { type: "string" },
          impact: violationProperties.impact,
          help: { type: "string" },
          helpUrl: { type: "string" },
          pageCount: { type: "integer", description: "Pages in this scan where the rule failed." },
          nodeCount: { type: "integer" },
        },
        required: ["ruleId", "impact", "help", "helpUrl", "pageCount", "nodeCount"],
      },
    },
    skipped: {
      type: "array",
      description: "Same-origin URLs that were not scanned.",
      items: {
        type: "object",
        properties: {
          url: { type: "string" },
          reason: { type: "string", enum: ["robots", "fetch_failed", "timeout"] },
        },
        required: ["url", "reason"],
      },
    },
    engineVersion: { type: "string", description: "Version string reported by the rule engine." },
    timestamp: { type: "string", description: "UTC timestamp of the scan." },
  },
  required: ["startUrl", "standard", "pagesScanned", "pages", "topIssues", "skipped", "engineVersion", "timestamp"],
};

const reportOutputSchema = {
  type: "object",
  properties: {
    markdown: {
      type: "string",
      description: "Markdown report. It includes the line: not legal advice, no compliance guarantee.",
    },
  },
  required: ["markdown"],
};

export const SERVICE_NAME = PRODUCT.name;

/** Topical tags for each paid HTTP route. axe-core is listed only where that engine runs. */
export const RESOURCE_TAGS = {
  check_contrast: ["accessibility", "wcag", "a11y", "color-contrast"],
  check_links_meta: ["accessibility", "seo", "links", "metadata"],
  scan_page: ["accessibility", "wcag", "a11y", "audit", "axe-core"],
  scan_site: ["accessibility", "wcag", "a11y", "audit", "axe-core"],
  report: ["accessibility", "wcag", "a11y", "report", "axe-core"],
} as const;

export type PaidHttpTool = keyof typeof RESOURCE_TAGS;

/**
 * Fields for the 402 resource object. iconUrl is omitted for an IP literal or
 * a blocked hostname such as localhost, which facilitators drop.
 */
export function resourceListing(resourceUrl: string, tool: PaidHttpTool): {
  serviceName: string;
  tags: string[];
  iconUrl?: string;
} {
  const iconUrl = iconUrlFor(resourceUrl);
  return {
    serviceName: SERVICE_NAME,
    tags: [...RESOURCE_TAGS[tool]],
    ...(iconUrl ? { iconUrl } : {}),
  };
}

function iconUrlFor(resourceUrl: string): string | undefined {
  let url: URL;
  try {
    url = new URL(resourceUrl);
  } catch {
    return undefined;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIpLiteral(host) || isBlockedHostname(host)) return undefined;
  return new URL("/icon.png", url.origin).href;
}

export function pricingDescription(): string {
  return "Pricing for WCAG accessibility scans. Prices in USD, rate and daily limits, and links to the terms and privacy notice. Automated checks find roughly 57% of WCAG issues. Free.";
}

export function contrastDescription(): string {
  return "Check accessibility color contrast against WCAG 2.2 before you ship text or interface colors. Call it with up to 50 foreground and background pairs when you need the contrast ratio, AA and AAA for normal and large text, the 3:1 non-text result, and a nearer foreground of the same hue when AA is not met. No page is fetched. Price 0.01 USD in USDC on Base.";
}

export function linksDescription(): string {
  return "Check accessibility and SEO metadata on one public page before a launch or a content update. Call it when you need the title, meta description, language, viewport, canonical URL, heading count, and Open Graph tags, plus the status of up to 50 links on that page. No further pages are crawled. Price 0.05 USD in USDC on Base.";
}

export function pageDescription(): string {
  return "Run an accessibility (a11y) audit of one public web page before a launch or a redesign. Call it for a WCAG 2.2 AA check when you need rule ids, impact, help text, and CSS selectors for that page. The default standard is wcag22aa. No login, cookies, or stored page content. Price 0.05 USD in USDC on Base. Automated checks find roughly 57% of WCAG issues.";
}

export function siteDescription(): string {
  return "Run an accessibility (a11y) audit of up to 10 pages on one site before a launch. Call it with a public start URL for a WCAG 2.2 AA check when you need rule ids, impact, and the top issues across those same-origin pages. Price 0.50 USD in USDC on Base. Automated checks find roughly 57% of WCAG issues.";
}

export function reportDescription(): string {
  return "Write an accessibility (a11y) report in Markdown before you share findings with a team. Call it for a WCAG scan of up to 10 same-origin public pages when you need a prioritised fix list in German, French, or English. Not legal advice and no compliance guarantee. Price 1.00 USD in USDC on Base.";
}
