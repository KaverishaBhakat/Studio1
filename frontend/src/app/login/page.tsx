"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Chevron, Logo } from "@/components/Icons";
import DotMatrix from "@/components/DotMatrix";
import { setSession } from "@/lib/session";

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (username.trim().length < 2 || password.length < 4) {
      setError("Enter a valid username and password (min 4 characters).");
      return;
    }
    setSession({
      username: username.trim(),
      language: "en",
      privacyRedaction: true,
    });
    router.push("/dashboard");
  };

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "#000000",
        color: "#ffffff",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        alignItems: "center",
        padding: 24,
      }}
    >
      <div
        className="nx-bento nx-bento--dark"
        style={{ width: "min(100%, 420px)", gap: 20 }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <Link href="/" style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Logo style={{ width: 24, height: 24 }} />
            <span style={{ fontWeight: 700, letterSpacing: "0.14em", fontSize: 13 }}>NOXIS</span>
          </Link>
          <span className="nx-tag">CONVEX AUTH</span>
        </div>

        <div>
          <p className="nx-eyebrow">00 / AUTHENTICATION</p>
          <DotMatrix text="Trace" className="pixel pixel--white" />
          <h1 style={{ fontSize: 22, fontWeight: 600, marginTop: 8 }}>Enter the system.</h1>
          <p className="nx-card-p" style={{ marginTop: 6 }}>
            Sign in with your username and password (no Clerk, no external tracking).
          </p>
        </div>

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <label style={{ fontSize: 11, color: "#a09fa3" }}>
            Username
            <input
              type="text"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="analyst"
              style={{
                width: "100%",
                marginTop: 6,
                height: 40,
                padding: "0 12px",
                borderRadius: 7,
                border: "1px solid #303030",
                background: "#000",
                color: "#fff",
                fontFamily: "var(--mono)",
              }}
            />
          </label>
          <label style={{ fontSize: 11, color: "#a09fa3" }}>
            Password
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              style={{
                width: "100%",
                marginTop: 6,
                height: 40,
                padding: "0 12px",
                borderRadius: 7,
                border: "1px solid #303030",
                background: "#000",
                color: "#fff",
                fontFamily: "var(--mono)",
              }}
            />
          </label>
          {error && <p style={{ fontSize: 11.5, color: "var(--orange)" }}>{error}</p>}
          <button type="submit" className="nx-btn-dark" style={{ width: "100%", justifyContent: "flex-start" }}>
            <span className="nx-btn-dark__sq"><Chevron /></span>
            <span>Enter Command Center</span>
          </button>
        </form>
      </div>
    </div>
  );
}
