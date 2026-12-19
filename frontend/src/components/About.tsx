import Link from "next/link";
import { Chevron } from "./Icons";
import Reveal from "./Reveal";
import ScrollFlower from "./ScrollFlower";

export default function About() {
  return (
    <div className="about" id="intelligence">
      <ScrollFlower />

      <Reveal className="about__intro">
        <p className="about__copy">
          NOXIS is an agentic AI digital trust and safety platform that detects weak signals,
          investigates threats, and protects your browser before deception escalates.
        </p>
        <Link href="/scanner" className="cta cta--light">
          <span className="cta__icon cta__icon--black">
            <Chevron />
          </span>
          <span className="cta__label">Start Investigation</span>
        </Link>
      </Reveal>

      <div className="about__heads">
        <Reveal className="about__h about__h--left">
          <h2>
            Meet NOXIS. Built to <span className="muted">see beyond deception</span> and surface
            real evidence
          </h2>
        </Reveal>
        <Reveal className="about__h about__h--right" delay={120}>
          <h2>
            Detect. Investigate. Protect. Connect <span className="muted">isolated signals</span>{" "}
            into explainable defense
          </h2>
        </Reveal>
      </div>
    </div>
  );
}
