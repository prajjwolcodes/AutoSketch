// The popup page (docs/specs/05-extension-ui.md §2); its logic is in src/popup/popup.ts.
import { describeError } from "../../contain";
import { browserPopupDeps, mountPopup } from "../../popup/popup";
import "./style.css";

// T6.1: if the popup can't start (its markup changed), say so in the status line.
mountPopup(document, browserPopupDeps()).catch((error: unknown) => {
  const status = document.querySelector("#status");
  if (status !== null) status.textContent = `AutoSketch's popup failed: ${describeError(error)}`;
});
