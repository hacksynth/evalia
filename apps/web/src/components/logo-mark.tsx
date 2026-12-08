type LogoMarkProps = {
  size?: number;
  className?: string;
};

/**
 * Evalia brand mark: an "E" whose spine is the Knowledge Concept Tree and whose
 * three arms are Learn / Practice / Exam, ending in the learning → practicing →
 * mastered status colors. Theme-aware via Geist tokens (inverts in dark mode).
 */
export function LogoMark({ size = 24, className }: LogoMarkProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      className={className}
      role="img"
      aria-label="Evalia"
      style={{ flexShrink: 0 }}
    >
      <rect width="64" height="64" rx="15" fill="var(--color-primary)" />
      <path
        d="M19 17 V47 M19 17 H35 M19 32 H30 M19 47 H35"
        stroke="var(--color-on-primary)"
        strokeWidth={6}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <circle cx="45" cy="17" r="4.5" fill="var(--color-warning)" />
      <circle cx="40" cy="32" r="4.5" fill="var(--color-violet)" />
      <circle cx="45" cy="47" r="4.5" fill="var(--color-link)" />
    </svg>
  );
}
