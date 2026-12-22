// The welcome page (docs/specs/05-extension-ui.md §4), opened once on install by the background.
import { readShortcut, shortcutLabel } from "../../shortcut";
import "./style.css";

const shortcut = document.querySelector("#shortcut");
if (shortcut !== null)
  void readShortcut().then((keys) => (shortcut.textContent = shortcutLabel(keys)));
