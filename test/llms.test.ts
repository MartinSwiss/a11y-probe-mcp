import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PRICES_USD } from "../src/config";
import {
  contrastDescription,
  linksDescription,
  pageDescription,
  pricingDescription,
  reportDescription,
  siteDescription,
} from "../src/payments/bazaar";

describe("llms.txt", () => {
  const text = readFileSync(new URL("../public/llms.txt", import.meta.url), "utf8");

  it("follows the llms.txt heading shape and lists the live origin", () => {
    expect(text.startsWith("# A11y Probe\n")).toBe(true);
    expect(text).toContain("> Automated WCAG accessibility scans for AI agents, paid per call with x402 USDC on Base mainnet.");
    expect(text).toContain("## Tools");
    expect(text).toContain("## Discovery");
    expect(text).toContain("## Repository");
    expect(text).toContain("https://a11y.aiagentpay.cloud/openapi.json");
    expect(text).toContain("https://a11y.aiagentpay.cloud/.well-known/openapi.json");
    expect(text).toContain("https://a11y.aiagentpay.cloud/.well-known/agent.json");
    expect(text).toContain("https://a11y.aiagentpay.cloud/.well-known/agent-card.json");
    expect(text).toContain("https://a11y.aiagentpay.cloud/mcp");
    expect(text).toContain("https://a11y.aiagentpay.cloud/api/v1/");
    expect(text).toContain("https://github.com/MartinSwiss/a11y-probe-mcp");
    expect(text).toContain("57%");
    expect(text).toContain("not legal advice, no compliance guarantee");
  });

  it("lists every tool at the price in src/config.ts", () => {
    expect(text).toContain("get_pricing");
    expect(text).toContain("Free (0 USD)");
    expect(PRICES_USD.get_pricing).toBe(0);
    expect(text).toContain(`scan_page](https://a11y.aiagentpay.cloud/api/v1/scan/page): ${PRICES_USD.scan_page.toFixed(2)} USD`);
    expect(text).toContain(`scan_site](https://a11y.aiagentpay.cloud/api/v1/scan/site): ${PRICES_USD.scan_site.toFixed(2)} USD`);
    expect(text).toContain(`report](https://a11y.aiagentpay.cloud/api/v1/report): ${PRICES_USD.report.toFixed(2)} USD`);
    expect(text).toContain(`check_contrast](https://a11y.aiagentpay.cloud/api/v1/check/contrast): ${PRICES_USD.check_contrast.toFixed(2)} USD`);
    expect(text).toContain(
      `check_links_meta](https://a11y.aiagentpay.cloud/api/v1/check/links-meta): ${PRICES_USD.check_links_meta.toFixed(2)} USD`,
    );
  });
});

describe("tool descriptions", () => {
  it("says what the endpoint does and when to call it, within 500 characters", () => {
    expect(pricingDescription().startsWith("Pricing for WCAG accessibility scans.")).toBe(true);
    expect(pageDescription().startsWith("Run an accessibility (a11y) audit of one public web page before")).toBe(true);
    expect(siteDescription().startsWith("Run an accessibility (a11y) audit of up to 10 pages on one site before")).toBe(true);
    expect(reportDescription().startsWith("Write an accessibility (a11y) report in Markdown before")).toBe(true);
    expect(contrastDescription().startsWith("Check accessibility color contrast against WCAG 2.2 before")).toBe(true);
    expect(linksDescription().startsWith("Check accessibility and SEO metadata on one public page before")).toBe(true);
    const paid = [pageDescription(), siteDescription(), reportDescription(), contrastDescription(), linksDescription()];
    for (const text of [pricingDescription(), ...paid]) {
      expect(text.length).toBeLessThanOrEqual(500);
      expect(text).not.toContain("authorized is true");
      expect(text).not.toContain("settled after");
    }
    for (const text of paid) {
      expect(text).toContain("in USDC on Base");
      expect(text.replaceAll("in USDC on Base", "in USDC on Base or by card").length).toBeLessThanOrEqual(500);
    }
  });
});
