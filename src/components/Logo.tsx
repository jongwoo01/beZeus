import React from 'react';

export const Logo: React.FC<{ className?: string }> = ({ className = "" }) => (
  <svg 
    xmlns="http://www.w3.org/2000/svg" 
    viewBox="0 0 100 100" 
    className={className}
    fill="none"
  >
    <defs>
      <linearGradient id="logo-glow" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#ffffff"/>
        <stop offset="100%" stopColor="#73a8ff"/>
      </linearGradient>
      <filter id="logo-blur" x="-20%" y="-20%" width="140%" height="140%">
        <feGaussianBlur stdDeviation="6" result="blur" />
        <feComposite in="SourceGraphic" in2="blur" operator="over" />
      </filter>
    </defs>
    {/* Dark rounded background, similar to favicon but optional for inline UI. 
        We'll leave it transparent here so it perfectly blends into the nav bar. */}
    <path 
      d="M52.5 15 L20 60 h30 l-10 30 40-45 h-30 z" 
      fill="url(#logo-glow)" 
      filter="url(#logo-blur)"
    />
  </svg>
);
