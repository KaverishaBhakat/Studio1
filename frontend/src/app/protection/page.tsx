import React from "react";
import Link from "next/link";
import AppShell from "@/components/AppShell";
import { Chevron } from "@/components/Icons";

export default function ProtectionCenterPage() {
  return (
    <AppShell title="NOXIS Shield">
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="nx-bento nx-bento--dark">
          <p className="nx-eyebrow">07 / NOXIS SHIELD</p>
          <h1 className="nx-h2" style={{ marginBottom: 4 }}>Defense beyond the dashboard.</h1>
          <p className="nx-card-p">
            Personal blocklists and protection history are stored locally inside NOXIS Shield (Chrome MV3). The website cannot directly read extension storage.
          </p>
          <Link href="/extension" className="nx-btn-dark" style={{ width: "fit-content" }}>
            <span className="nx-btn-dark__sq"><Chevron /></span>
            <span>Extension Installation Guide</span>
          </Link>
        </div>

        <div className="nx-grid-12">
          <div className="nx-bento nx-bento--white nx-col-4">
            <span className="nx-tag nx-tag--light">DNR ENFORCEMENT</span>
            <h2 className="nx-card-h">Automatic Blocking</h2>
            <p className="nx-card-p">
              Enforces Chrome Declarative Net Request rules for synced threat-feed indicators and your personal blocklist.
            </p>
          </div>
          <div className="nx-bento nx-bento--soft nx-col-4">
            <span className="nx-tag nx-tag--light">LINK INSPECTION</span>
            <h2 className="nx-card-h">Smart & Automatic</h2>
            <p className="nx-card-p">
              Intercepts suspicious external links before navigation and routes to the NOXIS Shield warning interstitial.
            </p>
          </div>
          <div className="nx-bento nx-bento--tile nx-col-4">
            <span className="nx-tag nx-tag--light">OFFLINE GUARD</span>
            <h2 className="nx-card-h">Resilient Defense</h2>
            <p className="nx-card-p">
              Continues enforcing installed DNR rules and local lexical heuristics when the backend is unavailable.
            </p>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
