// The tests' fake game in a real browser: image-drop.ts bundles this file into the page that it serves
// as https://skribbl.io/. It also keeps the drags and pastes there were, to tell which ones AutoSketch
// took.
import { createFakeGame, type FakeGame } from "../test/fixtures/fake-game";

export type Seen = { type: string; taken: boolean; at: number };
/** The page's globals, for the functions that image-drop.ts runs in it. */
export type FakePage = { game: FakeGame; seen: Seen[]; turnStartedAt: number };

const seen: Seen[] = [];
const page: FakePage = { game: createFakeGame({ realBrowser: true }), seen, turnStartedAt: 0 };
Object.assign(globalThis, page);

for (const type of ["dragover", "drop", "paste"]) {
  // Before every other listener, so that none can keep the event from this one. Whether it was taken is
  // looked up when the list is read.
  const onEvent = (event: Event) =>
    seen.push({
      type,
      at: performance.now(),
      get taken() {
        return event.defaultPrevented;
      },
    });
  window.addEventListener(type, onEvent, true);
}
