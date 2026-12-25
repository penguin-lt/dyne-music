interface DyneLogoProps {
  className?: string;
}

/** Crisp geometric Dyne Music emblem — inherits theme accent & ink automatically */
export function DyneLogo({className = 'h-7 w-7'}: DyneLogoProps) {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center rounded-[28%] bg-[var(--qt-accent)] text-[var(--qt-accent-ink)] shadow-[0_6px_18px_-6px_rgba(var(--qt-accent-rgb),0.8)] ${className}`}
    >
      <svg viewBox="0 0 32 32" fill="none" className="h-[68%] w-[68%]">
        <rect x="5" y="5" width="4.8" height="22" rx="2.4" fill="currentColor" />
        <path
          d="M14.2 7.4H15.6C20.9 7.4 25 11.2 25 16C25 20.8 20.9 24.6 15.6 24.6H14.2"
          stroke="currentColor"
          strokeWidth="4.8"
          strokeLinecap="round"
        />
        <circle cx="15.8" cy="16" r="2.8" fill="currentColor" />
      </svg>
    </span>
  );
}
