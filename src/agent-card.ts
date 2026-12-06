import {
  COVERAGE_NOTE,
  PRICES_USD,
  PRODUCT,
  type PaidToolName,
} from "./config";
import { OPENAPI_PATH } from "./discovery";

/**
 * A2A Agent Card, following the fields in section 4.4 of
 * https://a2a-protocol.org/latest/specification/ (supportedInterfaces,
 * not the removed top-level url). The current well-known URI is
 * /.well-known/agent-card.json. /.well-known/agent.json serves the same
 * document.
 *
 * This Worker speaks MCP Streamable HTTP and the REST API. It does not
 * implement A2A task methods, so supportedInterfaces uses the MCP transport
 * URI rather than JSONRPC, GRPC, or HTTP+JSON.
 *
 * protocolVersion is the MCP revision advertised by the installed
 * @modelcontextprotocol/sdk (LATEST_PROTOCOL_VERSION). A test locks that.
 */
export const MCP_PROTOCOL_VERSION = "2025-11-25";

const MCP_TRANSPORT = `https://modelcontextprotocol.io/specification/${MCP_PROTOCOL_VERSION}/basic/transports`;

/** Fields the current AgentCard message allows. Tests reject anything else. */
export const AGENT_CARD_FIELDS = [
  "name",
  "description",
  "supportedInterfaces",
  "provider",
  "version",
  "documentationUrl",
  "capabilities",
  "securitySchemes",
  "securityRequirements",
  "defaultInputModes",
  "defaultOutputModes",
  "skills",
  "signatures",
  "iconUrl",
] as const;

export const AGENT_INTERFACE_FIELDS = ["url", "protocolBinding", "tenant", "protocolVersion"] as const;
export const AGENT_PROVIDER_FIELDS = ["url", "organization"] as const;
export const AGENT_CAPABILITY_FIELDS = ["streaming", "pushNotifications", "extensions", "extendedAgentCard"] as const;
export const AGENT_SKILL_FIELDS = [
  "id",
  "name",
  "description",
  "tags",
  "examples",
  "inputModes",
  "outputModes",
  "securityRequirements",
] as const;

export interface AgentInterface {
  url: string;
  protocolBinding: string;
  protocolVersion: string;
}

export interface AgentSkill {
  id: string;
  name: string;
  description: string;
  tags: string[];
  examples?: string[];
  outputModes?: string[];
}

export interface AgentCard {
  name: string;
  description: string;
  supportedInterfaces: AgentInterface[];
  provider: { organization: string; url: string };
  version: string;
  documentationUrl: string;
  capabilities: { streaming: boolean; pushNotifications: boolean };
  defaultInputModes: string[];
  defaultOutputModes: string[];
  skills: AgentSkill[];
}

function networkLabel(network: string): string {
  if (network === "eip155:8453") return "Base";
  if (network === "eip155:84532") return "Base Sepolia";
  return network;
}

function usd(tool: PaidToolName): string {
  const amount = PRICES_USD[tool];
  return amount === 0 ? "0 USD" : `${amount.toFixed(2)} USD`;
}

export function buildAgentCard(input: { origin: string; network: string }): AgentCard {
  const origin = input.origin.replace(/\/$/, "");
  const mcp = `${origin}/mcp`;
  const openapi = `${origin}${OPENAPI_PATH}`;
  const chain = networkLabel(input.network);
  return {
    name: PRODUCT.name,
    description:
      `Automated WCAG accessibility scans for AI agents, paid per call with x402 USDC on ${chain} (${input.network}). ` +
      `Call MCP Streamable HTTP at ${mcp}. The REST API is described by ${openapi}. ` +
      `This card is for discovery: the service does not accept A2A task messages. ` +
      `${COVERAGE_NOTE} A report is a template: not legal advice, no compliance guarantee.`,
    supportedInterfaces: [
      {
        url: mcp,
        protocolBinding: MCP_TRANSPORT,
        protocolVersion: MCP_PROTOCOL_VERSION,
      },
    ],
    provider: {
      organization: "Martin Ma",
      url: `${origin}/legal/imprint`,
    },
    version: PRODUCT.version,
    documentationUrl: openapi,
    capabilities: {
      streaming: false,
      pushNotifications: false,
    },
    defaultInputModes: ["application/json"],
    defaultOutputModes: ["application/json"],
    skills: [
      {
        id: "get_pricing",
        name: "Pricing",
        description: `Prices, limits, standards, and links to the terms and privacy notice. HTTP GET /api/v1/pricing. ${COVERAGE_NOTE} Price ${usd("get_pricing")}.`,
        tags: ["accessibility", "pricing"],
        examples: ["What does a page scan cost?"],
      },
      {
        id: "check_contrast",
        name: "Color contrast",
        description:
          `Color contrast check (WCAG 2.2 AA and AAA) for 1 to 50 caller-supplied color pairs. No page is fetched. ` +
          `HTTP POST /api/v1/check/contrast. Price ${usd("check_contrast")}, settled with x402 after a successful check.`,
        tags: ["accessibility", "WCAG", "color contrast"],
        examples: ["Does #767676 on white meet WCAG AA?"],
      },
      {
        id: "check_links_meta",
        name: "Links and meta",
        description:
          `Title, meta description, language, viewport, canonical, h1 count, and Open Graph tags for one public page, then up to 50 links on that page. No further crawl. ` +
          `HTTP POST /api/v1/check/links-meta. authorized must be true. Price ${usd("check_links_meta")}, settled with x402 after a successful check.`,
        tags: ["accessibility", "links"],
        examples: ["Check links and meta tags on a public page."],
      },
      {
        id: "scan_page",
        name: "Page audit",
        description:
          `WCAG accessibility audit of one public web page. Returns rule ids, impact, WCAG tags, help, up to three selectors, and a short HTML snippet. Default standard wcag22aa. ` +
          `HTTP POST /api/v1/scan/page. authorized must be true. Price ${usd("scan_page")}, settled with x402 after a successful scan. ${COVERAGE_NOTE}`,
        tags: ["accessibility", "WCAG", "a11y audit"],
        examples: ["Audit one public page against WCAG 2.2 AA."],
      },
      {
        id: "scan_site",
        name: "Site audit",
        description:
          `WCAG accessibility audit of up to 10 same-origin pages, starting from start_url, plus the top issues. ` +
          `HTTP POST /api/v1/scan/site. authorized must be true. Price ${usd("scan_site")}, settled with x402 after a successful scan. ${COVERAGE_NOTE}`,
        tags: ["accessibility", "WCAG", "a11y audit"],
        examples: ["Audit up to 10 pages on one origin."],
      },
      {
        id: "report",
        name: "Markdown report",
        description:
          `Markdown accessibility report in German, French, or English from a same-origin scan of up to 10 pages, with a prioritised fix list. Not legal advice and no compliance guarantee. ` +
          `HTTP POST /api/v1/report returns JSON with a markdown string. The MCP tool returns the markdown text. Price ${usd("report")}, settled with x402 after a successful scan.`,
        tags: ["accessibility", "WCAG", "a11y audit"],
        examples: ["Write an English Markdown accessibility report for a public site."],
        outputModes: ["application/json", "text/markdown"],
      },
    ],
  };
}
