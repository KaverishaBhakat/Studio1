import { Chevron } from "./Icons";
import Reveal from "./Reveal";
import DitherCanvas from "./DitherCanvas";
import DotMatrix from "./DotMatrix";

export default function FeatureCards() {
  return (
    <div className="cards" id="media">
      {/* 01 */}
      <Reveal className="card card--soft">
        <div className="card__top">
          <DotMatrix className="pixel pixel--muted" text="01" />
          <p className="card__text">
            A unified layer for connecting the signals most teams investigate separately.
          </p>
        </div>

        <div className="card__bottom">
          <a href="#demo" className="chip">
            <span>From fragmented alerts to one system view</span>
            <span className="chip__btn">
              <Chevron />
            </span>
          </a>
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
            A unified security system designed to correlate events across identities, endpoints,
            cloud assets, and behavior — so teams can see what matters before threats escalate.
          </p>
          <p className="card__text card__text--inverse">
            Sentra connects weak signals across the environment, reconstructs attack paths, and
            helps teams act before risk escalates.
          </p>
          <DotMatrix className="pixel pixel--white" text="S/01" />
        </div>
        <DitherCanvas mode="dissolve" className="card__dissolve" columns={54} />
        <a href="#demo" className="card__orange" aria-label="Request a demo">
          <Chevron />
        </a>
      </Reveal>

      {/* A/01 */}
      <Reveal className="card card--white" delay={200}>
        <div className="halftone">
          <DitherCanvas mode="blobs" className="halftone__canvas" columns={46} />
        </div>
        <a href="#demo" className="chip chip--wide">
          <span>From fragmented alerts to one system view</span>
          <span className="chip__btn">
            <Chevron />
          </span>
        </a>
        <div className="act">
          <DotMatrix className="pixel" text="A/01" />
          <p className="act__title">Act where risk is real</p>
        </div>
      </Reveal>
    </div>
  );
}
