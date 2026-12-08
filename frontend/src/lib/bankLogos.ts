/** Keyed by lowercase name without a trailing "bank", so custom spellings like "ICICI Bank" get the logo too. */
const BANK_LOGOS: Record<string, string> = {
  sbi: "/banks/sbi.svg",
  "state bank of india": "/banks/sbi.svg",
  kotak: "/banks/kotak.svg",
  "kotak mahindra": "/banks/kotak.svg",
  slice: "/banks/slice.svg",
  hdfc: "/banks/hdfc.svg",
  icici: "/banks/icici.svg",
  axis: "/banks/axis.svg",
  "idfc first": "/banks/idfc.svg",
  idfc: "/banks/idfc.svg",
};

export function bankLogoSrc(bank: string): string | undefined {
  return BANK_LOGOS[bank.trim().toLowerCase().replace(/\s+/g, " ").replace(/ bank$/, "")];
}

export function bankInitials(bank: string): string {
  const cleaned = bank.trim();
  if (cleaned.length <= 3) return cleaned.toUpperCase();
  return cleaned
    .split(/\s+/)
    .map((part) => part[0] ?? "")
    .join("")
    .slice(0, 3)
    .toUpperCase();
}
