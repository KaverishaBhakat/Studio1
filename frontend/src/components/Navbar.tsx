"use client";

import { useState } from "react";
import Link from "next/link";
import { Chevron, Logo } from "./Icons";
import TextReveal from "./TextReveal";

const LINKS = [
  { label: "Overview", href: "#overview" },
  { label: "Intelligence", href: "#intelligence" },
  { label: "Protection", href: "#protection" },
  { label: "How It Works", href: "#how-it-works" },
  { label: "Technology", href: "#technology" },
] as const;

export default function Navbar() {
  const [active, setActive] = useState<string>("Overview");

  return (
    <>
      {/* Logo sits outside header so mix-blend-mode inverts against light/dark sections */}
      <Link href="/" className="nav__logo" aria-label="NOXIS home">
        <Logo className="nav__logo-svg" />
      </Link>
      <header className="nav">
        <nav className="nav__pill" aria-label="Primary">
          {LINKS.map((l) => (
            <a
              key={l.label}
              href={l.href}
              className={`nav__link ${active === l.label ? "is-active" : ""}`}
              onClick={() => setActive(l.label)}
            >
              {l.label}
            </a>
          ))}
        </nav>

        <Link href="/dashboard" className="nav__cta">
          <span className="nav__cta-icon">
            <Chevron />
          </span>
          <TextReveal text="Launch NOXIS" className="nav__cta-label" />
        </Link>
      </header>
    </>
  );
}
