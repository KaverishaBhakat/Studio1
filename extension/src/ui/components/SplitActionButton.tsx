import React from "react";
import { Chevron } from "./Logo";

type SplitActionButtonProps = {
  label: string;
  onClick?: () => void;
  variant?: "dark" | "light";
  iconTone?: "orange" | "black";
  disabled?: boolean;
  type?: "button" | "submit";
  className?: string;
};

export function SplitActionButton({
  label,
  onClick,
  variant = "dark",
  iconTone = "orange",
  disabled = false,
  type = "button",
  className = "",
}: SplitActionButtonProps) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`fx-cta ${variant === "dark" ? "fx-cta--dark" : "fx-cta--light"} ${className}`}
    >
      <span
        className={`fx-cta__icon ${
          iconTone === "orange" ? "fx-cta__icon--orange" : "fx-cta__icon--black"
        }`}
      >
        <Chevron />
      </span>
      <span className="fx-cta__label">{label}</span>
    </button>
  );
}
