export function OracleMark({ size = 18 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <circle cx="16" cy="16" r="11" stroke="var(--accent)" strokeWidth="1.9" />
      <circle cx="16" cy="16" r="4.5" stroke="var(--text-primary)" strokeWidth="1.4" strokeOpacity="0.88" />
      <line x1="16" y1="2.5" x2="16" y2="6.5" stroke="var(--accent)" strokeWidth="1.8" strokeLinecap="round" />
      <line x1="16" y1="25.5" x2="16" y2="29.5" stroke="var(--accent)" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
