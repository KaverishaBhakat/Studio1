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
  // NOXIS geometric chamfered frame + precision N signal mark
  return (
    <svg className={className} viewBox="0 0 32 32" aria-hidden="true">
      <path
        fillRule="evenodd"
        fill="currentColor"
        d="M7 2h18l5 5v18l-5 5H7l-5-5V7l5-5Zm2.5 6.5v15h3.4V14.2l6.2 9.3h3.4v-15h-3.4v9.3l-6.2-9.3H9.5Z"
      />
    </svg>
  );
}

export const Logo = NoxisLogo;
