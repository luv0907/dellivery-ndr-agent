import type { BrandConfig } from "./types";

/**
 * G2: per-brand configuration. Unknown brands get DEFAULT.
 * allowedActions limits what the bot may offer and write; languages limits reply languages
 * (falls back to English); tone picks the greeting style.
 */
export const DEFAULT_BRAND: BrandConfig = {
  tone: "friendly",
  allowedActions: ["reattempt", "address", "prepaid", "rto", "opt_out"],
  languages: ["en", "hi", "hinglish", "ta"],
  opsContact: "1800-123-4567",
};

export const BRANDS: Record<string, Partial<BrandConfig>> = {
  Wakefit: { tone: "formal" },
  boAt: { tone: "friendly" },
  // Example of a restricted brand: no prepaid switch, English and Hindi only.
  DemoRestrictedBrand: { allowedActions: ["reattempt", "address", "rto", "opt_out"], languages: ["en", "hi"] },
};

export function brandConfig(brand: string | undefined): BrandConfig {
  const override = (brand && BRANDS[brand]) || {};
  return { ...DEFAULT_BRAND, ...override };
}
