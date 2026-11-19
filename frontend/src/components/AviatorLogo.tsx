import React from 'react';

interface AviatorLogoProps {
  className?: string;
  size?: number;
}

export const AviatorLogo: React.FC<AviatorLogoProps> = ({ className = '', size = 28 }) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="AVIATOR 4D GIS Logo"
    >
      <defs>
        <linearGradient id="aviatorRingGrad" x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#64D2FF" />
          <stop offset="50%" stopColor="#0A84FF" />
          <stop offset="100%" stopColor="#30D158" />
        </linearGradient>
        <linearGradient id="aviatorWingGrad" x1="10" y1="8" x2="30" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#A1A1AA" />
        </linearGradient>
      </defs>

      {/* Rounded Apple-style Squircle App Icon Base */}
      <rect
        x="2"
        y="2"
        width="36"
        height="36"
        rx="10"
        fill="#121215"
        stroke="rgba(255,255,255,0.14)"
        strokeWidth="1.2"
      />

      {/* 3D GIS Safety Corridor Isometric Rings */}
      <path
        d="M8 26C13 18 27 18 32 26"
        stroke="url(#aviatorRingGrad)"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeDasharray="2.5 2.5"
        opacity="0.75"
      />
      <path
        d="M7 22C14 11 26 11 33 22"
        stroke="url(#aviatorRingGrad)"
        strokeWidth="2"
        strokeLinecap="round"
      />

      {/* Precision Swept Delta Flight Vector */}
      <path
        d="M20 7L30 29L20 24.2L10 29L20 7Z"
        fill="url(#aviatorWingGrad)"
      />
      <path
        d="M20 7L20 24.2L30 29L20 7Z"
        fill="#64D2FF"
        fillOpacity="0.35"
      />

      {/* Active Waypoint Beacon Dot */}
      <circle cx="20" cy="7" r="2" fill="#30D158" />
    </svg>
  );
};
