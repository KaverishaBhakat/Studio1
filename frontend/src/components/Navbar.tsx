"use client";

import { useState } from "react";
import { Chevron, Logo } from "./Icons";
import TextReveal from "./TextReveal";

const LINKS = ["About", "Products", "Media", "FAQ", "Contact"] as const;

export default function Navbar() {
  const [active, setActive] = useState<(typeof LINKS)[number]>("About");

  return (
    <>
    {/* the logo sits outside the header so mix-blend-mode can invert it against the page */}
    <a href="#" className="nav__logo" aria-label="Sentra home">
      <Logo className="nav__logo-svg" />
    </a>
    <header className="nav">

      <nav className="nav__pill" aria-label="Primary">
        {LINKS.map((l) => (
          <a
            key={l}
            href={`#${l.toLowerCase()}`}
            className={`nav__link ${active === l ? "is-active" : ""}`}
            onClick={() => setActive(l)}
          >
            {l}
          </a>
        ))}
      </nav>

      <a href="#demo" className="nav__cta">
        <span className="nav__cta-icon">
          <Chevron />
        </span>
        <TextReveal text="Request a Demo" className="nav__cta-label" />
      </a>
    </header>
    </>
  );
}
