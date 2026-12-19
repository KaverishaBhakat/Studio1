import Link from "next/link";
import { Chevron } from "./Icons";
import TextReveal from "./TextReveal";
import DotMatrix from "./DotMatrix";

export default function Hero() {
  return (
    <section className="hero" id="overview">
      {/* fixed background — stays put while the content scrolls over it */}
      <div className="hero__bg" aria-hidden="true">
        <video
          className="hero__video"
          src="/hero-video.mp4"
          poster="/images/hero-bg.jpg"
          autoPlay
          loop
          muted
          playsInline
        />
      </div>

      <div className="hero__center">
        <p className="hero__tag">NOXIS / AGENTIC DIGITAL SECURITY</p>
        <DotMatrix as="h1" className="hero__title" text="See Risk. Stop Spread." />
      </div>

      {/* Precise architectural tab cut at bottom-right matching .light section */}
      <svg
        className="hero__curve"
        viewBox="0 0 1440 220"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path
          d="M0 220 L1036 220 Q1058 220 1074 204 L1158 36 Q1174 20 1196 20 L1440 20 L1440 220 Z"
          fill="currentColor"
        />
      </svg>

      <div className="hero__bottom">
        <p className="hero__copy">
          <TextReveal text="See beyond deception. Investigate suspicious messages," />
          <br />
          <TextReveal text="uncover malicious links and protect your digital identity." />
        </p>

        <div style={{ display: "flex", flexDirection: "column", gap: "8px", alignItems: "flex-end" }}>
          <a
            href="https://github.com/KaverishaBhakat/Studio1/tree/main/extension"
            target="_blank"
            rel="noopener noreferrer"
            className="cta cta--light cta--sm"
          >
            <span className="cta__icon cta__icon--black">
              <Chevron />
            </span>
            <TextReveal text="Get NOXIS Shield" className="cta__label" />
          </a>
          <Link href="/dashboard" className="cta cta--dark">
            <span className="cta__icon cta__icon--orange">
              <Chevron />
            </span>
            <TextReveal text="Launch NOXIS" className="cta__label" />
          </Link>
        </div>
      </div>
    </section>
  );
}
