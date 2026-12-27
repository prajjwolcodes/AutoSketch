// The welcome page (docs/specs/05-extension-ui.md §4, T5.5): the real markup and its script.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { DEFAULT_API_BASE } from "../src/api-base";
import welcomeHtml from "../src/entrypoints/welcome/index.html?raw";
import { iconArtists, iconCreditText } from "../src/popup/credits";
import { stubCommands } from "./fixtures/browser-stubs";

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function loadMarkup(): void {
  const parsed = new DOMParser().parseFromString(welcomeHtml, "text/html");
  for (const script of parsed.querySelectorAll("script")) script.remove();
  document.body.replaceChildren(...parsed.body.childNodes);
}

/** Runs entrypoints/welcome/main.ts afresh against the loaded markup. */
async function runScript(): Promise<void> {
  vi.resetModules();
  await import("../src/entrypoints/welcome/main");
  await flush();
}

const text = () => document.body.textContent?.replace(/\s+/g, " ") ?? "";

beforeEach(() => {
  fakeBrowser.reset();
  loadMarkup();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("welcome page", () => {
  it("says what it does, that the switch starts off, and how to switch it", () => {
    expect(text()).toContain(
      "When it's your turn to draw on skribbl.io, AutoSketch draws the word for you",
    );
    expect(text()).toContain("AutoSketch starts off");
    expect(text()).toContain("ON badge");
  });

  it("says what it can draw: how many words, the green outline, Combination, another", () => {
    const how = document.querySelector("#how-heading")?.parentElement?.textContent ?? "";
    const said = how.replace(/\s+/g, " ");
    expect(said).toContain("It can draw about 2,550 of skribbl.io's 3,700 words.");
    expect(said).toContain("about 97% of your turns offer one it can draw");
    expect(said).toContain("it outlines those in green. You still pick the word.");
    expect(said).toContain("In Combination mode it draws both words side by side");
    expect(said).toContain("click Draw another above the canvas, or press Alt+Shift+S");
    expect(said).not.toContain("760");
  });

  it("says that it draws scenes, how to get outlines instead, and what an image is for", () => {
    expect(text()).toContain("stroke by stroke and in colour");
    expect(text()).toContain("Most words come as a small scene");
    expect(text()).toContain("set Drawing style to Simple in the popup");
    expect(text()).toContain("Drop an image on the page, or paste one");
    expect(text()).toContain("The image stays in your browser.");
    expect(text()).not.toContain("draws in black");
  });

  it("warns that other players can report bots and to check skribbl.io's rules", () => {
    const warning = document.querySelector(".warning")?.textContent?.replace(/\s+/g, " ") ?? "";
    expect(warning).toContain(
      "Other players can vote to kick, and report, players they think are bots.",
    );
    expect(warning).toContain("Check skribbl.io's rules");
  });

  it("keeps the Quick, Draw! attribution (CC BY 4.0)", () => {
    const about = document.querySelector(".about")!;
    expect(
      about.querySelector('a[href="https://quickdraw.withgoogle.com/data"]')?.textContent,
    ).toBe("Quick, Draw!");
    expect(
      about.querySelector('a[href="https://creativecommons.org/licenses/by/4.0/"]')?.textContent,
    ).toBe("CC BY 4.0");
  });

  it("credits the icon sets and artists as the popup does, with their licences (spec 08 §6)", async () => {
    await runScript();
    expect(document.querySelector("#icon-credits")?.textContent).toBe(iconCreditText());
    expect(document.querySelector(".about #icon-artists")?.textContent).toBe(iconArtists().text);
    expect(iconArtists().text).toContain("Lorc (");
    const link = document.querySelector<HTMLAnchorElement>(".about #icon-licences")!;
    expect(link.textContent).toBe("Licences");
    expect(link.href).toBe(`${DEFAULT_API_BASE}/data/icons/NOTICE.txt`);
    expect(link.target).toBe("_blank");
    expect(link.rel).toBe("noreferrer");
  });

  it("links the licences on the build's own API (WXT_API_BASE)", async () => {
    vi.stubEnv("WXT_API_BASE", "http://localhost:3001/");
    try {
      await runScript();
    } finally {
      vi.unstubAllEnvs();
    }
    const link = document.querySelector<HTMLAnchorElement>("#icon-licences")!;
    expect(link.href).toBe("http://localhost:3001/data/icons/NOTICE.txt");
  });

  it("shows the shortcut the browser has for each command", async () => {
    stubCommands([
      { name: "toggle-bot", shortcut: "Ctrl+Shift+9" },
      { name: "draw-another", shortcut: "Ctrl+Shift+8" },
    ]);
    await runScript();
    expect(document.querySelector("#shortcut")?.textContent).toBe("Ctrl+Shift+9");
    expect(document.querySelector("#shortcut-another")?.textContent).toBe("Ctrl+Shift+8");
  });

  it("T6.1: commands that can't be read leave the default, with no unhandled rejection", async () => {
    vi.spyOn(fakeBrowser.commands, "getAll").mockImplementation((() =>
      Promise.reject(new Error("no commands"))) as never);
    await runScript();
    expect(document.querySelector("#shortcut")?.textContent).toBe("Alt+Shift+D");
  });

  it("'not set' when the command has no keys (another extension took them)", async () => {
    stubCommands([{ name: "toggle-bot", shortcut: "" }]);
    await runScript();
    expect(document.querySelector("#shortcut")?.textContent).toBe("not set");
  });
});
