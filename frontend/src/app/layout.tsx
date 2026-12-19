import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

const jetbrainsMono = localFont({
  src: [
    { path: "./fonts/JetBrainsMono-400.woff2", weight: "400", style: "normal" },
    { path: "./fonts/JetBrainsMono-500.woff2", weight: "500", style: "normal" },
    { path: "./fonts/JetBrainsMono-600.woff2", weight: "600", style: "normal" },
    { path: "./fonts/JetBrainsMono-700.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "NOXIS — See beyond deception.",
    template: "%s | NOXIS",
  },
  description:
    "Agentic AI Digital Trust & Safety Platform. Detect. Investigate. Protect. Investigate suspicious messages, uncover malicious links, connect fraud patterns and protect your digital identity.",
  openGraph: {
    title: "NOXIS — See beyond deception.",
    description:
      "Agentic AI Digital Trust & Safety Platform. Multimodal fraud detection, specialized AI agents, explainable risk assessment, and proactive browser protection.",
    type: "website",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={jetbrainsMono.variable}>
      <body>{children}</body>
    </html>
  );
}
