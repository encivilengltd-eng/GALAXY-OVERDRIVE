import { ShipId } from '../game/types';

interface ShipPreviewSvgProps {
  shipId: ShipId;
  className?: string;
}

export function ShipPreviewSvg({ shipId, className = 'w-14 h-14' }: ShipPreviewSvgProps) {
  if (shipId === 'phantom') {
    return (
      <svg viewBox="-32 -34 64 68" className={className} aria-hidden="true">
        <polygon points="-5,17 0,30 5,17" fill="#38bdf8" opacity="0.85" />
        <polygon
          points="0,-27 19,17 6,11 0,18 -6,11 -19,17"
          fill="#94a3b8"
          stroke="#7dd3fc"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <polygon points="0,-22 5,8 -5,8" fill="#1e293b" />
        <ellipse cx="0" cy="-5" rx="3.6" ry="8" fill="#0ea5e9" stroke="#e0f2fe" strokeWidth="1" />
      </svg>
    );
  }

  if (shipId === 'aegis') {
    return (
      <svg viewBox="-34 -32 68 68" className={className} aria-hidden="true">
        <polygon points="-14,17 -10,29 -6,17" fill="#f59e0b" opacity="0.85" />
        <polygon points="6,17 10,29 14,17" fill="#f59e0b" opacity="0.85" />
        <polygon
          points="0,-22 12,-10 25,8 22,18 10,14 0,18 -10,14 -22,18 -25,8 -12,-10"
          fill="#e2e8f0"
          stroke="#10b981"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <rect x="-19" y="-2" width="4" height="14" fill="#f59e0b" />
        <rect x="15" y="-2" width="4" height="14" fill="#f59e0b" />
        <ellipse cx="0" cy="-5" rx="4" ry="8.5" fill="#0ea5e9" stroke="#e0f2fe" strokeWidth="1" />
      </svg>
    );
  }

  if (shipId === 'solaris') {
    return (
      <svg viewBox="-34 -34 68 68" className={className} aria-hidden="true">
        <polygon points="-6,17 0,30 6,17" fill="#fbbf24" opacity="0.9" />
        <polygon
          points="0,-26 8,-8 26,4 16,17 6,12 0,18 -6,12 -16,17 -26,4 -8,-8"
          fill="#fef3c7"
          stroke="#f59e0b"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <rect x="-20" y="2" width="7" height="3" fill="#f59e0b" />
        <rect x="13" y="2" width="7" height="3" fill="#f59e0b" />
        <ellipse cx="0" cy="-5" rx="3.8" ry="8.2" fill="#0ea5e9" stroke="#e0f2fe" strokeWidth="1" />
      </svg>
    );
  }

  if (shipId === 'tempest') {
    return (
      <svg viewBox="-34 -32 68 68" className={className} aria-hidden="true">
        <polygon points="-6,16 0,29 6,16" fill="#fb7185" opacity="0.9" />
        <polygon
          points="0,-23 10,-12 20,-4 23,15 12,16 7,10 0,17 -7,10 -12,16 -23,15 -20,-4 -10,-12"
          fill="#cbd5e1"
          stroke="#f43f5e"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <rect x="-19" y="-4" width="4" height="11" fill="#fb7185" />
        <rect x="15" y="-4" width="4" height="11" fill="#fb7185" />
        <ellipse cx="0" cy="-5" rx="3.8" ry="8" fill="#0ea5e9" stroke="#e0f2fe" strokeWidth="1" />
      </svg>
    );
  }

  if (shipId === 'valkyrie') {
    return (
      <svg viewBox="-34 -32 68 68" className={className} aria-hidden="true">
        <polygon points="-6,16 0,30 6,16" fill="#22d3ee" opacity="0.9" />
        <polygon
          points="0,-24 8,-4 24,-14 20,14 8,12 0,18 -8,12 -20,14 -24,-14 -8,-4"
          fill="#e0f2fe"
          stroke="#22d3ee"
          strokeWidth="1.9"
          strokeLinejoin="round"
        />
        <rect x="-17" y="-6" width="3" height="12" fill="#10b981" />
        <rect x="14" y="-6" width="3" height="12" fill="#10b981" />
        <ellipse cx="0" cy="-5" rx="3.8" ry="8.2" fill="#0ea5e9" stroke="#e0f2fe" strokeWidth="1" />
      </svg>
    );
  }

  return (
    <svg viewBox="-32 -32 64 68" className={className} aria-hidden="true">
      <polygon points="-6,16 0,29 6,16" fill="#f59e0b" opacity="0.85" />
      <polygon
        points="0,-24 9,-6 22,15 10,12 6,18 0,14 -6,18 -10,12 -22,15 -9,-6"
        fill="#cbd5e1"
        stroke="#f59e0b"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <rect x="-15" y="6" width="5" height="3" fill="#f59e0b" />
      <rect x="10" y="6" width="5" height="3" fill="#f59e0b" />
      <ellipse cx="0" cy="-5" rx="3.8" ry="8.2" fill="#0ea5e9" stroke="#e0f2fe" strokeWidth="1" />
    </svg>
  );
}
