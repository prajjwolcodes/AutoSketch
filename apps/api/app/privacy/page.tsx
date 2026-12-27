// The privacy statement (T7.3; docs/specs/04-backend-api.md §4 "/privacy"), linked from the store
// listings and the README. Static: prerendered at build time.
import { MISSED_WORDS_LIMIT } from "@autosketch/shared";
import type { Metadata } from "next";
import { RATE_LIMIT, RATE_WINDOW_MS } from "../../lib/rate-limit";

export const metadata: Metadata = {
  title: "AutoSketch privacy",
  description: "What data the AutoSketch extension and its server use, and where it goes.",
};

const UPDATED = "27 December 2026";

const WINDOW_SECONDS = RATE_WINDOW_MS / 1000;

export default function Privacy() {
  return (
    <main style={{ maxWidth: 680, margin: "0 auto", padding: "40px 20px 64px" }}>
      <h1 style={{ lineHeight: 1.2 }}>AutoSketch privacy</h1>
      <p style={{ color: "#4b5563" }}>Last updated {UPDATED}</p>
      <p>
        AutoSketch is a browser extension that draws your word for you on skribbl.io when it is your
        turn. This page says what data it uses and where that data goes.
      </p>

      <h2>What leaves your browser</h2>
      <p>
        Only <strong>the words you are offered and the word you are asked to draw</strong>, and only
        while the switch is on. The extension sends them to the AutoSketch server
        (auto-sketch.vercel.app):
      </p>
      <ul>
        <li>
          while you choose your word, the 1 to 5 words skribbl.io offers you, to find out which ones
          it can draw, so it can mark them for you;
        </li>
        <li>when it is your turn, the word you are drawing, to get a drawing for it.</li>
      </ul>
      <p>
        At these moments the extension may also ask the server whether its drawings have changed, so
        that it doesn&apos;t use old ones. That request holds no words, and says nothing about you
        or your game.
      </p>
      <p>
        Nothing else from the page is sent: not your name, the other players, the chat or the room.
        While the switch is off, the extension sends nothing at all.
      </p>

      <h2>What the server does with them</h2>
      <ul>
        <li>
          <strong>The words</strong> are used to find matching drawings. The server does not store
          them.
        </li>
        <li>
          <strong>Your IP address</strong> is used to limit each address to {RATE_LIMIT} requests a
          minute. It is kept in a rate-limit counter and deleted automatically within{" "}
          {WINDOW_SECONDS} seconds of your last request.
        </li>
      </ul>
      <p>
        AutoSketch stores nothing else, and keeps nothing longer than that, apart from its
        host&apos;s own request logs (below). There are no accounts, cookies, analytics or tracking.
      </p>
      <p>
        AutoSketch&apos;s use of the data described on this page complies with the Chrome Web Store
        User Data Policy, including the{" "}
        <a href="https://developer.chrome.com/docs/webstore/program-policies/limited-use">
          Limited Use requirements
        </a>
        .
      </p>

      <h2>The services the server runs on</h2>
      <ul>
        <li>
          <strong>Vercel</strong> hosts the server. Like any web host, it keeps short-lived request
          logs for running the service. They include the address requested, and so the words, and
          may include your IP address. Vercel deletes them under its own rules (
          <a href="https://vercel.com/legal/privacy-policy">Vercel&apos;s privacy policy</a>).
          Answers are also cached in Vercel&apos;s network for up to a day, by word, not by who
          asked.
        </li>
        <li>
          <strong>Upstash</strong> runs the rate-limit counter (
          <a href="https://upstash.com/trust/privacy.pdf">Upstash&apos;s privacy policy</a>).
        </li>
      </ul>

      <h2>What stays in your browser</h2>
      <ul>
        <li>
          Your settings (on or off, drawing style, speed, brush size, start delay, stop when I draw,
          image detail), in the browser&apos;s extension storage. If you use browser sync, your
          browser syncs them to your browser account. They are never sent to AutoSketch.
        </li>
        <li>
          The latest status, the words looked up since the browser started, which of them could be
          drawn, and their drawings and colours, in session storage. They are deleted when the
          browser closes.
        </li>
        <li>
          <strong>Images you drop or paste.</strong> When there is no drawing for your word, you can
          give AutoSketch an image to draw. It is turned into lines in your browser. The image
          isn&apos;t sent anywhere and isn&apos;t kept. The lines are drawn on the game&apos;s
          canvas, so the other players see them.
        </li>
        <li>
          A list of up to {MISSED_WORDS_LIMIT} words AutoSketch couldn&apos;t draw (missed words),
          in the browser&apos;s local extension storage, so you can see which words it is missing.
          It stays on this device and is never sent anywhere. The popup shows it, and its Clear
          button empties it.
        </li>
      </ul>

      <h2>Credits</h2>
      <p>
        Drawings come from the{" "}
        <a href="https://github.com/googlecreativelab/quickdraw-dataset">Quick, Draw! dataset</a> by
        Google Creative Lab, used under{" "}
        <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>. AutoSketch is not
        affiliated with skribbl.io or Google.
      </p>

      <h2>Changes and questions</h2>
      <p>
        If this changes, this page will say so, with a new date at the top. For questions, use the
        contact details on AutoSketch&apos;s store listing.
      </p>
    </main>
  );
}
