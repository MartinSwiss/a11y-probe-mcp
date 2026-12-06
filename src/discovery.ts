/**
 * Paths agents use to find this Worker. The HTML landing page is an asset;
 * these JSON documents are served by the Worker, so wrangler.jsonc lists
 * them in run_worker_first.
 */

export const OPENAPI_PATH = "/openapi.json";
export const OPENAPI_WELL_KNOWN_PATH = "/.well-known/openapi.json";
export const AGENT_CARD_PATH = "/.well-known/agent.json";
/** Current A2A well-known URI. Same document as AGENT_CARD_PATH. */
export const AGENT_CARD_WELL_KNOWN_PATH = "/.well-known/agent-card.json";

export const DISCOVERY_LINK = [
  `<${OPENAPI_PATH}>; rel="service-desc"; type="application/json"`,
  `<${OPENAPI_WELL_KNOWN_PATH}>; rel="service-desc"; type="application/json"`,
  `<${AGENT_CARD_PATH}>; rel="describedby"; type="application/json"`,
  `<${AGENT_CARD_WELL_KNOWN_PATH}>; rel="describedby"; type="application/json"`,
].join(", ");

export function isOpenApiPath(pathname: string): boolean {
  return pathname === OPENAPI_PATH || pathname === OPENAPI_WELL_KNOWN_PATH;
}

export function isAgentCardPath(pathname: string): boolean {
  return pathname === AGENT_CARD_PATH || pathname === AGENT_CARD_WELL_KNOWN_PATH;
}
