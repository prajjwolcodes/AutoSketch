// The welcome page (docs/specs/05-extension-ui.md §4), opened once on install by the background.
import { readShortcut, shortcutLabel } from "../../shortcut";
import "./style.css";

const shortcut = document.querySelector("#shortcut");
// If the commands can't be read, the page's default (Alt+Shift+D) stays.
if (shortcut !== null) {
  readShortcut().then(
    (keys) => (shortcut.textContent = shortcutLabel(keys)),
    () => {},
  );
}
