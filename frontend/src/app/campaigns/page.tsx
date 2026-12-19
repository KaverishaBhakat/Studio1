"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import AppShell from "@/components/AppShell";
import { noxisApi } from "@/lib/api";
import { getSession } from "@/lib/session";

export default function CampaignsPage() {
  const [campaigns, setCampaigns] = useState<Array<Record<string, unknown>>>([]);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    void noxisApi
      .listCampaigns(getSession()?.token)
      .then((res) => setCampaigns(res.campaigns ?? []))
      .catch(() => setNotice("Campaign intelligence unavailable (backend offline)."));
  }, []);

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
          <div className="nx-bento nx-bento--charcoal" style={{ borderColor: "var(--orange)" }}>
            <p style={{ fontSize: 12 }}>{notice}</p>
          </div>
        )}

        <div className="nx-grid-12">
          {!campaigns.length ? (
            <div className="nx-bento nx-bento--white nx-col-12">
              <p className="nx-card-p">No campaign candidates found. Seed datasets or run investigations first.</p>
            </div>
          ) : (
            campaigns.map((c, idx) => {
              const id = String(c.campaignId ?? c._id ?? idx);
              return (
                <div key={id} className="nx-bento nx-bento--white nx-col-4">
                  <span className="nx-tag nx-tag--light">{String(c.category ?? "CAMPAIGN")}</span>
                  <h2 className="nx-card-h">{String(c.title ?? id)}</h2>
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
