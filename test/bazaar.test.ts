import { readFileSync } from "node:fs";
import Ajv from "ajv";
import addFormats from "ajv-formats";
import { ResourceInfoSchema } from "@x402/core/schemas";
import { bazaarResourceServerExtension, validateDiscoveryExtension } from "@x402/extensions/bazaar";
import { describe, expect, it } from "vitest";
import { renderReport } from "../src/scan/report";
import type { ScanPageResult, ScanSiteResult } from "../src/scan/types";
import {
  bazaarForHttp,
  bazaarForTool,
  contrastDescription,
  linksDescription,
  pageDescription,
  reportDescription,
  RESOURCE_TAGS,
  resourceListing,
  SERVICE_NAME,
  siteDescription,
  type PaidHttpTool,
} from "../src/payments/bazaar";

const httpPaths = ["/api/v1/check/contrast", "/api/v1/check/links-meta", "/api/v1/scan/page", "/api/v1/scan/site", "/api/v1/report"];
const tools = ["check_contrast", "check_links_meta", "scan_page", "scan_site", "report"] as const;

const descriptions: Record<PaidHttpTool, () => string> = {
  check_contrast: contrastDescription,
  check_links_meta: linksDescription,
  scan_page: pageDescription,
  scan_site: siteDescription,
  report: reportDescription,
};

function outputExample(path: string): { example: Record<string, unknown>; schema: object } {
  const extension = enrich(path) as {
    info: { output: { example: Record<string, unknown> } };
    schema: { properties: { output: { properties: { example: object } } } };
  };
  return { example: extension.info.output.example, schema: extension.schema.properties.output.properties.example };
}

function enrich(path: string) {
  const declared = bazaarForHttp(path).bazaar as Parameters<NonNullable<typeof bazaarResourceServerExtension.enrichDeclaration>>[0];
  return bazaarResourceServerExtension.enrichDeclaration?.(declared, {
    method: "POST",
    adapter: { getPath: () => path },
  });
}

describe("bazaar discovery", () => {
  it("validates HTTP examples, including method POST and authorized true", () => {
    for (const path of httpPaths) {
      const extension = enrich(path) as {
        info: { input: { method?: string; body?: { authorized?: boolean } } };
      };
      expect(extension.info.input.method, path).toBe("POST");
      if (path.endsWith("/check/contrast")) {
        const body = extension.info.input.body as { pairs?: Array<{ foreground?: string }> };
        expect(body.pairs?.[0]?.foreground, path).toBe("#767676");
      } else {
        expect(extension.info.input.body?.authorized, path).toBe(true);
      }
      const result = validateDiscoveryExtension(extension as never);
      expect(result.valid, `${path} ${result.errors?.join("; ")}`).toBe(true);
    }
  });

  it("validates MCP tool examples that include authorized true", () => {
    for (const tool of tools) {
      const extension = bazaarForTool(tool).bazaar as {
        info: { input: { example?: { authorized?: boolean } } };
      };
      if (tool === "check_contrast") {
        const example = extension.info.input.example as { pairs?: unknown[] };
        expect(example.pairs?.length, tool).toBeGreaterThan(0);
      } else {
        expect(extension.info.input.example?.authorized, tool).toBe(true);
      }
      const result = validateDiscoveryExtension(extension as never);
      expect(result.valid, `${tool} ${result.errors?.join("; ")}`).toBe(true);
    }
  });

  it("advertises service metadata and realistic output examples for each HTTP route", () => {
    const ajv = new Ajv({ allErrors: true, strict: false });
    expect(SERVICE_NAME).toBe("A11y Probe");
    expect(SERVICE_NAME.length).toBeLessThanOrEqual(32);
    for (const [index, path] of httpPaths.entries()) {
      const tool = tools[index] as PaidHttpTool;
      const listing = resourceListing(`https://a11y-probe.example${path}`, tool);
      expect(listing.serviceName).toBe("A11y Probe");
      expect(listing.tags).toEqual([...RESOURCE_TAGS[tool]]);
      expect(listing.tags.length).toBeLessThanOrEqual(5);
      for (const tag of listing.tags) {
        expect(tag.length).toBeGreaterThan(0);
        expect(tag.length).toBeLessThanOrEqual(32);
        expect(tag).toMatch(/^[\x20-\x7e]+$/);
      }
      expect(listing.iconUrl).toBe("https://a11y-probe.example/icon.png");
      const parsed = ResourceInfoSchema.safeParse({
        url: `https://a11y-probe.example${path}`,
        description: descriptions[tool](),
        mimeType: "application/json",
        ...listing,
      });
      expect(parsed.success, path).toBe(true);
      const { example, schema } = outputExample(path);
      const validate = ajv.compile(schema);
      expect(validate(example), `${path} ${ajv.errorsText(validate.errors)}`).toBe(true);
      expect(descriptions[tool]().length).toBeLessThanOrEqual(500);
    }
    const page = outputExample("/api/v1/scan/page").example as {
      violations: Array<{ ruleId: string; impact: string; help: string; nodeCount: number }>;
    };
    expect(page.violations).toHaveLength(1);
    expect(page.violations[0]).toMatchObject({
      ruleId: "image-alt",
      impact: "critical",
      help: "Images must have alternative text",
      nodeCount: 1,
    });
    const contrast = outputExample("/api/v1/check/contrast").example as {
      pairs: Array<{ aa: { normal: boolean }; aaa: { normal: boolean }; ratio: number }>;
    };
    expect(contrast.pairs[0]?.ratio).toBe(4.54);
    expect(contrast.pairs[0]?.aa).toEqual({ normal: true, large: true });
    expect(contrast.pairs[0]?.aaa).toEqual({ normal: false, large: true });
    expect(RESOURCE_TAGS.check_contrast).not.toContain("axe-core");
    expect(RESOURCE_TAGS.check_links_meta).not.toContain("axe-core");
    expect(RESOURCE_TAGS.scan_page).toContain("axe-core");
    expect(RESOURCE_TAGS.scan_site).toContain("axe-core");
    expect(RESOURCE_TAGS.report).toContain("axe-core");
    expect(resourceListing("http://127.0.0.1/api/v1/scan/page", "scan_page").iconUrl).toBeUndefined();
    expect(resourceListing("http://localhost/api/v1/scan/page", "scan_page").iconUrl).toBeUndefined();
  });

  it("uses a report example that matches the Markdown renderer", () => {
    const example = outputExample("/api/v1/report").example as { markdown: string };
    const page = outputExample("/api/v1/scan/page").example as unknown as ScanPageResult;
    const site = outputExample("/api/v1/scan/site").example as unknown as ScanSiteResult;
    expect(example.markdown).toBe(renderReport({ ...site, pages: [page] }, "en"));
    expect(example.markdown).toContain("not legal advice, no compliance guarantee");
  });
});

describe("server.json", () => {
  it("matches the MCP registry schema, including the website URL", async () => {
    const schema = (await fetch("https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json").then((response) =>
      response.json(),
    )) as object;
    const manifest = JSON.parse(readFileSync(new URL("../server.json", import.meta.url), "utf8")) as { websiteUrl?: string };
    const ajv = new Ajv({ allErrors: true, strict: false });
    addFormats(ajv);
    const validate = ajv.compile(schema);
    expect(validate(manifest), ajv.errorsText(validate.errors)).toBe(true);
    expect(manifest.websiteUrl).toBe("https://a11y.aiagentpay.cloud/");
  });
});
