// Small helpers for reading skribbl.io's page (selectors live in selectors.ts).

/** Spec 02's "displayed": the element's computed `display` is not `none`. */
export function isDisplayed(element: Element): boolean {
  const view = element.ownerDocument.defaultView;
  return view !== null && view.getComputedStyle(element).display !== "none";
}
