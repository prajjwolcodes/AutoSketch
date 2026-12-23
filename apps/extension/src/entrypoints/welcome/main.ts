// The welcome page (docs/specs/05-extension-ui.md §4), opened once on install by the background.
import { resolveApiBase } from "../../api-base";
import { iconCreditText, NOTICE_PATH } from "../../popup/credits";
import { readShortcut, shortcutLabel } from "../../shortcut";
import "./style.css";

// The icon sets' credit, as in the popup's About (spec 08 §6). The markup's own text and link are
// the fallback; this keeps them equal to ICON_CREDITS and the build's API.
const credits = document.querySelector("#icon-credits");
if (credits !== null) credits.textContent = iconCreditText();
const licences = document.querySelector<HTMLAnchorElement>("#icon-licences");
if (licences !== null) {
  licences.href = `${resolveApiBase(import.meta.env.WXT_API_BASE)}${NOTICE_PATH}`;
}

const shortcut = document.querySelector("#shortcut");
// If the commands can't be read, the page's default (Alt+Shift+D) stays.
if (shortcut !== null) {
  readShortcut().then(
    (keys) => (shortcut.textContent = shortcutLabel(keys)),
    () => {},
  );
}
