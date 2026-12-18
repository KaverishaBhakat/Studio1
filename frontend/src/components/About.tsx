import { Chevron } from "./Icons";
import Reveal from "./Reveal";
import ScrollFlower from "./ScrollFlower";

export default function About() {
  return (
    <div className="about" id="products">
      <ScrollFlower />

      <Reveal className="about__intro">
        <p className="about__copy">
          A unified security system that connects key signals and surfaces real threats before they
          escalate.
        </p>
        <a href="#demo" className="cta cta--light">
          <span className="cta__icon cta__icon--black">
            <Chevron />
          </span>
          <span className="cta__label">Request a Demo</span>
        </a>
      </Reveal>

      <div className="about__heads">
        <Reveal className="about__h about__h--left">
          <h2>
            Meet Sentra. Built to <span className="muted">connect signals</span> and surface real
            risk
          </h2>
        </Reveal>
        <Reveal className="about__h about__h--right" delay={120}>
          <h2>
            Trace risky activity and understand how <span className="muted">isolated events</span>{" "}
            connect into real attack paths
          </h2>
        </Reveal>
      </div>
    </div>
  );
}
