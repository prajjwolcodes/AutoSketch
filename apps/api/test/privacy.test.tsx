// The /privacy page (spec 04 §4): what it promises must match what the code does.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import Privacy, { metadata } from "../app/privacy/page";
import { RATE_LIMIT, RATE_WINDOW_MS } from "../lib/rate-limit";
import { config } from "../proxy";

const text = renderToStaticMarkup(<Privacy />)
  .replace(/<[^>]+>/g, " ")
  .replaceAll("&#x27;", "'")
  .replace(/\s+/g, " ");

describe("privacy page", () => {
  it("is titled, and dated", () => {
    expect(metadata.title).toBe("AutoSketch privacy");
    expect(text).toMatch(/Last updated \d{1,2} \w+ \d{4}/);
  });

  it("says only the word leaves the browser, and nothing while the switch is off", () => {
    expect(text).toContain("Only the word you are asked to draw");
    expect(text).toContain("While the switch is off, the extension sends nothing at all.");
  });

  it("gives the rate limit and how long the IP address is kept, from the code's own values", () => {
    expect(RATE_LIMIT).toBe(60);
    expect(RATE_WINDOW_MS).toBe(60_000);
    expect(text).toContain("limit each address to 60 requests a minute");
    expect(text).toContain("deleted automatically within 60 seconds of your last request");
  });

  it("doesn't claim more than the code does: the host's own logs are named", () => {
    expect(text).toContain("apart from its host's own request logs");
    expect(text).toContain("keeps short-lived request logs");
  });

  it("names the hosting and rate-limit services and links their policies", () => {
    const html = renderToStaticMarkup(<Privacy />);
    expect(html).toContain('href="https://vercel.com/legal/privacy-policy"');
    expect(html).toContain('href="https://upstash.com/trust/privacy.pdf"');
  });

  it("credits Quick, Draw! under CC BY 4.0 and says it isn't affiliated with skribbl.io", () => {
    expect(text).toContain("Quick, Draw! dataset by Google Creative Lab, used under CC BY 4.0");
    expect(text).toContain("not affiliated with skribbl.io or Google");
  });

  it("isn't behind the API's proxy, so it is never rate-limited", () => {
    expect(config.matcher).toBe("/api/:path*");
  });
});
