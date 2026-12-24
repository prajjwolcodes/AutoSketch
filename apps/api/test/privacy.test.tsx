// The /privacy page (spec 04 §4): what it promises must match what the code does.
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { MISSED_WORDS_LIMIT } from "@autosketch/shared";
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

  it("says only the offered words and the word to draw leave the browser, only while on", () => {
    expect(text).toContain(
      "Only the words you are offered and the word you are asked to draw , and only while the switch is on.",
    );
    expect(text).toContain("the 1 to 5 words skribbl.io offers you");
    expect(text).toContain("when it is your turn, the word you are drawing");
    expect(text).toContain("While the switch is off, the extension sends nothing at all.");
  });

  it("says the same as the PRD's NFR6 (spec 07 §8)", () => {
    const prd = readFileSync(new URL("../../../docs/PRD.md", import.meta.url), "utf8");
    const nfr6 = prd.match(/^- NFR6\.[\s\S]*?(?=^- NFR7\.|^## )/m)?.[0].replace(/\s+/g, " ") ?? "";
    expect(nfr6).toContain("the only data sent off-device is the word being drawn");
    expect(nfr6).toContain(
      "the 1–5 words offered while the user chooses, only while the switch is ON",
    );
    // The page: the same two kinds of data, the same count, only while on.
    expect(text).toContain("the word you are drawing");
    expect(text).toContain("1 to 5 words");
    expect(text).toContain("only while the switch is on");
  });

  it("says the missed-words list stays on the device, with the extension's own limit", () => {
    expect(MISSED_WORDS_LIMIT).toBe(100);
    expect(text).toContain("A list of up to 100 words AutoSketch couldn't draw (missed words)");
    expect(text).toContain("It stays on this device and is never sent anywhere.");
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

  it("states that it complies with Chrome's Limited Use rules, as Chrome asks, and links them", () => {
    expect(text).toMatch(
      /AutoSketch's use of the data described on this page complies with the Chrome Web Store User Data Policy, including the Limited Use requirements ?\./,
    );
    expect(renderToStaticMarkup(<Privacy />)).toContain(
      'href="https://developer.chrome.com/docs/webstore/program-policies/limited-use"',
    );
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
