// skribbl.io word → icon key (docs/specs/08-icon-source.md §2): the whole clean name must be the
// word, or its singular or plural. Nothing is stripped from the icon's name, so "car-crash" or
// "camera-off" never stand for "car" or "camera". The key and its forms come from
// `packages/shared` (`iconKey`, `iconKeyForms`); which form a word gets is `resolveWord`'s choice,
// over the served keys (src/shipped.ts, T8.12).
import { iconKey, type IconKeyForm } from "@autosketch/shared";

export { iconKey };

export type IconVia = IconKeyForm["via"];
