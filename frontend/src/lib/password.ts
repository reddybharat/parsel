/** Shared password rules for register and settings change-password. Mirrors backend/auth/schemas.py; the server stays authoritative. */

export const PASSWORD_HINT =
  "At least 8 characters, with uppercase, lowercase, a number, and a symbol.";

export const PASSWORD_RULES: { label: string; error: string; test: (password: string) => boolean }[] = [
  { label: "At least 8 characters", error: "Password must be at least 8 characters.", test: (p) => p.length >= 8 },
  { label: "An uppercase letter", error: "Password must include an uppercase letter.", test: (p) => /[A-Z]/.test(p) },
  { label: "A lowercase letter", error: "Password must include a lowercase letter.", test: (p) => /[a-z]/.test(p) },
  { label: "A number", error: "Password must include a number.", test: (p) => /[0-9]/.test(p) },
  { label: "A symbol, like ! or #", error: "Password must include a symbol.", test: (p) => /[^A-Za-z0-9]/.test(p) },
];

export function passwordStrengthError(password: string): string | null {
  return PASSWORD_RULES.find((rule) => !rule.test(password))?.error ?? null;
}
