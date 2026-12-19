import React from "react";

type Surface = "soft" | "black" | "white" | "charcoal" | "tile";

type BentoCardProps = {
  surface?: Surface;
  className?: string;
  children: React.ReactNode;
  onClick?: () => void;
};

const SURFACE_STYLE: Record<Surface, React.CSSProperties> = {
  soft: { background: "var(--card-soft)", color: "var(--ink)" },
  black: { background: "var(--black)", color: "var(--foreground)" },
  white: { background: "var(--card-white)", color: "var(--ink)" },
  charcoal: { background: "var(--surface-charcoal)", color: "var(--foreground)" },
  tile: { background: "var(--tile)", color: "var(--ink)" },
};

export function BentoCard({
  surface = "soft",
  className = "",
  children,
  onClick,
}: BentoCardProps) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      style={SURFACE_STYLE[surface]}
      className={`fx-bento-card ${onClick ? "is-interactive" : ""} ${className}`}
    >
      {children}
    </Tag>
  );
}
