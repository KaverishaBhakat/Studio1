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

function BotanicalSpecimen({
  src,
  alt,
  code,
  tone,
}: {
  src: string;
  alt: string;
  code: string;
  tone: "dark" | "light";
}) {
  return (
    <div className={`nx-specimen ${tone === "dark" ? "nx-specimen--dark" : "nx-specimen--light"}`}>
      <div style={{ width: "100%", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span className={`nx-tag ${tone === "light" ? "nx-tag--light" : ""}`}>{code}</span>
        <span style={{ fontSize: 10, letterSpacing: "0.14em", opacity: 0.55 }}>NOXIS // FLORA</span>
      </div>
      <img src={src} alt={alt} className="nx-specimen__img" />
      <div style={{ width: "100%", fontSize: 10, letterSpacing: "0.12em", opacity: 0.5, textAlign: "right" }}>
        MONOCHROME STUDY
      </div>
    </div>
  );
}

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

      // Gentle bidirectional scroll parallax on botanical specimen art
      const specimens = gsap.utils.toArray<HTMLElement>(".nx-specimen__img", root);
      specimens.forEach((img) => {
        gsap.fromTo(
          img,
          { y: 20, rotate: -2 },
          {
            y: -20,
            rotate: 2,
            ease: "none",
            scrollTrigger: {
              trigger: img,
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
      {/* 01 / THE UNKNOWN — Left: Cards, Right: Ink Poppy */}
      <section className="nx-section-dark" id="unknown">
        <div className="nx-wrap">
          <p className="nx-eyebrow">01 / THE UNKNOWN</p>
          <DotMatrix as="h2" wrap text="Not everything is what it seems." className="nx-heading-dots" />
          <p className="nx-lead">
            Deception hides in everyday messages, links, and payment requests. NOXIS surfaces the evidence first.
          </p>

          <div className="nx-grid-12" style={{ alignItems: "stretch" }}>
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

            <div className="nx-col-5" style={{ display: "flex" }}>
              <BotanicalSpecimen
                src="/images/NOXIS-botanical-assets/ink-poppy.png"
                alt="Monochrome ink poppy illustration"
                code="SPECIMEN 01 // INK POPPY"
                tone="dark"
              />
            </div>
          </div>
        </div>
      </section>

      {/* 02 / THE NOXIS ECOSYSTEM — Left: Lotus Bloom, Right: Cards */}
      <section className="nx-section-light" id="ecosystem">
        <div className="nx-wrap">
          <p className="nx-eyebrow nx-eyebrow--light">02 / THE NOXIS ECOSYSTEM</p>
          <DotMatrix as="h2" wrap text="One system. Multiple layers of defense." className="nx-heading-dots" />
          <p className="nx-lead nx-lead--light">
            Six tightly integrated modules sharing one monochromatic intelligence architecture.
          </p>

          <div className="nx-grid-12" style={{ alignItems: "stretch" }}>
            <div className="nx-col-4" style={{ display: "flex" }}>
              <BotanicalSpecimen
                src="/images/NOXIS-botanical-assets/lotus-bloom.png"
                alt="Monochrome lotus bloom illustration"
                code="SPECIMEN 02 // LOTUS BLOOM"
                tone="light"
              />
            </div>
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
                  <span className="nx-tag nx-tag--light">VEIL & RECOVERY</span>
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

      {/* 03 / BEYOND THE SURFACE — Left: Cards, Right: Ginkgo Leaves */}
      <section className="nx-section-dark">
        <div className="nx-wrap">
          <p className="nx-eyebrow">03 / BEYOND THE SURFACE</p>
          <DotMatrix as="h2" wrap text="Look deeper. Understand more." className="nx-heading-dots" />
          <div className="nx-grid-12" style={{ alignItems: "stretch" }}>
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
            <div className="nx-col-4" style={{ display: "flex" }}>
              <BotanicalSpecimen
                src="/images/NOXIS-botanical-assets/ginkgo-leaves.png"
                alt="Monochrome ginkgo leaves illustration"
                code="SPECIMEN 03 // GINKGO LEAVES"
                tone="dark"
              />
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

      {/* 05 / THE INTELLIGENCE ENGINE — Left: Eucalyptus Branch, Right: LangGraph Nodes */}
      <section className="nx-section-dark">
        <div className="nx-wrap">
          <p className="nx-eyebrow">05 / THE INTELLIGENCE ENGINE</p>
          <DotMatrix as="h2" wrap text="Not one model. An orchestrated system." className="nx-heading-dots" />
          <p className="nx-lead">
            Mirrors the actual LangGraph execution pipeline in <code>backend/ai/app/graph/workflow.py</code>.
          </p>

          <div className="nx-grid-12" style={{ alignItems: "stretch" }}>
            <div className="nx-col-4" style={{ display: "flex" }}>
              <BotanicalSpecimen
                src="/images/NOXIS-botanical-assets/eucalyptus-branch.png"
                alt="Monochrome eucalyptus branch illustration"
                code="SPECIMEN 04 // EUCALYPTUS"
                tone="dark"
              />
            </div>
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

      {/* 06 / PROACTIVE DEFENSE (NOXIS SHIELD) — Left: Shield Mockup, Right: Wildflower Branch */}
      <section className="nx-section-light" id="protection">
        <div className="nx-wrap">
          <p className="nx-eyebrow nx-eyebrow--light">06 / PROACTIVE DEFENSE</p>
          <DotMatrix as="h2" wrap text="Security that follows you." className="nx-heading-dots" />
          <p className="nx-lead nx-lead--light">
            NOXIS Shield brings threat intelligence into your browser. Block known malicious
            destinations via Chrome DNR, inspect supported suspicious links, and control trust locally.
          </p>

          <div className="nx-grid-12" style={{ alignItems: "stretch" }}>
            <div className="nx-col-6" style={{ display: "flex" }}>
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
                <Link href="/extension" className="nx-btn-dark" style={{ width: "fit-content", position: "relative", zIndex: 2 }}>
                  <span className="nx-btn-dark__sq"><Chevron /></span>
                  <span>Get NOXIS Shield</span>
                </Link>
                <DitherCanvas mode="dissolve" className="nx-bento__glitter" columns={46} />
              </div>
            </div>
            <div className="nx-col-6" style={{ display: "flex" }}>
              <BotanicalSpecimen
                src="/images/NOXIS-botanical-assets/wildflower-branch.png"
                alt="Monochrome wildflower branch illustration"
                code="SPECIMEN 05 // WILDFLOWER"
                tone="light"
              />
            </div>
          </div>
        </div>
      </section>

      {/* 07 / ENGINEERED DIFFERENTLY */}
      <section className="nx-section-dark" id="technology">
        <div className="nx-wrap">
          <p className="nx-eyebrow">07 / ENGINEERED DIFFERENTLY</p>
          <DotMatrix as="h2" wrap text="Intelligence by design. Trust by architecture." className="nx-heading-dots" />
          <div className="nx-grid-12">
            {[
              { tag: "01 / AGENTIC", name: "Google Gemini + LangGraph", desc: "Multimodal understanding and parallel specialized agent orchestration." },
              { tag: "02 / MEMORY", name: "Convex + Vector Search", desc: "Reactive investigation state and Gemini Embeddings for scam-pattern retrieval." },
              { tag: "03 / BACKEND", name: "Python + FastAPI + Pydantic", desc: "Validated APIs, structured evidence packets, and deterministic risk policies." },
              { tag: "04 / BROWSER", name: "Chrome MV3 + DNR + Vite", desc: "Local Declarative Net Request blocking and offline protection controls." },
              { tag: "05 / REPUTATION", name: "Safe Browsing & Threat Feed", desc: "Configured external reputation checks and reviewed indicator feeds." },
              { tag: "06 / EXPERIENCE", name: "Next.js + React + TypeScript", desc: "Unified monochromatic brutalist interface across web and extension." },
              { tag: "07 / GRAPHS", name: "Interactive SVG & Evidence", desc: "Campaign relationship visualization and explainable score breakdowns." },
              { tag: "08 / PRIVACY", name: "NOXIS Veil + HMAC + Scoped Tokens", desc: "Local input redaction, signed internal callbacks, and ephemeral device sessions." },
              { tag: "09 / INFRASTRUCTURE", name: "Vercel + Render + Convex (Planned)", desc: "Separated frontend, FastAPI worker, and Convex reactive datastore." },
            ].map((b) => (
              <div key={b.tag} className="nx-bento nx-bento--charcoal nx-col-4">
                <span className="nx-tag">{b.tag}</span>
                <h3 className="nx-card-h">{b.name}</h3>
                <p className="nx-card-p">{b.desc}</p>
              </div>
            ))}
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

      {/* 09 / PRIVACY BY DESIGN (NOXIS VEIL) — Left: Cosmos Blossoms, Right: Veil Demo */}
      <section className="nx-section-dark">
        <div className="nx-wrap">
          <p className="nx-eyebrow">09 / PRIVACY BY DESIGN</p>
          <DotMatrix as="h2" wrap text="Protection should never cost you your privacy." className="nx-heading-dots" />

          <div className="nx-grid-12" style={{ alignItems: "stretch" }}>
            <div className="nx-col-4" style={{ display: "flex" }}>
              <BotanicalSpecimen
                src="/images/NOXIS-botanical-assets/cosmos-blossoms.png"
                alt="Monochrome cosmos blossoms illustration"
                code="SPECIMEN 06 // COSMOS"
                tone="dark"
              />
            </div>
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
              <Link href="/extension" className="nx-btn-light">
                <span className="nx-btn-light__sq"><Chevron /></span>
                <span>Get NOXIS Shield</span>
              </Link>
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
