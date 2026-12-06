function score(password: string): number {
  if (!password) {
    return 0;
  }
  let points = 0;
  if (password.length >= 10) points += 1;
  if (password.length >= 14) points += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) points += 1;
  if (/\d/.test(password)) points += 1;
  if (/[^a-zA-Z0-9]/.test(password)) points += 1;
  return points;
}

const LEVELS = [
  { label: "Too short", color: "var(--err)", width: "15%" },
  { label: "Weak", color: "var(--err)", width: "30%" },
  { label: "Fair", color: "var(--warn)", width: "55%" },
  { label: "Good", color: "var(--ok)", width: "75%" },
  { label: "Strong", color: "var(--ok)", width: "100%" },
];

export function PasswordStrength({ password }: { password: string }) {
  if (!password) {
    return null;
  }
  const points = password.length < 10 ? 0 : Math.min(score(password), LEVELS.length - 1);
  const level = LEVELS[points] ?? LEVELS[0];
  return (
    <span className="flex items-center gap-1.5">
      <span className="bar flex-1" style={{ height: 4 }}>
        <i style={{ width: level?.width, background: level?.color }} />
      </span>
      <span style={{ fontSize: 11.5, color: level?.color }}>{level?.label}</span>
    </span>
  );
}
