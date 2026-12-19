import React from "react";
import AppShell from "@/components/AppShell";

const ARTICLES = [
  {
    cat: "PHISHING",
    title: "Lookalike login portals",
    signs: "Urgent account suspension notices, mismatched sender domains, credential prompts.",
    steps: "Inspect the domain independently, never click unverified links, use NOXIS Shield.",
  },
  {
    cat: "RECRUITMENT SCAMS",
    title: "Advance-fee onboarding lures",
    signs: "Unusually high pay, requests for equipment deposits or KYC fees.",
    steps: "Verify the employer on official career domains before sharing documents or funds.",
  },
  {
    cat: "QR SCAMS",
    title: "Payment-request QR deception",
    signs: "Claims that scanning a QR code is required to receive a refund or prize.",
    steps: "Scanning a payment QR authorizes outgoing transfers, never incoming refunds.",
  },
  {
    cat: "DIGITAL ARREST SCAMS",
    title: "Coercive authority impersonation",
    signs: "Video calls claiming law-enforcement warrants and demanding immediate escrow.",
    steps: "Disconnect immediately and verify via official police or cybercrime helpline 1930.",
  },
];

export default function KnowledgeBasePage() {
  return (
    <AppShell title="Knowledge Base">
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="nx-bento nx-bento--dark">
          <p className="nx-eyebrow">10 / KNOWLEDGE BASE</p>
          <h1 className="nx-h2" style={{ marginBottom: 4 }}>Knowledge is a layer of defense.</h1>
          <p className="nx-card-p">
            Official reporting in India: Cybercrime Helpline 1930 · https://cybercrime.gov.in/
          </p>
        </div>

        <div className="nx-grid-12">
          {ARTICLES.map((a) => (
            <article key={a.cat} className="nx-bento nx-bento--white nx-col-6">
              <span className="nx-tag nx-tag--light">{a.cat}</span>
              <h2 className="nx-card-h">{a.title}</h2>
              <p className="nx-card-p"><strong>Warning signs:</strong> {a.signs}</p>
              <p className="nx-card-p"><strong>Safe verification:</strong> {a.steps}</p>
            </article>
          ))}
        </div>
      </div>
    </AppShell>
  );
}
