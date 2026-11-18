/**
 * The "chakra" wheel on an indigo tile — the brand mark. Decorative: the name is
 * always written next to it. `variant="wheel"` draws the bare wheel (large
 * background art on the sign-in page).
 */
export function BrandMark({ size = 32, variant = 'tile' }: { size?: number; variant?: 'tile' | 'wheel' }) {
  const spokes = Array.from({ length: 12 }, (_, i) => (i * 360) / 12);
  const wheel = (
    <g>
      <circle cx="32" cy="32" r="19" fill="none" stroke="currentColor" strokeWidth="3.2" />
      {spokes.map((angle) => (
        <line
          key={angle}
          x1="32"
          y1="32"
          x2="32"
          y2="15"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          transform={`rotate(${angle} 32 32)`}
        />
      ))}
      <circle cx="32" cy="32" r="5.5" fill="currentColor" />
    </g>
  );
  if (variant === 'wheel') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        aria-hidden="true"
        focusable="false"
        style={{ color: '#fff' }}
      >
        {wheel}
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false" style={{ color: '#fff' }}>
      <defs>
        <linearGradient id="chakra-tile" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#6366f1" />
          <stop offset="1" stopColor="#4338ca" />
        </linearGradient>
        <linearGradient id="chakra-shine" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.22" />
          <stop offset="0.5" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="64" height="64" rx="16" fill="url(#chakra-tile)" />
      <rect x="0" y="0" width="64" height="64" rx="16" fill="url(#chakra-shine)" />
      {wheel}
      <circle cx="32" cy="32" r="2.2" fill="#f59e0b" />
    </svg>
  );
}
