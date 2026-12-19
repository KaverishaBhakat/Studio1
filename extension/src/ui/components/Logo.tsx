import React from "react";

type IconProps = { className?: string };

export function Chevron({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M6 3.5 10.5 8 6 12.5"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function NoxisLogo({ className }: IconProps) {
  // Exact NOXIS rounded chamfered block with four-point star cutout
  return (
    <svg className={className} viewBox="0 0 32 32" aria-hidden="true">
      <path
        fillRule="evenodd"
        fill="currentColor"
        d="M9.2 1.5h13.6c1 0 1.9.4 2.6 1.1l3.9 3.9c.7.7 1.1 1.6 1.1 2.6v13.8c0 1-.4 1.9-1.1 2.6l-3.9 3.9c-.7.7-1.6 1.1-2.6 1.1H9.2c-1 0-1.9-.4-2.6-1.1l-3.9-3.9c-.7-.7-1.1-1.6-1.1-2.6V9.1c0-1 .4-1.9 1.1-2.6l3.9-3.9c.7-.7 1.6-1.1 2.6-1.1Z
           M16 1.2C16.5 11 18 15 24.5 16 18 17 16.5 21 16 30.8 15.5 21 14 17 7.5 16 14 15 15.5 11 16 1.2Z"
      />
    </svg>
  );
}

export const Logo = NoxisLogo;
