import React from "react";

export type SegmentOption<T extends string> = {
  value: T;
  label: string;
};

type SegmentedNavigationProps<T extends string> = {
  options: SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
  className?: string;
};

export function SegmentedNavigation<T extends string>({
  options,
  value,
  onChange,
  ariaLabel = "Navigation",
  className = "",
}: SegmentedNavigationProps<T>) {
  return (
    <div className={`fx-seg ${className}`} role="tablist" aria-label={ariaLabel}>
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            className={`fx-seg__btn ${active ? "is-active" : ""}`}
            onClick={() => onChange(opt.value)}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
