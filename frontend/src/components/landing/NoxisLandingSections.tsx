"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { Chevron, Logo } from "../Icons";
import DotMatrix from "../DotMatrix";
import DitherCanvas from "../DitherCanvas";

gsap.registerPlugin(ScrollTrigger);

const DEMO_SCENARIOS = [
  {
    id: "recruitment",
    label: "Recruitment scam",
    input:
      "URGENT: Remote Senior Analyst role ($95/hr). Complete onboarding verification and pay $45 refundable equipment deposit via https://hr-portal-verify.example/pay",
    redacted: "URGENT: Remote Senior Analyst role ($95/hr). Complete onboarding verification...",
    agents: [
      { name: "Extraction", status: "completed", note: "1 URL, 1 payment demand" },
      { name: "Social Engineering", status: "completed", note: "Urgency + advance-fee lure" },
      { name: "Domain & Identity", status: "completed", note: "Unverified lookalike host" },
      { name: "Semantic Retrieval", status: "completed", note: "Matched reviewed pattern: REC-04" },
    ],
    verdict: "Elevated Risk (Illustrative Fixture)",
    action: "Block hr-portal-verify.example in NOXIS Shield",
  },
  {
    id: "phishing",
    label: "Phishing link",
    input: "Your cloud mailbox session expired. Re-authenticate at https://mail-auth-check.test/login",
    redacted: "Your cloud mailbox session expired. Re-authenticate at https://mail-auth-check.test/login",
    agents: [
      { name: "Extraction", status: "completed", note: "1 URL extracted" },
      { name: "Lexical & URL", status: "completed", note: "Credential-harvesting token: login" },
      { name: "Reputation", status: "completed", note: "Synthetic fixture indicator" },
      { name: "Risk Engine", status: "completed", note: "High-risk credential lure" },
    ],
    verdict: "High Risk (Illustrative Fixture)",
    action: "Do not enter credentials; add domain to DNR blocklist",
  },
  {
    id: "qr",
    label: "Payment QR code",
    input: "QR Payload decoded: upi://pay?pa=merchant-verify@upi&am=4999&tn=KYC_REFUND",
    redacted: "QR Payload decoded: upi://pay?pa=[REDACTED]&am=4999&tn=KYC_REFUND",
    agents: [
      { name: "QR Decoder", status: "completed", note: "Decoded payment URI safely" },
      { name: "Financial Risk", status: "completed", note: "Collect/refund lure pattern" },
      { name: "Privacy Veil", status: "completed", note: "Payment identifier redacted" },
      { name: "Critic Agent", status: "completed", note: "Evidence citations verified" },
    ],
    verdict: "High Risk (Illustrative Fixture)",
    action: "Never scan unverified QR codes to receive refunds",
  },
  {
    id: "impersonation",
    label: "Impersonation",
    input: "From: security@support-billing-notice.invalid — Claimed Org: Official Bank Desk",
    redacted: "From: [REDACTED]@support-billing-notice.invalid — Claimed Org: Official Bank Desk",
    agents: [
      { name: "Domain & Identity", status: "completed", note: "Sender domain mismatch" },
      { name: "Social Engineering", status: "completed", note: "Authority impersonation" },
      { name: "Retrieval", status: "completed", note: "Compared against officialDomains" },
      { name: "Synthesis", status: "completed", note: "Structured mismatch report" },
    ],
    verdict: "Mismatch Detected (Illustrative Fixture)",
    action: "Verify independently via official bank domain",
  },
  {
    id: "legitimate",
    label: "Legitimate control message",
    input: "Team standup moved to 10:30 AM IST in calendar invite.",
    redacted: "Team standup moved to 10:30 AM IST in calendar invite.",
    agents: [
      { name: "Extraction", status: "completed", note: "No URLs or payment demands" },
      { name: "Social Engineering", status: "completed", note: "No coercion indicators" },
      { name: "Privacy Veil", status: "completed", note: "0 secrets detected" },
      { name: "Risk Engine", status: "completed", note: "Low risk" },
    ],
    verdict: "Low Risk (Control Fixture)",
    action: "No protective action required",
  },
];

const NEXUS_NODES = [
  { id: "n1", label: "hr-portal-verify.example", kind: "Public Domain", rel: "Exact Match", x: 18, y: 26 },
  { id: "n2", label: "REC-04 / Deposit Lure", kind: "Reviewed Pattern", rel: "Semantic Similarity", x: 52, y: 20 },
  { id: "n3", label: "Campaign Candidate C-12", kind: "Campaign Candidate", rel: "Inferred Relationship", x: 80, y: 42 },
  { id: "n4", label: "Redacted Scan #891", kind: "Redacted Investigation", rel: "Reviewed Relationship", x: 34, y: 72 },
  { id: "n5", label: "Recruitment Fraud", kind: "Scam Category", rel: "Reviewed Relationship", x: 70, y: 78 },
];

const FAQ_ITEMS = [
  {
    q: "What is NOXIS?",
    a: "NOXIS is an agentic AI digital trust and safety platform (Detect. Investigate. Protect.) combining multimodal investigation (NOXIS Core), browser protection (NOXIS Shield), semantic pattern intelligence (NOXIS Intel & Nexus), privacy redaction (NOXIS Veil), and incident guidance (NOXIS Recovery).",
  },
  {
    q: "How does NOXIS Core investigate suspicious content?",
    a: "NOXIS Core runs a LangGraph workflow: input validation, privacy redaction, entity extraction, parallel specialized agents (social engineering, financial risk, domain identity, reputation, privacy, semantic retrieval), deterministic risk scoring, synthesis, and critic verification.",
  },
  {
    q: "What is NOXIS Shield?",
    a: "NOXIS Shield is a Chrome Manifest V3 browser extension built with Vite, React, and TypeScript. It enforces Declarative Net Request (DNR) blocklists, supports Smart/Automatic/Manual link inspection, maintains a local reputation cache, and provides an offline-capable warning interstitial.",
  },
  {
    q: "Can NOXIS automatically block malicious websites?",
    a: "NOXIS Shield enforces DNR rules for domains already in the synced threat feed or your personal blocklist. It never permanently blocks a site solely from unreviewed AI output.",
  },
  {
    q: "Does NOXIS guarantee that a website is safe?",
    a: "No. Risk scores are deterministic indicators based on available evidence, not calibrated fraud probabilities. Missing provider data or novel redirects can limit coverage, which NOXIS surfaces explicitly.",
  },
  {
    q: "How does NOXIS Veil protect sensitive information?",
    a: "NOXIS Veil scans text before storage or external AI calls to redact OTPs, passwords, API keys, access tokens, payment/bank numbers, and Aadhaar/PAN-like identifiers.",
  },
  {
    q: "Can NOXIS analyze screenshots and QR codes?",
    a: "Yes. Screenshots and QR images can be submitted in the Multimodal Scanner; QR payloads are decoded safely without ever navigating to decoded URLs automatically.",
  },
  {
    q: "How does NOXIS Nexus identify related scam patterns?",
    a: "NOXIS Nexus uses Gemini embeddings and Convex Vector Search to link investigations with reviewed scam patterns and campaign candidates, clearly separating exact matches from semantic similarity.",
  },
  {
    q: "What happens when the backend is unavailable?",
    a: "NOXIS Shield continues enforcing installed local DNR blocklists and offline lexical heuristics, while displaying an explicit System Offline or Local Guard status.",
  },
  {
    q: "What should I do if I have already been scammed?",
    a: "Open NOXIS Recovery (/incidents) to generate an incident-specific checklist, preserve evidence, contact your bank/payment provider immediately, and for Indian financial cybercrime use helpline 1930 or https://cybercrime.gov.in/.",
  },
  {
    q: "How can I install NOXIS Shield?",
    a: "Visit /extension for unpacked Chrome Manifest V3 installation instructions using extension/dist/ and account pairing.",
  },
  {
    q: "Which languages does NOXIS support?",
    a: "Guidance and redaction-aware workflows support English, Hindi, and Bengali.",
  },
];

type TechLogoId =
  | "nextjs"
  | "react"
  | "typescript"
  | "tailwind"
  | "python"
  | "fastapi"
  | "langgraph"
  | "gemini"
  | "convex"
  | "vite"
  | "chrome"
  | "vercel"
  | "render"
  | "gsap"
  | "safe_browsing";

const TECH_LABELS: Record<TechLogoId, string> = {
  nextjs: "Next.js",
  react: "React.js",
  typescript: "TypeScript",
  tailwind: "Tailwind CSS",
  python: "Python",
  fastapi: "FastAPI",
  langgraph: "LangGraph",
  gemini: "Google Gemini",
  convex: "Convex",
  vite: "Vite",
  chrome: "Chrome MV3",
  vercel: "Vercel",
  render: "Render",
  gsap: "GSAP",
  safe_browsing: "Safe Browsing",
};

function TechLogoMark({ id }: { id: TechLogoId }) {
  switch (id) {
    case "gsap":
      return (
        <img
          src="/images/tech/gsap.png"
          alt="GSAP"
          width={62}
          height={62}
          style={{ width: 62, height: 62, objectFit: "contain", borderRadius: 12 }}
        />
      );
    case "chrome":
      return (
        <img
          src="/images/tech/chrome.png"
          alt="Chrome MV3"
          width={60}
          height={60}
          style={{ width: 60, height: 60, objectFit: "contain" }}
        />
      );
    case "safe_browsing":
      return (
        <img
          src="/images/tech/safe-browsing.png"
          alt="Safe Browsing"
          width={60}
          height={60}
          style={{ width: 60, height: 60, objectFit: "contain" }}
        />
      );
    case "nextjs":
      return (
        <svg viewBox="0 0 36 36" width="58" height="58" aria-label="Next.js">
          <circle cx="18" cy="18" r="15" fill="#000" />
          <path d="M13 24V12l13 15.5" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" fill="none" />
          <path d="M23 12v8" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      );
    case "react":
      return (
        <svg viewBox="0 0 36 36" width="60" height="60" fill="none" aria-label="React.js">
          <circle cx="18" cy="18" r="2.8" fill="#087ea4" />
          <ellipse cx="18" cy="18" rx="14" ry="5.5" stroke="#087ea4" strokeWidth="1.9" />
          <ellipse cx="18" cy="18" rx="14" ry="5.5" stroke="#087ea4" strokeWidth="1.9" transform="rotate(60 18 18)" />
          <ellipse cx="18" cy="18" rx="14" ry="5.5" stroke="#087ea4" strokeWidth="1.9" transform="rotate(120 18 18)" />
        </svg>
      );
    case "typescript":
      return (
        <svg viewBox="0 0 36 36" width="58" height="58" aria-label="TypeScript">
          <rect x="3" y="3" width="30" height="30" rx="5" fill="#3178c6" />
          <text x="19" y="26" textAnchor="middle" fill="#fff" fontSize="14" fontWeight="700" fontFamily="sans-serif">
            TS
          </text>
        </svg>
      );
    case "tailwind":
      return (
        <svg viewBox="0 0 36 36" width="60" height="60" aria-label="Tailwind CSS">
          <path
            d="M18 10c-4 0-6.5 2-7.5 6 1.5-2 3.2-2.8 5.2-2.3 1.2.3 2 1.1 2.9 2 1.5 1.5 3.2 3.3 6.9 3.3 4 0 6.5-2 7.5-6-1.5 2-3.2 2.8-5.2 2.3-1.2-.3-2-1.1-2.9-2C23.4 11.8 21.7 10 18 10Zm-7.5 9c-4 0-6.5 2-7.5 6 1.5-2 3.2-2.8 5.2-2.3 1.2.3 2 1.1 2.9 2 1.5 1.5 3.2 3.3 6.9 3.3 4 0 6.5-2 7.5-6-1.5 2-3.2 2.8-5.2 2.3-1.2-.3-2-1.1-2.9-2-1.5-1.5-3.2-3.3-6.9-3.3Z"
            fill="#06b6d4"
          />
        </svg>
      );
    case "python":
      return (
        <svg viewBox="0 0 36 36" width="58" height="58" aria-label="Python">
          <path d="M18 4c-6 0-5.6 2.6-5.6 2.6v2.8h5.8v1H10s-4-.4-4 5.7 3.5 5.9 3.5 5.9h2.1v-2.9s-.1-3.5 3.4-3.5h5.7s3.2.1 3.2-3.1V7.2S24.5 4 18 4Z" fill="#3776ab" />
          <path d="M18 32c6 0 5.6-2.6 5.6-2.6v-2.8h-5.8v-1h8.2s4 .4 4-5.7-3.5-5.9-3.5-5.9h-2.1v2.9s.1 3.5-3.4 3.5h-5.7s-3.2-.1-3.2 3.1v5.3S11.5 32 18 32Z" fill="#ffd43b" />
        </svg>
      );
    case "fastapi":
      return (
        <svg viewBox="0 0 36 36" width="58" height="58" aria-label="FastAPI">
          <circle cx="18" cy="18" r="14" fill="#009688" />
          <path d="M19.5 8 11 20h6.5l-1 8L25 16h-6.5l1-8Z" fill="#fff" />
        </svg>
      );
    case "langgraph":
      return (
        <svg viewBox="0 0 36 36" width="58" height="58" fill="none" aria-label="LangGraph">
          <circle cx="10" cy="11" r="3.5" fill="#111" />
          <circle cx="26" cy="11" r="3.5" fill="#f04100" />
          <circle cx="18" cy="26" r="3.5" fill="#111" />
          <path d="M13 12.5 23 12.5M11.5 14 16.5 23M24.5 14 19.5 23" stroke="#111" strokeWidth="2.2" />
        </svg>
      );
    case "gemini":
      return (
        <svg viewBox="0 0 36 36" width="58" height="58" aria-label="Google Gemini">
          <path
            d="M18 3c1 8.5 6.5 14 15 15-8.5 1-14 6.5-15 15-1-8.5-6.5-14-15-15 8.5-1 14-6.5 15-15Z"
            fill="#4e79f5"
          />
        </svg>
      );
    case "convex":
      return (
        <svg viewBox="0 0 36 36" width="58" height="58" aria-label="Convex">
          <polygon points="18,4 30,11 30,25 18,32 6,25 6,11" fill="none" stroke="#f04100" strokeWidth="2.8" />
          <circle cx="18" cy="18" r="4.8" fill="#111" />
        </svg>
      );
    case "vite":
      return (
        <svg viewBox="0 0 36 36" width="58" height="58" aria-label="Vite">
          <path d="M31 8 18.8 30a1 1 0 0 1-1.7 0L5 8l13 2.6L31 8Z" fill="#646cff" />
          <path d="M24.5 5 15 7l-1.5 11.5 4.2-1-1 7.5 8.8-12.5-4.3 1L24.5 5Z" fill="#ffd62e" />
        </svg>
      );
    case "vercel":
      return (
        <svg viewBox="0 0 36 36" width="54" height="54" aria-label="Vercel">
          <polygon points="18,6 32,29 4,29" fill="#000" />
        </svg>
      );
    case "render":
      return (
        <svg viewBox="0 0 36 36" width="54" height="54" aria-label="Render">
          <path d="M8 28V16a10 10 0 1 1 10 10H8Z" fill="#000" />
        </svg>
      );
  }
}

const TECH_ROWS: Array<{ dir: "left" | "right"; items: Array<TechLogoId | null> }> = [
  {
    dir: "left",
    items: ["typescript", "nextjs", null, "react", "tailwind", null, "gemini", "langgraph", "python", "fastapi", null, "convex"],
  },
  {
    dir: "right",
    items: [null, "safe_browsing", "react", "tailwind", "convex", null, "vite", "chrome", null, "gsap", "vercel", "render"],
  },
  {
    dir: "left",
    items: ["python", "convex", null, "gemini", "nextjs", null, "typescript", "fastapi", "safe_browsing", "chrome", null, "vite"],
  },
  {
    dir: "right",
    items: ["typescript", "langgraph", "vite", "vercel", null, "gsap", "render", null, "gemini", "python", "react", null],
  },
];

export default function NoxisLandingSections() {
  const rootRef = useRef<HTMLDivElement>(null);
  const [scenarioIdx, setScenarioIdx] = useState(0);
  const [demoStep, setDemoStep] = useState(0);
  const [shieldMode, setShieldMode] = useState<"smart" | "automatic" | "manual">("smart");
  const [selectedNode, setSelectedNode] = useState(NEXUS_NODES[0]);
  const [relFilter, setRelFilter] = useState<string>("All");
  const [veilInput, setVeilInput] = useState(
    "My OTP is 482910 and API key is sk_live_example_9912 for account verification."
  );
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [selectedTech, setSelectedTech] = useState<TechLogoId | null>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const ctx = gsap.context(() => {
      // Staggered scroll-triggered reveals for every section ("reveal and reveal and reveal")
      const sections = gsap.utils.toArray<HTMLElement>("section, footer", root);
      sections.forEach((sec) => {
        const headers = sec.querySelectorAll(".nx-eyebrow, .nx-heading-dots, .nx-lead");
        if (headers.length) {
          gsap.from(headers, {
            y: 26,
            opacity: 0,
            duration: 0.72,
            stagger: 0.1,
            ease: "power3.out",
            clearProps: "transform",
            scrollTrigger: {
              trigger: sec,
              start: "top 84%",
              once: true,
            },
          });
        }

        const cards = sec.querySelectorAll(".nx-bento");
        if (cards.length) {
          gsap.from(cards, {
            y: 34,
            opacity: 0,
            duration: 0.68,
            stagger: 0.08,
            ease: "power3.out",
            clearProps: "transform",
            scrollTrigger: {
              trigger: cards[0],
              start: "top 86%",
              once: true,
            },
          });
        }
      });

      // Smooth GSAP hover micro-interactions on bento cards
      const hoverCards = gsap.utils.toArray<HTMLElement>(".nx-bento", root);
      hoverCards.forEach((card) => {
        const onEnter = () => gsap.to(card, { y: -4, duration: 0.25, ease: "power2.out" });
        const onLeave = () => gsap.to(card, { y: 0, duration: 0.3, ease: "power2.out" });
        card.addEventListener("mouseenter", onEnter);
        card.addEventListener("mouseleave", onLeave);
      });

      // Gentle bidirectional scroll parallax on full-fledged section flowers
      const flowers = gsap.utils.toArray<HTMLElement>(".nx-flora-bg", root);
      flowers.forEach((img) => {
        gsap.fromTo(
          img,
          { yPercent: -42, rotate: -3 },
          {
            yPercent: -58,
            rotate: 3,
            ease: "none",
            scrollTrigger: {
              trigger: img.parentElement,
              start: "top bottom",
              end: "bottom top",
              scrub: true,
            },
          }
        );
      });
    }, root);

    return () => ctx.revert();
  }, []);

  const scenario = DEMO_SCENARIOS[scenarioIdx];

  const redactPreview = (raw: string) =>
    raw
      .replace(/\b\d{6}\b/g, "[REDACTED_OTP]")
      .replace(/\b(sk_live_[A-Za-z0-9_]+|gnf_live_[A-Za-z0-9_]+)\b/g, "[REDACTED_API_KEY]")
      .replace(/\b[A-Z]{5}\d{4}[A-Z]\b/g, "[REDACTED_PAN]");

  const filteredNodes =
    relFilter === "All"
      ? NEXUS_NODES
      : NEXUS_NODES.filter((n) => n.rel === relFilter);

  return (
    <div ref={rootRef}>
      {/* 01 / THE UNKNOWN — Left: Cards, Right: Full-fledged Ink Poppy */}
      <section className="nx-section-dark" id="unknown">
        <img
          src="/images/NOXIS-botanical-assets/ink-poppy.png"
          alt=""
          aria-hidden="true"
          className="nx-flora-bg nx-flora-bg--right nx-flora-bg--dark"
        />
        <div className="nx-wrap" style={{ position: "relative", zIndex: 1 }}>
          <p className="nx-eyebrow">01 / THE UNKNOWN</p>
          <DotMatrix as="h2" wrap text="Not everything is what it seems." className="nx-heading-dots" />
          <p className="nx-lead">
            Deception hides in everyday messages, links, and payment requests. NOXIS surfaces the evidence first.
          </p>

          <div className="nx-grid-12">
            <div className="nx-col-7">
              <div className="nx-grid-12">
                <div className="nx-bento nx-bento--dark nx-bento--has-glitter nx-col-6">
                  <span className="nx-tag">01 — PHISHING</span>
                  <h3 className="nx-card-h">Familiar look. Hidden intent.</h3>
                  <p className="nx-card-p">Lookalike login portals flagged before credentials are entered.</p>
                  <DitherCanvas mode="dissolve" className="nx-bento__glitter" columns={38} />
                </div>
                <div className="nx-bento nx-bento--charcoal nx-bento--has-glitter nx-col-6">
                  <span className="nx-tag">02 — SOCIAL</span>
                  <h3 className="nx-card-h">Trust, weaponized.</h3>
                  <p className="nx-card-p">Urgency and authority lures exposed with clear indicators.</p>
                  <DitherCanvas mode="dissolve" className="nx-bento__glitter" columns={38} />
                </div>
                <div className="nx-bento nx-bento--dark nx-bento--has-glitter nx-col-6">
                  <span className="nx-tag">03 — FINANCIAL</span>
                  <h3 className="nx-card-h">One request. Real impact.</h3>
                  <p className="nx-card-p">Payment demands and QR lures inspected safely.</p>
                  <DitherCanvas mode="dissolve" className="nx-bento__glitter" columns={38} />
                </div>
                <div className="nx-bento nx-bento--charcoal nx-bento--has-glitter nx-col-6">
                  <span className="nx-tag">04 — IDENTITY</span>
                  <h3 className="nx-card-h">Verify the claim.</h3>
                  <p className="nx-card-p">Claimed brands checked against sender domains.</p>
                  <DitherCanvas mode="dissolve" className="nx-bento__glitter" columns={38} />
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 02 / THE NOXIS ECOSYSTEM — Left: Full-fledged Lotus Bloom, Right: Cards */}
      <section className="nx-section-light" id="ecosystem">
        <img
          src="/images/NOXIS-botanical-assets/lotus-bloom.png"
          alt=""
          aria-hidden="true"
          className="nx-flora-bg nx-flora-bg--left nx-flora-bg--light"
        />
        <div className="nx-wrap" style={{ position: "relative", zIndex: 1 }}>
          <p className="nx-eyebrow nx-eyebrow--light">02 / THE NOXIS ECOSYSTEM</p>
          <DotMatrix as="h2" wrap text="One system. Multiple layers of defense." className="nx-heading-dots" />
          <p className="nx-lead nx-lead--light">
            Six tightly integrated modules sharing one monochromatic intelligence architecture.
          </p>

          <div className="nx-grid-12">
            <div className="nx-col-4" />
            <div className="nx-col-8">
              <div className="nx-grid-12">
                <div className="nx-bento nx-bento--dark nx-bento--has-glitter nx-col-6">
                  <span className="nx-tag nx-tag--orange">NOXIS CORE</span>
                  <h3 className="nx-card-h">Multiple agents. One intelligence.</h3>
                  <p className="nx-card-p">Parallel LangGraph agents and deterministic risk policy.</p>
                  <Link href="/scanner" className="nx-btn-dark" style={{ width: "fit-content", position: "relative", zIndex: 2 }}>
                    <span className="nx-btn-dark__sq"><Chevron /></span>
                    <span>Open Scanner</span>
                  </Link>
                  <DitherCanvas mode="dissolve" className="nx-bento__glitter" columns={42} />
                </div>

                <div className="nx-bento nx-bento--white nx-col-6">
                  <span className="nx-tag nx-tag--light">NOXIS SHIELD</span>
                  <h3 className="nx-card-h">Defense beyond detection.</h3>
                  <p className="nx-card-p">Chrome MV3 DNR blocking, link inspection, and local rules.</p>
                  <Link href="/protection" className="nx-btn-light" style={{ width: "fit-content" }}>
                    <span className="nx-btn-light__sq"><Chevron /></span>
                    <span>Manage Shield</span>
                  </Link>
                </div>

                <div className="nx-bento nx-bento--soft nx-col-4">
                  <span className="nx-tag nx-tag--light">NOXIS INTEL</span>
                  <h3 className="nx-card-h">Intelligence that connects.</h3>
                  <Link href="/intelligence" style={{ fontSize: 12, fontWeight: 600 }}>Explore Intel →</Link>
                </div>

                <div className="nx-bento nx-bento--dark nx-bento--has-glitter nx-col-4">
                  <span className="nx-tag">NOXIS NEXUS</span>
                  <h3 className="nx-card-h">Every connection tells a story.</h3>
                  <Link href="/campaigns" style={{ fontSize: 12, fontWeight: 600, color: "var(--orange)", position: "relative", zIndex: 2 }}>
                    Open Nexus →
                  </Link>
                  <DitherCanvas mode="dissolve" className="nx-bento__glitter" columns={32} />
                </div>

                <div className="nx-bento nx-bento--tile nx-col-4">
                  <span className="nx-tag nx-tag--light">VEIL &amp; RECOVERY</span>
                  <h3 className="nx-card-h">Secrets stay yours.</h3>
                  <div style={{ display: "flex", gap: 12, fontSize: 12, fontWeight: 600 }}>
                    <Link href="/privacy">Veil →</Link>
                    <Link href="/incidents">Recovery →</Link>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 03 / BEYOND THE SURFACE — Left: Cards, Right: Full-fledged Ginkgo Leaves */}
      <section className="nx-section-dark">
        <img
          src="/images/NOXIS-botanical-assets/ginkgo-leaves.png"
          alt=""
          aria-hidden="true"
          className="nx-flora-bg nx-flora-bg--right nx-flora-bg--dark"
        />
        <div className="nx-wrap" style={{ position: "relative", zIndex: 1 }}>
          <p className="nx-eyebrow">03 / BEYOND THE SURFACE</p>
          <DotMatrix as="h2" wrap text="Look deeper. Understand more." className="nx-heading-dots" />
          <div className="nx-grid-12">
            <div className="nx-col-8">
              <div className="nx-grid-12">
                {[
                  { title: "Multimodal Intelligence", body: "Text, URLs, screenshots, emails, QR codes, and recruitment offers." },
                  { title: "Explainable Risk Engine", body: "Deterministic score contributions and coverage — never ungrounded guesses." },
                  { title: "Identity Consistency", body: "Claimed organization compared against sender and website domains." },
                  { title: "Multilingual Guidance", body: "Supports English, Hindi, and Bengali guidance workflows." },
                  { title: "Semantic Threat Memory", body: "Convex Vector Search retrieves similar reviewed scam patterns." },
                  { title: "Offline Browser Defense", body: "Local DNR blocklists continue enforcing when the backend is offline." },
                ].map((item) => (
                  <div key={item.title} className="nx-bento nx-bento--charcoal nx-col-6">
                    <h3 className="nx-card-h">{item.title}</h3>
                    <p className="nx-card-p">{item.body}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 04 / SYSTEM IN ACTION */}
      <section className="nx-section-light" id="how-it-works">
        <div className="nx-wrap">
          <p className="nx-eyebrow nx-eyebrow--light">04 / SYSTEM IN ACTION</p>
          <DotMatrix as="h2" wrap text="From suspicion to understanding." className="nx-heading-dots" />
          <p className="nx-lead nx-lead--light">
            Interactive synthetic fixture preview (labeled illustrative data — launch NOXIS for live backend execution).
          </p>

          <div style={{ marginBottom: 18 }}>
            <div className="nx-seg-bar" role="tablist" aria-label="Demo scenario">
              {DEMO_SCENARIOS.map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  className={`nx-seg-btn ${scenarioIdx === idx ? "is-active" : ""}`}
                  onClick={() => {
                    setScenarioIdx(idx);
                    setDemoStep(0);
                  }}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <div className="nx-bento nx-bento--dark">
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {["01 Submit", "02 Investigate", "03 Understand", "04 Protect"].map((label, idx) => (
                <button
                  key={label}
                  type="button"
                  className={`nx-seg-btn ${demoStep === idx ? "is-active" : ""}`}
                  style={{
                    background: demoStep === idx ? "var(--orange)" : "#171717",
                    color: "#ffffff",
                  }}
                  onClick={() => setDemoStep(idx)}
                >
                  {label}
                </button>
              ))}
            </div>

            {demoStep === 0 && (
              <div>
                <p className="nx-eyebrow">STEP 01 / SYNTHETIC INPUT FIXTURE</p>
                <p style={{ fontSize: 13.5, lineHeight: 1.65 }}>{scenario.input}</p>
              </div>
            )}
            {demoStep === 1 && (
              <div className="nx-grid-12">
                {scenario.agents.map((a) => (
                  <div key={a.name} className="nx-bento nx-bento--charcoal nx-col-3">
                    <span className="nx-tag nx-tag--orange">{a.status}</span>
                    <p style={{ fontWeight: 600, fontSize: 13 }}>{a.name}</p>
                    <p className="nx-card-p">{a.note}</p>
                  </div>
                ))}
              </div>
            )}
            {demoStep === 2 && (
              <div>
                <p className="nx-eyebrow">STEP 03 / ILLUSTRATIVE TRUST REPORT</p>
                <p style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>{scenario.verdict}</p>
                <p className="nx-card-p">Sanitized input: {scenario.redacted}</p>
              </div>
            )}
            {demoStep === 3 && (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 14 }}>
                <div>
                  <p className="nx-eyebrow">STEP 04 / PROTECTIVE ACTION</p>
                  <p style={{ fontSize: 14, fontWeight: 600 }}>{scenario.action}</p>
                </div>
                <Link href="/scanner" className="nx-btn-dark">
                  <span className="nx-btn-dark__sq"><Chevron /></span>
                  <span>Run Live Scan</span>
                </Link>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 05 / THE INTELLIGENCE ENGINE — Left: Full-fledged Eucalyptus Branch, Right: LangGraph Nodes */}
      <section className="nx-section-dark">
        <img
          src="/images/NOXIS-botanical-assets/eucalyptus-branch.png"
          alt=""
          aria-hidden="true"
          className="nx-flora-bg nx-flora-bg--left nx-flora-bg--dark"
        />
        <div className="nx-wrap" style={{ position: "relative", zIndex: 1 }}>
          <p className="nx-eyebrow">05 / THE INTELLIGENCE ENGINE</p>
          <DotMatrix as="h2" wrap text="Not one model. An orchestrated system." className="nx-heading-dots" />
          <p className="nx-lead">
            Mirrors the actual LangGraph execution pipeline in <code>backend/ai/app/graph/workflow.py</code>.
          </p>

          <div className="nx-grid-12">
            <div className="nx-col-4" />
            <div className="nx-col-8">
              <div className="nx-grid-12">
                {[
                  "01 / MULTIMODAL INPUT",
                  "02 / PRIVACY GATEWAY",
                  "03 / EXTRACTION AGENT",
                  "04 / PARALLEL AGENTS (Social, Financial, Domain, Reputation, Privacy, Retrieval)",
                  "05 / EVIDENCE AGGREGATION",
                  "06 / DETERMINISTIC RISK ENGINE",
                  "07 / SYNTHESIS + CRITIC",
                  "08 / STRUCTURED TRUST REPORT",
                ].map((node, i) => (
                  <div
                    key={node}
                    className={`nx-bento ${i === 3 ? "nx-bento--dark nx-col-12" : "nx-bento--charcoal nx-col-6"}`}
                    style={{
                      minHeight: "auto",
                      ...(i === 3 ? { borderColor: "var(--orange)" } : {}),
                    }}
                  >
                    <span className={`nx-tag ${i === 3 ? "nx-tag--orange" : ""}`}>LANGGRAPH NODE</span>
                    <p style={{ fontSize: 13, fontWeight: 600 }}>{node}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 06 / PROACTIVE DEFENSE (NOXIS SHIELD) — Left: Shield Mockup, Right: Full-fledged Wildflower Branch */}
      <section className="nx-section-light" id="protection">
        <img
          src="/images/NOXIS-botanical-assets/wildflower-branch.png"
          alt=""
          aria-hidden="true"
          className="nx-flora-bg nx-flora-bg--right nx-flora-bg--light"
        />
        <div className="nx-wrap" style={{ position: "relative", zIndex: 1 }}>
          <p className="nx-eyebrow nx-eyebrow--light">06 / PROACTIVE DEFENSE</p>
          <DotMatrix as="h2" wrap text="Security that follows you." className="nx-heading-dots" />
          <p className="nx-lead nx-lead--light">
            NOXIS Shield brings threat intelligence into your browser. Block known malicious
            destinations via Chrome DNR, inspect supported suspicious links, and control trust locally.
          </p>

          <div className="nx-grid-12">
            <div className="nx-col-6">
              <div className="nx-bento nx-bento--dark nx-bento--has-glitter" style={{ width: "100%" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <Logo style={{ width: 20, height: 20 }} />
                    <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: "0.14em" }}>NOXIS SHIELD</span>
                  </div>
                  <span className="nx-tag nx-tag--orange">MV3 LOCAL GUARD</span>
                </div>
                <p style={{ fontSize: 24, fontWeight: 700 }}>Protected.</p>
                <div className="nx-seg-bar" style={{ width: "100%" }}>
                  {(["smart", "automatic", "manual"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      style={{ flex: 1, textTransform: "capitalize" }}
                      className={`nx-seg-btn ${shieldMode === m ? "is-active" : ""}`}
                      onClick={() => setShieldMode(m)}
                    >
                      {m}
                    </button>
                  ))}
                </div>
                <a
                  href="https://github.com/KaverishaBhakat/Studio1/tree/main/extension"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="nx-btn-dark"
                  style={{ width: "fit-content", position: "relative", zIndex: 2 }}
                >
                  <span className="nx-btn-dark__sq"><Chevron /></span>
                  <span>Get NOXIS Shield</span>
                </a>
                <DitherCanvas mode="dissolve" className="nx-bento__glitter" columns={46} />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 07 / ENGINEERED DIFFERENTLY — Animated 4-row Technology Logo Marquee */}
      <section className="nx-section-dark" id="technology">
        <div className="nx-wrap">
          <div style={{ textAlign: "center", maxWidth: 780, margin: "0 auto 40px" }}>
            <p className="nx-eyebrow" style={{ marginBottom: 10 }}>07 / WORKS WITH YOUR STACK</p>
            <h2 className="nx-h2" style={{ marginBottom: 8 }}>
              Intelligence by design.{" "}
              <span style={{ color: "var(--muted)" }}>
                Plug NOXIS into the stack already powering your defense. Every verdict comes back explained, with evidence.
              </span>
            </h2>
          </div>

          <div className="nx-tech-marquee">
            {TECH_ROWS.map((row, rIdx) => (
              <div
                key={rIdx}
                className={`nx-tech-row ${row.dir === "left" ? "nx-tech-row--left" : "nx-tech-row--right"}`}
              >
                {[...row.items, ...row.items].map((item, tIdx) => {
                  if (!item) {
                    return (
                      <div
                        key={`${rIdx}-${tIdx}`}
                        className="nx-tech-tile nx-tech-tile--spacer"
                        aria-hidden="true"
                      />
                    );
                  }
                  const isSelected = selectedTech === item;
                  return (
                    <button
                      key={`${rIdx}-${tIdx}`}
                      type="button"
                      onClick={() => setSelectedTech(isSelected ? null : item)}
                      aria-label={TECH_LABELS[item]}
                      className={`nx-tech-tile nx-tech-tile--light ${isSelected ? "nx-tech-tile--selected" : ""}`}
                    >
                      <TechLogoMark id={item} />
                      {isSelected && (
                        <span className="nx-tech-tile__label">{TECH_LABELS[item]}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>

          <div style={{ display: "flex", justifyContent: "center", marginTop: 36 }}>
            <Link
              href="/intelligence"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 10,
                padding: "10px 16px 10px 22px",
                borderRadius: 9999,
                background: "#ffffff",
                color: "#000000",
                fontSize: 13,
                fontWeight: 600,
              }}
            >
              <span>Explore NOXIS Intel</span>
              <span
                style={{
                  display: "grid",
                  placeItems: "center",
                  width: 26,
                  height: 26,
                  borderRadius: 9999,
                  background: "#000000",
                  color: "#ffffff",
                }}
              >
                <Chevron />
              </span>
            </Link>
          </div>
        </div>
      </section>

      {/* 08 / CONNECTED INTELLIGENCE (NOXIS NEXUS) */}
      <section className="nx-section-light">
        <div className="nx-wrap">
          <p className="nx-eyebrow nx-eyebrow--light">08 / CONNECTED INTELLIGENCE</p>
          <DotMatrix as="h2" wrap text="Deception leaves traces. Connect them." className="nx-heading-dots" />
          <p className="nx-lead nx-lead--light">
            Synthetic NOXIS Nexus preview: similarity highlights shared patterns and does not prove common criminal ownership.
          </p>

          <div style={{ marginBottom: 16 }}>
            <div className="nx-seg-bar">
              {["All", "Exact Match", "Semantic Similarity", "Inferred Relationship", "Reviewed Relationship"].map((r) => (
                <button
                  key={r}
                  type="button"
                  className={`nx-seg-btn ${relFilter === r ? "is-active" : ""}`}
                  onClick={() => setRelFilter(r)}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>

          <div className="nx-grid-12">
            <div className="nx-bento nx-bento--dark nx-col-8" style={{ minHeight: 280, position: "relative" }}>
              <svg viewBox="0 0 100 100" style={{ width: "100%", height: 220 }} aria-label="NOXIS Nexus graph preview">
                <line x1="18" y1="26" x2="52" y2="20" stroke="#555" strokeWidth="0.6" />
                <line x1="52" y1="20" x2="80" y2="42" stroke="#f04100" strokeWidth="0.6" strokeDasharray="2 2" />
                <line x1="34" y1="72" x2="52" y2="20" stroke="#888" strokeWidth="0.6" />
                <line x1="70" y1="78" x2="80" y2="42" stroke="#555" strokeWidth="0.6" />
                {filteredNodes.map((n) => (
                  <g
                    key={n.id}
                    onClick={() => setSelectedNode(n)}
                    style={{ cursor: "pointer" }}
                  >
                    <circle
                      cx={n.x}
                      cy={n.y}
                      r={selectedNode.id === n.id ? 4.4 : 3.2}
                      fill={selectedNode.id === n.id ? "#f04100" : "#ffffff"}
                    />
                    <text x={n.x} y={n.y + 8} textAnchor="middle" fill="#d4d4d4" fontSize="3.2">
                      {n.label}
                    </text>
                  </g>
                ))}
              </svg>
            </div>

            <div className="nx-bento nx-bento--white nx-col-4">
              <span className="nx-tag nx-tag--light">NODE INSPECTOR</span>
              <h3 className="nx-card-h">{selectedNode.label}</h3>
              <p className="nx-card-p">Type: {selectedNode.kind}</p>
              <p className="nx-card-p">Relationship: {selectedNode.rel}</p>
              <Link href="/campaigns" className="nx-btn-light" style={{ width: "fit-content" }}>
                <span className="nx-btn-light__sq"><Chevron /></span>
                <span>Open Full Graph</span>
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* 09 / PRIVACY BY DESIGN (NOXIS VEIL) — Left: Full-fledged Cosmos Blossoms, Right: Veil Demo */}
      <section className="nx-section-dark">
        <img
          src="/images/NOXIS-botanical-assets/cosmos-blossoms.png"
          alt=""
          aria-hidden="true"
          className="nx-flora-bg nx-flora-bg--left nx-flora-bg--dark"
        />
        <div className="nx-wrap" style={{ position: "relative", zIndex: 1 }}>
          <p className="nx-eyebrow">09 / PRIVACY BY DESIGN</p>
          <DotMatrix as="h2" wrap text="Protection should never cost you your privacy." className="nx-heading-dots" />

          <div className="nx-grid-12">
            <div className="nx-col-4" />
            <div className="nx-col-8">
              <div className="nx-grid-12">
                <div className="nx-bento nx-bento--charcoal nx-col-12">
                  <span className="nx-tag">SYNTHETIC INPUT</span>
                  <textarea
                    value={veilInput}
                    onChange={(e) => setVeilInput(e.target.value)}
                    rows={3}
                    style={{
                      width: "100%",
                      background: "#000",
                      color: "#fff",
                      border: "1px solid #303030",
                      borderRadius: 8,
                      padding: 12,
                      fontFamily: "var(--mono)",
                      fontSize: 12.5,
                    }}
                  />
                </div>
                <div className="nx-bento nx-bento--white nx-col-12">
                  <span className="nx-tag nx-tag--orange">NOXIS VEIL REDACTED OUTPUT</span>
                  <p style={{ fontSize: 13, fontWeight: 600, lineHeight: 1.6 }}>
                    {redactPreview(veilInput)}
                  </p>
                  <Link href="/privacy" style={{ fontSize: 12, fontWeight: 600 }}>
                    Open Privacy Workspace →
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 10 / QUESTIONS (FAQ) */}
      <section className="nx-section-light" id="faq">
        <div className="nx-wrap">
          <p className="nx-eyebrow nx-eyebrow--light">10 / QUESTIONS</p>
          <DotMatrix as="h2" wrap text="Frequently asked." className="nx-heading-dots" />
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {FAQ_ITEMS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.q} className="nx-bento nx-bento--white" style={{ padding: "16px 20px", minHeight: "auto", gap: 6 }}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      width: "100%",
                      border: 0,
                      background: "transparent",
                      textAlign: "left",
                      fontFamily: "var(--mono)",
                      fontSize: 14,
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    <span>
                      {String(idx + 1).padStart(2, "0")} / {item.q}
                    </span>
                    <span>{isOpen ? "−" : "+"}</span>
                  </button>
                  {isOpen && (
                    <p style={{ fontSize: 13, lineHeight: 1.65, color: "#4a4a4e", marginTop: 8 }}>
                      {item.a}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* FINAL CTA & FOOTER */}
      <footer className="nx-footer">
        <div className="nx-wrap">
          <div style={{ marginBottom: 56, display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 24, alignItems: "flex-end" }}>
            <div>
              <DotMatrix as="h2" wrap text="See what others miss." className="nx-heading-dots" />
              <p className="nx-lead" style={{ marginBottom: 0 }}>
                Investigate the unknown, understand the evidence and take control of your digital safety.
              </p>
            </div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <Link href="/dashboard" className="nx-btn-dark">
                <span className="nx-btn-dark__sq"><Chevron /></span>
                <span>Launch NOXIS</span>
              </Link>
              <a
                href="https://github.com/KaverishaBhakat/Studio1/tree/main/extension"
                target="_blank"
                rel="noopener noreferrer"
                className="nx-btn-light"
              >
                <span className="nx-btn-light__sq"><Chevron /></span>
                <span>Get NOXIS Shield</span>
              </a>
            </div>
          </div>

          <div className="nx-grid-12" style={{ borderTop: "1px solid #222222", paddingTop: 32 }}>
            <div className="nx-col-4">
              <p style={{ fontWeight: 700, letterSpacing: "0.14em" }}>NOXIS</p>
              <p style={{ fontSize: 11, color: "var(--muted)", marginTop: 6 }}>
                AGENTIC DIGITAL SECURITY — See beyond deception.
              </p>
            </div>
            <div className="nx-col-4" style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12 }}>
              <span style={{ color: "var(--muted)", fontSize: 10, letterSpacing: "0.12em" }}>PLATFORM</span>
              <Link href="/dashboard">Command Center</Link>
              <Link href="/scanner">Multimodal Scanner</Link>
              <Link href="/history">Investigation Archive</Link>
            </div>
            <div className="nx-col-4" style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12 }}>
              <span style={{ color: "var(--muted)", fontSize: 10, letterSpacing: "0.12em" }}>INTELLIGENCE & PROTECTION</span>
              <Link href="/intelligence">NOXIS Intel</Link>
              <Link href="/campaigns">NOXIS Nexus</Link>
              <Link href="/protection">NOXIS Shield</Link>
              <Link href="/incidents">NOXIS Recovery</Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
