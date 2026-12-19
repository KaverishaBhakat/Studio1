"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import AppShell from "@/components/AppShell";
import { errorMessage, noxisApi } from "@/lib/api";

export default function CampaignsPage() {
  const [campaigns, setCampaigns] = useState<Array<Record<string, unknown>>>([]);
  const [notice, setNotice] = useState("");

  const [loading, setLoading] = useState(true);
  const load = () => {
    setLoading(true);
    setNotice("");
    noxisApi
      .listCampaigns()
      .then((res) => setCampaigns(res ?? []))
      .catch((err) => setNotice(`Campaign intelligence unavailable: ${errorMessage(err)}`))
      .finally(() => setLoading(false));
  };
  useEffect(load, []);

  return (
    <AppShell title="NOXIS Nexus">
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="nx-bento nx-bento--dark">
          <p className="nx-eyebrow">04 / NOXIS NEXUS</p>
          <h1 className="nx-h2" style={{ marginBottom: 4 }}>Every connection matters.</h1>
          <p className="nx-card-p">
            Explore campaign candidates and reviewed pattern relationships. Semantic similarity does not prove common criminal ownership.
          </p>
        </div>

        {notice && (
          <div role="alert" className="nx-bento nx-bento--charcoal" style={{ borderColor: "var(--orange)", flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <p style={{ fontSize: 12 }}>{notice}</p>
            <button type="button" className="nx-btn-light" onClick={load}><span>Retry</span></button>
          </div>
        )}

        <div className="nx-grid-12">
          {!campaigns.length ? (
            <div className="nx-bento nx-bento--white nx-col-12">
              <p className="nx-card-p">{loading ? "Loading…" : "No active campaigns. Campaigns appear when a reviewer approves linked reports (≥2 shared signals)."}</p>
            </div>
          ) : (
            campaigns.map((c, idx) => {
              const id = String(c.campaignId ?? c._id ?? idx);
              return (
                <div key={id} className="nx-bento nx-bento--white nx-col-4">
                  <span className="nx-tag nx-tag--light">{Array.isArray(c.categories) ? (c.categories as string[]).join(", ") : "CAMPAIGN"}</span>
                  <h2 className="nx-card-h">{String(c.name ?? id)}</h2>
                  <p className="nx-card-p">{String(c.memberCount ?? 0)} linked entities{c.updatedAt ? ` · updated ${new Date(Number(c.updatedAt)).toLocaleDateString()}` : ""}</p>
                  <Link href={`/campaigns/${encodeURIComponent(id)}`} style={{ fontSize: 12, fontWeight: 600 }}>
                    Open Graph →
                  </Link>
                </div>
              );
            })
          )}
        </div>
      </div>
    </AppShell>
  );
}
