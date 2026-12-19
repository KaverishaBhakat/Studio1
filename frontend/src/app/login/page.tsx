"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Chevron, Logo } from "@/components/Icons";
import DotMatrix from "@/components/DotMatrix";
import { AuthError, getAccessToken, signIn, signUp } from "@/lib/auth";

function safeNext(): string {
  if (typeof window === "undefined") return "/dashboard";
  const next = new URLSearchParams(window.location.search).get("next") || "/dashboard";
  // Only same-origin relative paths (prevents open redirects).
  return next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
}

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"signIn" | "signUp">("signIn");
  const [identifier, setIdentifier] = useState(""); // sign-in: username or email
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void getAccessToken()
      .then((t) => t && router.replace(safeNext()))
      .catch(() => undefined);
  }, [router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (mode === "signIn") {
      if (!identifier.trim()) return setError("Enter your username or email.");
      if (!password) return setError("Enter your password.");
    } else {
      if (!name.trim() || name.trim().length > 80) return setError("Enter your full name (up to 80 characters).");
      if (!/^[A-Za-z0-9_.-]{3,32}$/.test(username.trim())) return setError("Username: 3–32 letters, digits, dot, dash or underscore.");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) return setError("Enter a valid email address.");
      if (password.length < 8) return setError("Password must be at least 8 characters.");
      if (password !== confirm) return setError("Passwords do not match.");
    }
    setBusy(true);
    try {
      if (mode === "signIn") await signIn(identifier, password);
      else await signUp({ name, username, email, password });
      router.replace(mode === "signUp" ? "/onboarding" : safeNext());
    } catch (err) {
      setError(err instanceof AuthError ? err.message : "Authentication failed.");
    } finally {
      setBusy(false);
    }
  };

  const inputStyle: React.CSSProperties = {
    width: "100%",
    marginTop: 6,
    height: 40,
    padding: "0 12px",
    borderRadius: 7,
    border: "1px solid #303030",
    background: "#000",
    color: "#fff",
    fontFamily: "var(--mono)",
  };
  const labelStyle: React.CSSProperties = { fontSize: 11, color: "#a09fa3" };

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
            {mode === "signIn" ? "Sign in with your username or email and password." : "Create your account with your name, a username, your email and a password."}
          </p>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {mode === "signIn" ? (
            <label style={labelStyle}>
              Username or email
              <input type="text" required autoComplete="username" name="identifier" value={identifier}
                onChange={(e) => setIdentifier(e.target.value)} placeholder="analyst or you@example.com" style={inputStyle} />
            </label>
          ) : (
            <>
              <label style={labelStyle}>
                Full name
                <input type="text" required autoComplete="name" name="name" maxLength={80} value={name}
                  onChange={(e) => setName(e.target.value)} placeholder="Asha Verma" style={inputStyle} />
              </label>
              <label style={labelStyle}>
                Username
                <input type="text" required autoComplete="username" name="username" maxLength={32} value={username}
                  onChange={(e) => setUsername(e.target.value)} placeholder="analyst" style={inputStyle} />
              </label>
              <label style={labelStyle}>
                Email
                <input type="email" required autoComplete="email" name="email" maxLength={254} value={email}
                  onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" style={inputStyle} />
              </label>
            </>
          )}
          <label style={labelStyle}>
            Password
            <input type="password" required autoComplete={mode === "signIn" ? "current-password" : "new-password"} name="password"
              value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" style={inputStyle} />
          </label>
          {mode === "signUp" && (
            <label style={labelStyle}>
              Confirm password
              <input type="password" required autoComplete="new-password" name="confirm" value={confirm}
                onChange={(e) => setConfirm(e.target.value)} placeholder="••••••••" style={inputStyle} />
            </label>
          )}
          {error && <p style={{ fontSize: 11.5, color: "var(--orange)" }}>{error}</p>}
          <button type="submit" disabled={busy} className="nx-btn-dark" style={{ width: "100%", justifyContent: "flex-start" }}>
            <span className="nx-btn-dark__sq"><Chevron /></span>
            <span>{busy ? "Verifying…" : mode === "signIn" ? "Enter Command Center" : "Create Account"}</span>
          </button>
          <button
            type="button"
            onClick={() => { setMode(mode === "signIn" ? "signUp" : "signIn"); setError(""); }}
            style={{ background: "none", border: "none", color: "#a09fa3", fontSize: 11.5, cursor: "pointer", textAlign: "left", fontFamily: "var(--mono)" }}
          >
            {mode === "signIn" ? "No account? Create one →" : "Have an account? Sign in →"}
          </button>
        </form>
      </div>
    </div>
  );
}
