"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Logo } from "./Icons";
import { noxisApi } from "@/lib/api";
import { currentUser, getAccessToken, signOut } from "@/lib/auth";

const NAV_GROUPS = [
  {
    label: "COMMAND",
    items: [
      { label: "Overview", href: "/dashboard" },
      { label: "New Investigation", href: "/scanner" },
      { label: "History", href: "/history" },
    ],
  },
  {
    label: "INTELLIGENCE",
    items: [
      { label: "NOXIS Intel", href: "/intelligence" },
      { label: "NOXIS Nexus", href: "/campaigns" },
      { label: "Identity Analysis", href: "/identity" },
    ],
  },
  {
    label: "PROTECTION",
    items: [
      { label: "NOXIS Shield", href: "/protection" },
      { label: "NOXIS Veil", href: "/privacy" },
      { label: "Install Extension", href: "/extension" },
    ],
  },
  {
    label: "RECOVERY",
    items: [
      { label: "NOXIS Recovery", href: "/incidents" },
      { label: "Knowledge Base", href: "/knowledge" },
    ],
  },
  {
    label: "SYSTEM",
    items: [{ label: "Settings", href: "/settings" }],
  },
];

export default function AppShell({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [backendStatus, setBackendStatus] = useState<"checking" | "online" | "degraded" | "offline">("checking");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [user, setUser] = useState<ReturnType<typeof currentUser>>(null);
  const [authChecked, setAuthChecked] = useState(false);

  // Protected route guard. Real authorization is enforced server-side (FastAPI + Convex);
  // this only keeps signed-out users out of screens that cannot work for them.
  useEffect(() => {
    let active = true;
    const check = async () => {
      const token = await getAccessToken().catch(() => null);
      if (!active) return;
      if (!token) {
        const next = typeof window !== "undefined" ? window.location.pathname + window.location.search : "/dashboard";
        router.replace(`/login?next=${encodeURIComponent(next)}`);
        return;
      }
      setUser(currentUser());
      setAuthChecked(true);
    };
    void check();
    const onAuth = () => void check();
    window.addEventListener("noxis-auth", onAuth);
    return () => {
      active = false;
      window.removeEventListener("noxis-auth", onAuth);
    };
  }, [router]);

  useEffect(() => {
    let active = true;
    const probe = () =>
      noxisApi
        .ready()
        .then((r) => active && setBackendStatus(r.status === "ready" ? "online" : "degraded"))
        .catch(() => active && setBackendStatus("offline"));
    void probe();
    const t = setInterval(probe, 30_000);
    return () => {
      active = false;
      clearInterval(t);
    };
  }, []);

  const handleSignOut = async () => {
    await signOut();
    router.replace("/login");
  };

  if (!authChecked) {
    return (
      <div style={{ minHeight: "100vh", background: "#000", color: "#a09fa3", display: "grid", placeItems: "center", fontSize: 12, letterSpacing: "0.1em" }}>
        SYSTEM / VERIFYING SESSION…
      </div>
    );
  }

  return (
    <div className="nx-shell">
      <aside className="nx-sidebar" aria-label="NOXIS Workspace">
        <Link
          href="/"
          style={{ display: "flex", alignItems: "center", gap: 10, padding: "4px 8px" }}
        >
          <Logo style={{ width: 24, height: 24, color: "#fff" }} />
          <div>
            <div style={{ fontSize: 13, fontWeight: 700, letterSpacing: "0.14em" }}>NOXIS</div>
            <div style={{ fontSize: 9.5, color: "#888", letterSpacing: "0.12em" }}>WORKSPACE</div>
          </div>
        </Link>

        {NAV_GROUPS.map((group) => (
          <div key={group.label} className="nx-sidebar__group">
            <span className="nx-sidebar__label">{group.label}</span>
            {group.items.map((item) => {
              const active =
                pathname === item.href ||
                (item.href !== "/dashboard" && pathname?.startsWith(item.href));
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`nx-sidebar__link ${active ? "is-active" : ""}`}
                >
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>
        ))}
      </aside>

      <div className="nx-main">
        <header className="nx-topbar">
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              style={{
                border: "1px solid #303030",
                background: "#111",
                color: "#fff",
                borderRadius: 6,
                padding: "4px 8px",
                fontSize: 11,
                cursor: "pointer",
              }}
            >
              MENU
            </button>
            <span style={{ fontSize: 12, fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase" }}>
              {title}
            </span>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span
              style={{
                fontSize: 10,
                letterSpacing: "0.1em",
                textTransform: "uppercase",
                padding: "4px 8px",
                borderRadius: 4,
                background:
                  backendStatus === "online"
                    ? "#ffffff"
                    : backendStatus === "offline"
                      ? "#1c1c1c"
                      : "#111111",
                color: backendStatus === "online" ? "#000000" : "#a09fa3",
              }}
            >
              API: {backendStatus}
            </span>
            {user && (
              <span style={{ fontSize: 11, color: "#a09fa3" }} title={`@${user.username}${user.email ? ` · ${user.email}` : ""}`}>
                {user.name || user.username}
              </span>
            )}
            <button
              type="button"
              onClick={() => void handleSignOut()}
              style={{ border: "1px solid #303030", background: "#111", color: "#fff", borderRadius: 6, padding: "5px 10px", fontSize: 11, cursor: "pointer" }}
            >
              Sign out
            </button>
            <Link
              href="/scanner"
              style={{
                background: "var(--orange)",
                color: "#fff",
                padding: "6px 12px",
                borderRadius: 6,
                fontSize: 11,
                fontWeight: 600,
              }}
            >
              + New Scan
            </Link>
          </div>
        </header>

        {mobileOpen && (
          <nav
            aria-label="Mobile Navigation"
            style={{
              background: "#060606",
              borderBottom: "1px solid #222",
              padding: 14,
              display: "flex",
              flexWrap: "wrap",
              gap: 8,
            }}
          >
            {NAV_GROUPS.flatMap((g) => g.items).map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                style={{
                  padding: "6px 10px",
                  borderRadius: 6,
                  background: "#141414",
                  color: "#fff",
                  fontSize: 11.5,
                }}
              >
                {item.label}
              </Link>
            ))}
          </nav>
        )}

        <main className="nx-workspace">{children}</main>
      </div>
    </div>
  );
}
