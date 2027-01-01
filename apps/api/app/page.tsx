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
  title: "AutoSketch — Draw smarter on skribbl.io",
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
      {/* Navigation */}
      <nav className={css.nav}>
        <a href="/" className={css.brand}>
          <img src={icon.src} alt="AutoSketch logo" />
          <span>AutoSketch</span>
        </a>

        <div className={css.navLinks}>
          <a href="#features">Features</a>
          <a href="#install">Installation</a>
          <a href={REPOSITORY}>GitHub ↗</a>
        </div>

        <a href={DOWNLOAD} className={css.navButton}>
          Download <span>↗</span>
        </a>
      </nav>

      {/* Hero */}
      <header className={css.hero}>
        <div className={css.heroGlow} />

        <div className={css.heroContent}>
          <div className={css.announcement}>
            <span className={css.liveDot} />
            Free browser extension
            <span className={css.announcementArrow}>↗</span>
          </div>

          <h1>
            Let your ideas
            <br />
            <span>draw themselves.</span>
          </h1>

          <p className={css.heroDescription}>
            Your skribbl.io word, transformed into a drawing.
            Pick a word, sit back, and watch AutoSketch
            bring it to life — stroke by stroke.
          </p>

          <div className={css.heroActions}>
            <a href={DOWNLOAD} className={css.primaryButton}>
              Download AutoSketch <span>↗</span>
            </a>
            <a href={REPOSITORY} className={css.secondaryButton}>
              View source code
            </a>
          </div>

          <div className={css.compatibility}>
            <span>Works with</span>
            <span>◉ Chrome</span>
            <span>◉ Edge</span>
            <span>◉ Brave</span>
          </div>
        </div>

        <div className={css.sketchWrapper}>
          <div className={css.sketchLabel}>
            <span className={css.liveDot} />
            LIVE PREVIEW
          </div>

          <div className={css.sketchCard}>
            <Sketchpad />
          </div>

          <div className={css.sketchCaption}>
            <span>✦</span>
            Watch the magic happen.
          </div>
        </div>

        <div className={css.heroBottom}>
          <span>BUILT FOR CREATIVE PLAY</span>
          <span>01 — AUTOSKETCH</span>
        </div>
      </header>

      {/* Intro strip */}
      <section className={css.intro}>
        <div className={css.introNumber}>01 / INTRODUCTION</div>
        <h2>
          Drawing shouldn't be
          <span> the hard part.</span>
        </h2>
        <p>
          AutoSketch helps turn your skribbl.io words into
          drawings automatically. No complicated setup,
          no manual tracing. Just choose your word and
          let the extension do its thing.
        </p>
      </section>

      {/* Features */}
      <section className={css.featuresSection} id="features">
        <div className={css.sectionHeading}>
          <div>
            <div className={css.eyebrow}>02 / WHAT IT DOES</div>
            <h2>
              Small extension.
              <br />
              <span>Big creativity.</span>
            </h2>
          </div>
          <p>
            Everything you need to make your next
            skribbl.io turn a little more interesting.
          </p>
        </div>

        <div className={css.featureGrid}>
          <Feature
            picture={choose}
            alt="AutoSketch highlighting supported words"
            number="01"
            title="Smart word selection"
            tag="WORD DETECTION"
          >
            AutoSketch recognizes around 2,550 of the game's
            3,700 words and highlights the ones it can draw.
            You still choose your word.
          </Feature>

          <Feature
            picture={styles}
            alt="Simple and rich drawing styles"
            number="02"
            title="Two drawing styles"
            tag="CREATIVE CONTROL"
          >
            Choose Rich for colorful scenes or Simple for
            clean black outlines. Switch between styles
            whenever you want.
          </Feature>

          <Feature
            picture={image}
            alt="AutoSketch tracing a detergent bottle"
            number="03"
            title="Your image, your drawing"
            tag="IMAGE TRACING"
          >
            Can't find your word? Drop or paste an image
            and AutoSketch will trace its outline.
            Your image stays in your browser.
          </Feature>
        </div>
      </section>

      {/* Installation */}
      <section className={css.installSection} id="install">
        <div className={css.installIntro}>
          <div className={css.eyebrow}>03 / GET STARTED</div>
          <h2>
            Ready to
            <br />
            <span>draw?</span>
          </h2>
          <p>
            Get AutoSketch running in your browser
            in just a few simple steps.
          </p>

          <a href={DOWNLOAD} className={css.primaryButton}>
            Get AutoSketch <span>↗</span>
          </a>
        </div>

        <div className={css.steps}>
          <Step number="01" title="Download the extension">
            <a href={DOWNLOAD}>Download the latest ZIP</a>
            and extract it to a folder on your computer.
          </Step>

          <Step number="02" title="Open browser extensions">
            Navigate to <code>chrome://extensions</code>.
            For Edge use <code>edge://extensions</code>,
            or <code>brave://extensions</code> for Brave.
          </Step>

          <Step number="03" title="Load AutoSketch">
            Enable <b>Developer mode</b>, click
            <b> Load unpacked</b>, and select the extracted folder.
          </Step>

          <Step number="04" title="Start drawing">
            Open <a href="https://skribbl.io">skribbl.io</a>
            and press <kbd>Alt + Shift + D</kbd> to activate
            AutoSketch. Press the same shortcut to turn it off.
          </Step>
        </div>
      </section>

      {/* Warning */}
      <section className={css.notice}>
        <div className={css.noticeIcon}>✳</div>
        <div>
          <h3>A little note before you play</h3>
          <p>
            Other players can vote to kick or report players
            they think are bots. Check skribbl.io's rules
            and use AutoSketch where other players are okay
            with it, such as private rooms with friends.
          </p>
        </div>
      </section>

      {/* CTA */}
      <section className={css.cta}>
        <div className={css.ctaGlow} />
        <div className={css.eyebrow}>04 / YOUR NEXT DRAWING</div>
        <h2>
          Less effort.
          <br />
          <span>More fun.</span>
        </h2>
        <p>
          Get AutoSketch and let your next drawing
          take care of itself.
        </p>
        <a href={DOWNLOAD} className={css.ctaButton}>
          Download for free <span>↗</span>
        </a>
        <div className={css.ctaNote}>
          FREE · OPEN SOURCE · BUILT FOR CHROME, EDGE & BRAVE
        </div>
      </section>

      {/* Footer */}
      <footer className={css.footer}>
        <div className={css.footerTop}>
          <a href="/" className={css.brand}>
            <img src={icon.src} alt="AutoSketch logo" />
            <span>AutoSketch</span>
          </a>

          <p>
            Making online drawing a little more fun.
          </p>

          <div className={css.footerLinks}>
            <a href={REPOSITORY}>GitHub ↗</a>
            <a href="/privacy">Privacy</a>
            <a href={DOWNLOAD}>Download</a>
          </div>
        </div>

        <div className={css.footerBottom}>
          <p>© {new Date().getFullYear()} AutoSketch. Built by pra jjwolcodes.</p>
          <p>
            Drawings from the{" "}
            <a href="https://github.com/googlecreativelab/quickdraw-dataset">
              Quick, Draw! dataset
            </a>{" "}
            by Google Creative Lab, used under{" "}
            <a href="https://creativecommons.org/licenses/by/4.0/">
              CC BY 4.0
            </a>
            , and from <a href="/data/icons/NOTICE.txt">open icon sets</a>;
            both were changed. AutoSketch is not affiliated with
            skribbl.io or Google.
          </p>
        </div>
      </footer>
    </main>
  );
}

function Feature(props: {
  picture: { src: string; width: number; height: number };
  alt: string;
  number: string;
  title: string;
  tag: string;
  children: React.ReactNode;
}) {
  return (
    <article className={css.featureCard}>
      <div className={css.featureImage}>
        <img
          src={props.picture.src}
          width={props.picture.width}
          height={props.picture.height}
          alt={props.alt}
          loading="lazy"
        />
        <span className={css.imageNumber}>{props.number}</span>
      </div>

      <div className={css.featureInfo}>
        <div className={css.featureTag}>{props.tag}</div>
        <h3>{props.title}</h3>
        <p>{props.children}</p>
      </div>
    </article>
  );
}

function Step(props: {
  number: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <article className={css.step}>
      <span className={css.stepNumber}>{props.number}</span>
      <div>
        <h3>{props.title}</h3>
        <p>{props.children}</p>
      </div>
      <span className={css.stepArrow}>↗</span>
    </article>
  );
}