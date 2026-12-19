import Link from "next/link";
import { Chevron } from "./Icons";
import Reveal from "./Reveal";
import DitherCanvas from "./DitherCanvas";
import DotMatrix from "./DotMatrix";

export default function FeatureCards() {
  return (
    <div className="cards">
      {/* 01 */}
      <Reveal className="card card--soft">
        <div className="card__top">
          <DotMatrix className="pixel pixel--muted" text="01" />
          <p className="card__text">
            A unified layer for connecting weak signals across messages, URLs, and domains.
          </p>
        </div>

        <div className="card__bottom">
          <Link href="/scanner" className="chip">
            <span>From fragmented alerts to explainable evidence</span>
            <span className="chip__btn">
              <Chevron />
            </span>
          </Link>
          <div className="mini-row">
            <div className="mini mini--wide">
              <p className="card__text card__text--dark">
                The challenge is knowing what connects, what moves, and what matters now.
              </p>
              <DotMatrix className="pixel" text="Trace" />
            </div>
            <div className="mini mini--narrow">
              <DotMatrix className="pixel pixel--right" text="W/04" />
            </div>
          </div>
        </div>
      </Reveal>

      {/* S/01 */}
      <Reveal className="card card--black" delay={100}>
        <div className="card__top card__top--black">
          <p className="card__text card__text--inverse">
            NOXIS Core orchestrates specialized agents across social engineering, financial
            demands, domain identity, reputation, and semantic threat memory.
          </p>
          <p className="card__text card__text--inverse">
            NOXIS connects weak signals across environments, reconstructs campaign candidates, and
            helps you act before deception becomes impact.
          </p>
          <DotMatrix className="pixel pixel--white" text="S/01" />
        </div>
        <DitherCanvas mode="dissolve" className="card__dissolve" columns={54} />
        <Link href="/dashboard" className="card__orange" aria-label="Launch NOXIS">
          <Chevron />
        </Link>
      </Reveal>

      {/* A/01 */}
      <Reveal className="card card--white" delay={200}>
        <div className="halftone">
          <DitherCanvas mode="blobs" className="halftone__canvas" columns={46} />
        </div>
        <Link href="/protection" className="chip chip--wide">
          <span>NOXIS Shield proactive browser defense</span>
          <span className="chip__btn">
            <Chevron />
          </span>
        </Link>
        <div className="act">
          <DotMatrix className="pixel" text="A/01" />
          <p className="act__title">Act where risk is real</p>
        </div>
      </Reveal>
    </div>
  );
}
