// The welcome page (docs/specs/05-extension-ui.md §4), opened once on install by the background.
import { resolveApiBase } from "../../api-base";
import { ANOTHER_COMMAND } from "../../background/another";
import { TOGGLE_COMMAND } from "../../background/switch";
import { iconArtists, iconCreditText, NOTICE_PATH } from "../../popup/credits";
import { readShortcut, shortcutLabel } from "../../shortcut";
import "./style.css";

// The icon sets' and artists' credit, as in the popup's About (spec 08 §6).
const credits = document.querySelector("#icon-credits");
if (credits !== null) credits.textContent = iconCreditText();
const artists = document.querySelector("#icon-artists");
if (artists !== null) artists.textContent = iconArtists().text;
const licences = document.querySelector<HTMLAnchorElement>("#icon-licences");
if (licences !== null) {
  licences.href = `${resolveApiBase(import.meta.env.WXT_API_BASE)}${NOTICE_PATH}`;
}

for (const [command, id] of [
  [TOGGLE_COMMAND, "#shortcut"],
  [ANOTHER_COMMAND, "#shortcut-another"],
] as const) {
  const shortcut = document.querySelector(id);
  // If the commands can't be read, the page's default keys stay.
  readShortcut(command).then(
    (keys) => {
      if (shortcut !== null) shortcut.textContent = shortcutLabel(keys);
    },
    () => {},
  );
}
