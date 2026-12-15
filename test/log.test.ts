import { afterEach, describe, expect, it, vi } from "vitest";
import { callerUserAgent, logPayment, type PaymentLog } from "../src/log";

const IP = "203.0.113.50";
const FORWARDED = "198.51.100.22";

function request(headers: Record<string, string> = {}): Request {
  return new Request("https://a11y-probe.example/api/v1/scan/page", {
    method: "POST",
    headers,
  });
}

function entry(ua: string | null): PaymentLog {
  return {
    timestamp: "2026-11-18T12:00:00.000Z",
    tool: "scan_page",
    price: 0.05,
    tx: "0xtesthash",
    payer: "0x1111111111111111111111111111111111111111",
    domainHash: "abc123",
    ua,
  };
}

describe("payment log user agent", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("truncates the User-Agent to 200 characters and strips control characters", () => {
    const lines: string[] = [];
    vi.spyOn(console, "log").mockImplementation((line) => {
      if (typeof line === "string") lines.push(line);
    });
    const visible = `directory-bot/1.2 ${"x".repeat(220)}`;
    const raw = `dir\u0000ectory-bot/1.2\t\n\r\u007F ${"x".repeat(220)}\u009F`;
    // Header values with NUL and newlines are rejected by the Fetch Headers class.
    // The log still strips them when the runtime hands the raw field through.
    const header = { headers: { get: (name: string) => (name === "user-agent" ? raw : IP) } } as Request;
    expect(callerUserAgent(header)).toBe(visible.slice(0, 200));
    logPayment(entry(raw));
    const parsed = JSON.parse(lines[0] ?? "{}") as { ua?: string };
    expect(parsed.ua).toHaveLength(200);
    expect(parsed.ua).toBe(visible.slice(0, 200));
    expect(parsed.ua).not.toMatch(/[\u0000-\u001F\u007F-\u009F]/);
    expect(lines[0]).not.toContain(IP);
  });

  it("logs null when the User-Agent header is missing and does not log an IP", () => {
    const lines: string[] = [];
    vi.spyOn(console, "log").mockImplementation((line) => {
      if (typeof line === "string") lines.push(line);
    });
    const missing = callerUserAgent(
      request({
        "cf-connecting-ip": IP,
        "x-forwarded-for": FORWARDED,
        "x-real-ip": "192.0.2.10",
      }),
    );
    expect(missing).toBeNull();
    logPayment({
      ...entry(missing),
      // A caller must not be able to add an address by passing an extra field.
      ip: IP,
    } as PaymentLog & { ip: string });
    expect(lines).toHaveLength(1);
    const parsed = JSON.parse(lines[0] ?? "{}") as Record<string, unknown>;
    expect(parsed.ua).toBeNull();
    expect(parsed).not.toHaveProperty("ip");
    const text = lines[0] ?? "";
    expect(text).not.toContain(IP);
    expect(text).not.toContain(FORWARDED);
    expect(text).not.toContain("192.0.2.10");
    expect(Object.keys(parsed).sort()).toEqual(
      ["domainHash", "payer", "price", "timestamp", "tool", "tx", "ua"].sort(),
    );
  });

  it("keeps a short User-Agent and still omits the client IP", () => {
    const lines: string[] = [];
    vi.spyOn(console, "log").mockImplementation((line) => {
      if (typeof line === "string") lines.push(line);
    });
    const ua = callerUserAgent(
      request({
        "user-agent": "tester-bot/0.1",
        "cf-connecting-ip": IP,
      }),
    );
    logPayment(entry(ua));
    const parsed = JSON.parse(lines[0] ?? "{}") as { ua?: string };
    expect(parsed.ua).toBe("tester-bot/0.1");
    expect(lines[0]).not.toContain(IP);
  });
});
