import React from "react";

type GrainBackgroundProps = {
  showHalo?: boolean;
  showParticles?: boolean;
};

const PARTICLES = [
  { left: "14%", top: "24%", size: 2, opacity: 0.45 },
  { left: "82%", top: "18%", size: 2.5, opacity: 0.5 },
  { left: "26%", top: "76%", size: 2, opacity: 0.35 },
  { left: "74%", top: "72%", size: 3, opacity: 0.42 },
  { left: "90%", top: "52%", size: 2, opacity: 0.38 },
  { left: "10%", top: "58%", size: 2, opacity: 0.32 },
];

export function GrainBackground({
  showHalo = true,
  showParticles = true,
}: GrainBackgroundProps) {
  return (
    <>
      {showHalo && <div className="fx-halo" aria-hidden="true" />}
      {showParticles &&
        PARTICLES.map((p, idx) => (
          <span
            key={idx}
            aria-hidden="true"
            style={{
              position: "absolute",
              left: p.left,
              top: p.top,
              width: `${p.size}px`,
              height: `${p.size}px`,
              borderRadius: "9999px",
              background: "#ffffff",
              opacity: p.opacity,
              pointerEvents: "none",
            }}
          />
        ))}
      <div className="fx-grain" aria-hidden="true" />
    </>
  );
}
