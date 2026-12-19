import React from "react";

type SectionLabelProps = {
  index: string;
  title: string;
  tone?: "light" | "dark";
  className?: string;
};

export function SectionLabel({
  index,
  title,
  tone = "dark",
  className = "",
}: SectionLabelProps) {
  return (
    <span
      className={className}
      style={{
        fontSize: "10px",
        fontWeight: 600,
        letterSpacing: "0.14em",
        textTransform: "uppercase",
        color: tone === "dark" ? "#8f8f8f" : "#666666",
      }}
    >
      {index} / {title}
    </span>
  );
}
