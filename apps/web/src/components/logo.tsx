export function LogoMark({ size = 24 }: { size?: number }) {
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center bg-ac"
      style={{ width: size, height: size, borderRadius: size * 0.29 }}
    >
      <svg
        viewBox="0 0 24 24"
        width={size * 0.58}
        height={size * 0.58}
        fill="none"
        stroke="var(--onac)"
        strokeWidth={2.4}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M5 15l7-9 7 9M8.5 15h7" />
      </svg>
    </span>
  );
}
