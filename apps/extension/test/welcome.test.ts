// The welcome page (docs/specs/05-extension-ui.md §4, T5.5): the real markup and its script.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { DEFAULT_API_BASE } from "../src/api-base";
import welcomeHtml from "../src/entrypoints/welcome/index.html?raw";
import { iconCreditText } from "../src/popup/credits";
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

  it("says what it can draw: about 760 words, the green outline, Combination (T8.12)", () => {
    const how = document.querySelector("#how-heading")?.parentElement?.textContent ?? "";
    const said = how.replace(/\s+/g, " ");
    expect(said).toContain("It can draw about 760 of skribbl.io's words.");
    expect(said).toContain("about half of your turns offer one it can draw");
    expect(said).toContain("it outlines those in green. You still pick the word.");
    expect(said).toContain("In Combination mode it draws both words side by side");
    expect(said).not.toContain("345");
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

  it("credits the icon sets, with a link to their licences (spec 08 §6)", async () => {
    // Without the script, the markup's own text: it must say what the popup says.
    const credits = () => document.querySelector("#icon-credits")?.textContent;
    expect(credits()).toBe(iconCreditText());
    await runScript();
    expect(credits()).toBe(iconCreditText());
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

  it("shows the shortcut the browser has for the command", async () => {
    stubCommands([{ name: "toggle-bot", shortcut: "Ctrl+Shift+9" }]);
    await runScript();
    expect(document.querySelector("#shortcut")?.textContent).toBe("Ctrl+Shift+9");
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
