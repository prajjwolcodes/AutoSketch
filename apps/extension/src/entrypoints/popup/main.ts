// The popup page (docs/specs/05-extension-ui.md §2); its logic is in src/popup/popup.ts.
import { browserPopupDeps, mountPopup } from "../../popup/popup";
import "./style.css";

void mountPopup(document, browserPopupDeps());
