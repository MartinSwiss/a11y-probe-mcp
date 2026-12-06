import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LATEST_PROTOCOL_VERSION } from "@modelcontextprotocol/sdk/types.js";
import { createApp } from "../src/app";
import {
  AGENT_CAPABILITY_FIELDS,
  AGENT_CARD_FIELDS,
  AGENT_INTERFACE_FIELDS,
  AGENT_PROVIDER_FIELDS,
  AGENT_SKILL_FIELDS,
  MCP_PROTOCOL_VERSION,
  type AgentCard,
} from "../src/agent-card";
import type { ContrastPairResult } from "../src/check/contrast";
import type { LinkCheck, LinksMetaResult } from "../src/check/links";
import { LIMITS, PRICES_USD, getPricing } from "../src/config";
import { AGENT_CARD_PATH, AGENT_CARD_WELL_KNOWN_PATH, OPENAPI_PATH, OPENAPI_WELL_KNOWN_PATH, isAgentCardPath, isOpenApiPath } from "../src/discovery";
import type { ReportHttpResult } from "../src/openapi";
import type { SettledPayment } from "../src/payments/gate";
import { isInputFailure, readPaidRequest } from "../src/preflight";
import type { ImpactSummary, ScanPageResult, ScanSiteResult, TopIssue, Violation } from "../src/scan/types";

const PAY_TO = "0x4C1265A4c0e7128aa71513080988dD609f3fDC32";

function env(network: string): Env {
  return { PAY_TO, X402_NETWORK: network } as Env;
}

async function fetchApp(url: string, network = "eip155:8453", method = "GET"): Promise<Response> {
  const app = createApp();
  if (!app.fetch) throw new Error("missing fetch");
  return app.fetch(new Request(url, { method }) as never, env(network), {} as ExecutionContext);
}

interface SchemaNode {
  properties?: Record<string, SchemaNode>;
  required?: string[];
  items?: SchemaNode;
  const?: unknown;
  maxItems?: number;
  maximum?: number;
}

interface PaymentInfo {
  price: { mode: string; currency: string; amount: string };
  protocols: Array<{ x402?: Record<string, unknown> }>;
}

interface Operation {
  description?: string;
  "x-pricing"?: { price: number; currency: string };
  "x-payment-info"?: PaymentInfo;
  security?: unknown[];
  parameters?: Array<{ $ref?: string }>;
  requestBody?: { content: { "application/json": { example?: unknown } } };
  responses: Record<string, { headers?: Record<string, unknown> }>;
}

interface OpenApiDoc {
  openapi: string;
  info: { description: string; version: string; "x-guidance"?: string; contact?: { email?: string } };
  servers: Array<{ url: string }>;
  paths: Record<string, Record<string, Operation>>;
  components: {
    schemas: Record<string, SchemaNode>;
    parameters: Record<string, { name: string; in: string }>;
    headers: Record<string, { description?: string }>;
  };
}

const PRICED = [
  { method: "get", path: "/api/v1/pricing", tool: "get_pricing" },
  { method: "post", path: "/api/v1/check/contrast", tool: "check_contrast" },
  { method: "post", path: "/api/v1/check/links-meta", tool: "check_links_meta" },
  { method: "post", path: "/api/v1/scan/page", tool: "scan_page" },
  { method: "post", path: "/api/v1/scan/site", tool: "scan_site" },
  { method: "post", path: "/api/v1/report", tool: "report" },
] as const;

function keysOf(schema: SchemaNode | undefined): string[] {
  return Object.keys(schema?.properties ?? {}).sort();
}

function expectKeys(schema: SchemaNode | undefined, sample: object): void {
  const keys = Object.keys(sample).sort();
  expect(keysOf(schema)).toEqual(keys);
  expect([...(schema?.required ?? [])].sort()).toEqual(keys);
}

describe("discovery documents", () => {
  it("serves OpenAPI and the agent card as JSON", async () => {
    const specResponse = await fetchApp(`https://a11y-probe.example${OPENAPI_PATH}`);
    expect(specResponse.status).toBe(200);
    expect(specResponse.headers.get("content-type")).toMatch(/application\/json/);
    expect(specResponse.headers.get("link")).toContain('</openapi.json>; rel="service-desc"');
    expect(specResponse.headers.get("link")).toContain('</.well-known/agent.json>; rel="describedby"');

    const spec = (await specResponse.json()) as OpenApiDoc;
    expect(spec.openapi).toBe("3.1.0");
    expect(spec.servers[0]?.url).toBe("https://a11y-probe.example");
    expect(spec.info.description).toContain("eip155:8453");
    expect(spec.info.description).toContain("payment-signature");
    expect(spec.info.description).toContain("x-payment");
    expect(spec.info.description).toContain("payment-required");
    expect(spec.info.description).toContain("payment-response");
    expect(spec.info.version).toBe("0.1.0");

    const alias = await fetchApp(`https://a11y-probe.example${OPENAPI_WELL_KNOWN_PATH}`);
    expect(alias.status).toBe(200);
    expect(alias.headers.get("content-type")).toMatch(/application\/json/);
    expect(await alias.json()).toEqual(spec);

    const cardResponse = await fetchApp(`https://a11y-probe.example${AGENT_CARD_PATH}`);
    expect(cardResponse.status).toBe(200);
    expect(cardResponse.headers.get("content-type")).toMatch(/application\/json/);
    const card = (await cardResponse.json()) as AgentCard;
    expect(card.name).toBe("A11y Probe");
    expect(card.documentationUrl).toBe("https://a11y-probe.example/openapi.json");
    expect(card.supportedInterfaces[0]?.url).toBe("https://a11y-probe.example/mcp");
    expect(card.description).toContain("https://a11y-probe.example/mcp");
    expect(card.description).toContain("https://a11y-probe.example/openapi.json");
    expect(card.description).toContain("on Base (eip155:8453)");
    expect(card.description).not.toContain("Sepolia");
    expect(card.description).toContain("57%");
    expect(card.description).toContain("no compliance guarantee");

    const current = await fetchApp(`https://a11y-probe.example${AGENT_CARD_WELL_KNOWN_PATH}`);
    expect(current.status).toBe(200);
    expect(current.headers.get("content-type")).toMatch(/application\/json/);
    expect(await current.json()).toEqual(card);

    const sepolia = (await (await fetchApp(`https://a11y-probe.example${AGENT_CARD_PATH}`, "eip155:84532")).json()) as AgentCard;
    expect(sepolia.description).toContain("on Base Sepolia (eip155:84532)");

    const missing = await fetchApp("https://a11y-probe.example/openapi.json", "eip155:8453", "POST");
    expect(missing.status).toBe(404);

    const root = (await (await fetchApp("https://a11y-probe.example/")).json()) as {
      openapi: string;
      agentCard: string;
      mcp: string;
    };
    expect(root.openapi).toBe("/openapi.json");
    expect(root.agentCard).toBe("/.well-known/agent.json");
    expect(root.mcp).toBe("/mcp");
  });

  it("lists every Worker route except MCP and the asset home page, at the config price", async () => {
    const spec = (await (await fetchApp("https://a11y-probe.example/openapi.json")).json()) as OpenApiDoc;
    const source = readFileSync(new URL("../src/app.ts", import.meta.url), "utf8");
    const mounted = [...source.matchAll(/url\.pathname === "([^"]+)"/g)].map((match) => match[1] ?? "");
    const documented = [...new Set(mounted.filter((path) => path !== "/" && path !== "/mcp"))].sort();
    expect(Object.keys(spec.paths).sort()).toEqual(documented);
    expect(isOpenApiPath("/openapi.json")).toBe(true);
    expect(isAgentCardPath("/.well-known/agent.json")).toBe(true);

    for (const route of PRICED) {
      const operation = spec.paths[route.path]?.[route.method];
      expect(operation, route.path).toBeTruthy();
      expect(operation?.["x-pricing"]).toEqual({ price: PRICES_USD[route.tool], currency: "USD" });
      if (PRICES_USD[route.tool] === 0) {
        expect(operation?.description).toContain("0 USD");
      } else {
        expect(operation?.description).toContain(PRICES_USD[route.tool].toFixed(2));
      }
    }

    expect(spec.info["x-guidance"]).toContain("GET /api/v1/pricing is free");
    expect(spec.info["x-guidance"]).toContain("payment-signature");
    expect(spec.info["x-guidance"]).toContain("402");
    expect(spec.info["x-guidance"]).toContain("/mcp");
    for (const route of PRICED) {
      if (PRICES_USD[route.tool] === 0) continue;
      expect(spec.info["x-guidance"]).toContain(route.path);
      expect(spec.info["x-guidance"]).toContain(PRICES_USD[route.tool].toFixed(2));
    }
    expect(spec.info.contact?.email).toBe("kontakt@aiagentpay.cloud");

    expect(spec.paths["/openapi.json"]?.get?.["x-pricing"]).toEqual({ price: 0, currency: "USD" });
    expect(spec.paths["/.well-known/agent.json"]?.get?.["x-pricing"]).toEqual({ price: 0, currency: "USD" });

    for (const route of PRICED) {
      const operation = spec.paths[route.path]?.[route.method];
      if (PRICES_USD[route.tool] === 0) {
        expect(operation?.security).toEqual([]);
        expect(operation?.["x-payment-info"]).toBeUndefined();
        continue;
      }
      expect(operation?.["x-payment-info"]).toEqual({
        price: { mode: "fixed", currency: "USD", amount: PRICES_USD[route.tool].toFixed(6) },
        protocols: [{ x402: {} }],
      });
      expect(Number(operation?.["x-payment-info"]?.price.amount)).toBe(PRICES_USD[route.tool]);
      expect(operation?.responses["402"]).toBeTruthy();
      expect(operation?.security).toBeUndefined();
    }
    for (const path of ["/openapi.json", "/.well-known/openapi.json", "/.well-known/agent.json", "/.well-known/agent-card.json"]) {
      const operation = spec.paths[path]?.get;
      expect(operation?.security, path).toEqual([]);
      expect(operation?.["x-payment-info"], path).toBeUndefined();
    }
    expect(spec.components.parameters.PaymentSignature?.name).toBe("payment-signature");
    expect(spec.components.parameters.XPayment?.name).toBe("x-payment");
    expect(spec.components.headers.PaymentRequired?.description).toContain("base64");
    expect(spec.components.headers.PaymentResponse?.description).toContain("transaction");
    const paid = spec.paths["/api/v1/scan/page"]?.post;
    expect(paid?.parameters?.map((item) => item.$ref)).toEqual([
      "#/components/parameters/PaymentSignature",
      "#/components/parameters/XPayment",
    ]);
    expect(paid?.responses["402"]?.headers?.["payment-required"]).toBeTruthy();
    expect(paid?.responses["200"]?.headers?.["payment-response"]).toBeTruthy();
    expect(JSON.stringify(spec).toLowerCase()).not.toContain("axe");
    expect(JSON.stringify(spec)).not.toContain("STRIPE");
  });

  it("matches request examples and response fields to the source types", async () => {
    const spec = (await (await fetchApp("https://a11y-probe.example/openapi.json")).json()) as OpenApiDoc;
    const schemas = spec.components.schemas;

    const contrast = {
      pairs: [{ foreground: "#000000", background: "#ffffff", fontSizePx: 16, bold: true }],
      fontSizePx: 16,
      bold: false,
    };
    const links = { url: "https://example.com/", authorized: true as const };
    const page = { url: "https://example.com/", standard: "wcag22aa" as const, authorized: true as const };
    const site = { start_url: "https://example.com/", max_pages: 1, standard: "wcag22aa" as const, authorized: true as const };
    const report = { ...site, language: "en" as const };
    for (const [tool, example] of [
      ["check_contrast", contrast],
      ["check_links_meta", links],
      ["scan_page", page],
      ["scan_site", site],
      ["report", report],
    ] as const) {
      expect(isInputFailure(readPaidRequest(tool, example)), tool).toBe(false);
    }
    expect(spec.paths["/api/v1/check/contrast"]?.post?.requestBody?.content["application/json"].example).toEqual(
      expect.objectContaining({ pairs: expect.any(Array) }),
    );
    const published = spec.paths["/api/v1/scan/page"]?.post?.requestBody?.content["application/json"].example;
    expect(isInputFailure(readPaidRequest("scan_page", published))).toBe(false);
    expect(isInputFailure(readPaidRequest("check_links_meta", spec.paths["/api/v1/check/links-meta"]?.post?.requestBody?.content["application/json"].example))).toBe(false);
    expect(isInputFailure(readPaidRequest("scan_site", spec.paths["/api/v1/scan/site"]?.post?.requestBody?.content["application/json"].example))).toBe(false);
    expect(isInputFailure(readPaidRequest("report", spec.paths["/api/v1/report"]?.post?.requestBody?.content["application/json"].example))).toBe(false);
    expect(isInputFailure(readPaidRequest("check_contrast", spec.paths["/api/v1/check/contrast"]?.post?.requestBody?.content["application/json"].example))).toBe(false);

    const tooMany = {
      pairs: Array.from({ length: 51 }, () => ({ foreground: "#000000", background: "#ffffff" })),
    };
    expect(isInputFailure(readPaidRequest("check_contrast", tooMany))).toBe(true);
    expect(schemas.ContrastRequest?.properties?.pairs?.maxItems).toBe(50);
    expect(schemas.SiteRequest?.properties?.max_pages?.maximum).toBe(LIMITS.maxPagesPerCall);
    expect(schemas.PageResult?.properties?.violations?.items?.properties?.selectors?.maxItems).toBe(LIMITS.selectorsPerViolation);

    const pair = {
      foreground: "#767676",
      background: "#ffffff",
      ratio: 4.54,
      aa: { normal: true, large: true },
      aaa: { normal: false, large: true },
      nonText: true,
      suggestion: null,
    } satisfies ContrastPairResult;
    expectKeys(schemas.ContrastResult?.properties?.pairs?.items, pair);
    expectKeys(schemas.ContrastResult?.properties?.pairs?.items?.properties?.aa, pair.aa);

    const link = { href: "https://example.com/", status: 200, broken: false, blocked: false } satisfies LinkCheck;
    expectKeys(schemas.LinksResult?.properties?.links?.items, link);
    const linksResult = {
      url: "https://example.com/",
      title: "",
      metaDescription: "",
      metaDescriptionLength: 0,
      lang: "",
      viewport: "",
      canonical: "",
      h1Count: 0,
      ogTitle: "",
      ogDescription: "",
      linksChecked: 0,
      links: [],
    } satisfies LinksMetaResult;
    expectKeys(schemas.LinksResult, linksResult);

    const violation = {
      ruleId: "image-alt",
      impact: "critical",
      wcagTags: ["wcag2a"],
      help: "Images must have alternative text",
      helpUrl: "https://example.com/rules/image-alt",
      nodeCount: 1,
      selectors: ["img"],
      html: "<img>",
    } satisfies Violation;
    expectKeys(schemas.PageResult?.properties?.violations?.items, violation);
    const summary = { critical: 1, serious: 0, moderate: 0, minor: 0 } satisfies ImpactSummary;
    expectKeys(schemas.PageResult?.properties?.summary, summary);
    const pageResult = {
      url: "https://example.com/",
      standard: "wcag22aa",
      summary,
      violations: [violation],
      incompleteCount: 0,
      passCount: 1,
      engineVersion: "4.11.0",
      timestamp: "2026-11-18T12:00:00.000Z",
    } satisfies ScanPageResult;
    expectKeys(schemas.PageResult, pageResult);

    const topIssue = {
      ruleId: "image-alt",
      impact: null,
      help: "Images must have alternative text",
      helpUrl: "https://example.com/rules/image-alt",
      pageCount: 1,
      nodeCount: 1,
    } satisfies TopIssue;
    expectKeys(schemas.SiteResult?.properties?.topIssues?.items, topIssue);
    const siteResult = {
      startUrl: "https://example.com/",
      standard: "wcag22aa",
      pagesScanned: 1,
      pages: [pageResult],
      topIssues: [topIssue],
      skipped: [{ url: "https://example.com/secret", reason: "robots" }],
      engineVersion: "4.11.0",
      timestamp: "2026-11-18T12:00:00.000Z",
    } satisfies ScanSiteResult;
    expectKeys(schemas.SiteResult, siteResult);
    expectKeys(schemas.SiteResult?.properties?.skipped?.items, siteResult.skipped[0] ?? { url: "", reason: "robots" });

    const reportResult = { markdown: "not legal advice, no compliance guarantee" } satisfies ReportHttpResult;
    expectKeys(schemas.ReportResult, reportResult);
    const receipt = { transaction: "0xabc", network: "eip155:8453", payer: "0x111" } satisfies SettledPayment;
    expectKeys(schemas.SettlementReceipt, receipt);

    const pricing = getPricing();
    expectKeys(schemas.Pricing, pricing);
    expectKeys(schemas.Pricing?.properties?.limits, pricing.limits);
    expectKeys(schemas.Pricing?.properties?.links, pricing.links);
    expectKeys(schemas.Pricing?.properties?.prices, PRICES_USD);
    for (const [tool, price] of Object.entries(PRICES_USD)) {
      expect(schemas.Pricing?.properties?.prices?.properties?.[tool]?.const).toBe(price);
    }
  });

  it("keeps the agent card inside the current A2A fields", async () => {
    expect(MCP_PROTOCOL_VERSION).toBe(LATEST_PROTOCOL_VERSION);
    const card = (await (await fetchApp(`https://a11y-probe.example${AGENT_CARD_PATH}`)).json()) as AgentCard;
    expectAllowed(card, AGENT_CARD_FIELDS);
    expect(card.supportedInterfaces.length).toBeGreaterThan(0);
    for (const entry of card.supportedInterfaces) {
      expectAllowed(entry, AGENT_INTERFACE_FIELDS);
      expect(entry.protocolVersion).toBe(MCP_PROTOCOL_VERSION);
      expect(entry.protocolBinding).toBe(
        `https://modelcontextprotocol.io/specification/${MCP_PROTOCOL_VERSION}/basic/transports`,
      );
    }
    expectAllowed(card.provider, AGENT_PROVIDER_FIELDS);
    expect(card.provider.organization).toBe("Martin Ma");
    expect(card.provider.url).toBe("https://a11y-probe.example/legal/imprint");
    expectAllowed(card.capabilities, AGENT_CAPABILITY_FIELDS);
    expect(card.capabilities.streaming).toBe(false);
    expect(card.capabilities.pushNotifications).toBe(false);
    expect(card.defaultInputModes).toEqual(["application/json"]);
    expect(card.defaultOutputModes).toEqual(["application/json"]);
    expect(card.version).toBe("0.1.0");

    const tags = new Set<string>();
    const ids = card.skills.map((skill) => skill.id);
    expect(ids).toEqual(["get_pricing", "check_contrast", "check_links_meta", "scan_page", "scan_site", "report"]);
    for (const skill of card.skills) {
      expectAllowed(skill, AGENT_SKILL_FIELDS);
      expect(skill.id.length).toBeGreaterThan(0);
      expect(skill.name.length).toBeGreaterThan(0);
      expect(skill.description.length).toBeGreaterThan(0);
      expect(skill.tags.length).toBeGreaterThan(0);
      for (const tag of skill.tags) tags.add(tag);
      const tool = skill.id as keyof typeof PRICES_USD;
      const amount = PRICES_USD[tool];
      expect(skill.description).toContain(amount === 0 ? "0 USD" : amount.toFixed(2));
    }
    expect(tags.has("accessibility")).toBe(true);
    expect(tags.has("WCAG")).toBe(true);
    expect(tags.has("color contrast")).toBe(true);
    expect(tags.has("a11y audit")).toBe(true);
    expect(card.skills.find((skill) => skill.id === "report")?.outputModes).toEqual(["application/json", "text/markdown"]);
  });
});

function expectAllowed(value: object, allowed: readonly string[]): void {
  for (const key of Object.keys(value)) {
    expect(allowed).toContain(key);
  }
}
