export const APP_NAME = "EuAmoPDF";

/** Marca: coração branco sobre quadrado na cor primária. */
export function LogoMark({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect width="32" height="32" rx="8" className="fill-primary" />
      <path
        d="M16 24.5s-7.5-4.6-7.5-10A4.25 4.25 0 0 1 16 11.7a4.25 4.25 0 0 1 7.5 2.8c0 5.4-7.5 10-7.5 10z"
        fill="#fff"
      />
    </svg>
  );
}

export function BrandName({ className = "" }: { className?: string }) {
  return (
    <span className={`font-extrabold tracking-tight ${className}`}>
      EuAmo<span className="text-primary">PDF</span>
    </span>
  );
}
