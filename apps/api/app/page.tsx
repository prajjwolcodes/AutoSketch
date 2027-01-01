// The front page (docs/specs/04-backend-api.md §3): what AutoSketch is, drawn live, and how to get it.
// Static: prerendered at build time.
import type { Metadata } from "next";
import icon from "../../extension/public/icon/128.png";
import choose from "../../extension/store/screenshot-4-choose.png";
import image from "../../extension/store/screenshot-5-image.png";
import gallery from "../../../docs/images/gallery.png";
import styles from "../../../docs/images/simple-and-rich.png";
import { Sketchpad } from "./_front/sketchpad";
import css from "./page.module.css";

const REPOSITORY = "https://github.com/prajjwolcodes/AutoSketch";
const DOWNLOAD = `${REPOSITORY}/releases/latest`;
const DESCRIPTION =
  "A free extension for Chrome, Edge and Brave that draws your skribbl.io word when it's your turn.";

export const metadata: Metadata = {
  metadataBase: new URL("https://auto-sketch.vercel.app"),
  title: "AutoSketch: draws your skribbl.io word for you",
  description: DESCRIPTION,
  icons: { icon: icon.src },
  openGraph: {
    title: "AutoSketch",
    description: DESCRIPTION,
    url: "/",
    type: "website",
    images: [{ url: gallery.src, width: gallery.width, height: gallery.height }],
  },
  twitter: { card: "summary_large_image" },
};

export default function FrontPage() {
  return (
    <main className={css.page}>
      <header className={css.sky}>
        <div className={css.hero}>
          <div>
            <h1>AutoSketch draws your skribbl.io word for you</h1>
            <p className={css.lead}>
              Pick a word when it&apos;s your turn, and it draws a small scene in colour, stroke by
              stroke. It&apos;s free, and works in Chrome, Edge and Brave.
            </p>
            <p className={css.actions}>
              <a className={css.download} href={DOWNLOAD}>
                Download AutoSketch
              </a>
              <a href={REPOSITORY}>See the code on GitHub</a>
            </p>
          </div>
          <Sketchpad />
        </div>
        <svg
          className={css.ground}
          viewBox="0 0 1200 70"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path d="M-10 26C120 6 230 14 350 24s250 18 380 4 260-22 480 2v60H-10z" />
        </svg>
      </header>

      <section className={css.section}>
        <h2>Install it</h2>
        <ol className={css.steps}>
          <li>
            <a href={DOWNLOAD}>Download the zip</a> and unzip it.
          </li>
          <li>
            Open <code>chrome://extensions</code>. In Edge it&apos;s <code>edge://extensions</code>,
            in Brave <code>brave://extensions</code>.
          </li>
          <li>
            Turn on <b>Developer mode</b>, click <b>Load unpacked</b> and pick the unzipped folder.
          </li>
          <li>
            Open <a href="https://skribbl.io">skribbl.io</a> and press <kbd>Alt+Shift+D</kbd> to
            switch it on. The same keys switch it off.
          </li>
        </ol>
      </section>

      <section className={css.section}>
        <h2>What it does on your turn</h2>
        <div className={css.features}>
          <Feature
            picture={choose}
            alt="Five words to choose from; cat, sun and fish have a green outline"
            title="Marks the words it can draw"
            closer={css.words}
          >
            They get a green outline while you choose. It knows about 2,550 of the game&apos;s 3,700
            words, and you still pick.
          </Feature>
          <Feature
            picture={styles}
            alt="The same cat twice: a black outline, and coloured in a room"
            title="Draws in colour, or just outlines"
          >
            Rich makes a small scene. Simple draws plain black lines.
          </Feature>
          <Feature
            picture={image}
            alt="The word detergent, with the outline of a bottle drawn on the canvas"
            title="Traces your own image"
            closer={css.canvasOnly}
          >
            No drawing for your word? Drop or paste an image, and it draws the outline. The image
            stays in your browser.
          </Feature>
        </div>
      </section>

      <section className={`${css.section} ${css.note}`}>
        <h2>Before you use it</h2>
        <p>
          Other players can vote to kick, and report, players they think are bots. Check
          skribbl.io&apos;s rules, and use AutoSketch where the other players are fine with it, such
          as a private room with friends.
        </p>
      </section>

      <footer className={css.footer}>
        <p>
          Built by <a href="https://github.com/prajjwolcodes">prajjwolcodes</a> with TypeScript, WXT
          and Next.js. <a href={REPOSITORY}>Code</a> · <a href="/privacy">Privacy</a>
        </p>
        <p>
          Drawings from the{" "}
          <a href="https://github.com/googlecreativelab/quickdraw-dataset">Quick, Draw! dataset</a>{" "}
          by Google Creative Lab, used under{" "}
          <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>, and from{" "}
          <a href="/data/icons/NOTICE.txt">open icon sets</a>; both were changed. AutoSketch is not
          affiliated with skribbl.io or Google.
        </p>
      </footer>
    </main>
  );
}

function Feature(props: {
  picture: { src: string; width: number; height: number };
  alt: string;
  title: string;
  /** The class that shows only a part of the picture, larger. */
  closer?: string | undefined;
  children: React.ReactNode;
}) {
  const { src, width, height } = props.picture;
  return (
    <div>
      <div className={css.frame}>
        <img
          className={props.closer}
          src={src}
          width={width}
          height={height}
          alt={props.alt}
          loading="lazy"
        />
      </div>
      <h3>{props.title}</h3>
      <p>{props.children}</p>
    </div>
  );
}
