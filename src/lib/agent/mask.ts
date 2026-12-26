/**
 * PII masking. Anything that leaves our server for an LLM, and anything we write to logs,
 * goes through mask() first: phone numbers, emails, pincodes/house numbers, the customer's
 * name and their address on file are replaced with placeholders.
 */
export interface MaskContext {
  name?: string;
  phone?: string;
  addressLine?: string;
}

export function mask(text: string, ctx: MaskContext = {}): string {
  let out = text;
  if (ctx.addressLine) out = replaceAllCI(out, ctx.addressLine, "[ADDRESS]");
  if (ctx.name) {
    for (const part of ctx.name.split(/\s+/).filter((p) => p.length >= 3)) out = replaceAllCI(out, part, "[NAME]");
  }
  if (ctx.phone) out = out.split(ctx.phone).join("[PHONE]");
  out = out
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[EMAIL]")
    .replace(/(\+?91[\s-]?)?[6-9]\d{9}\b/g, "[PHONE]")
    .replace(/\b\d{3,}\b/g, "[NUM]")
    .replace(/\d+/g, "[N]");
  return out;
}

/** Strip address-like segments entirely (used before LLM calls on address messages). */
export function maskAddressText(text: string): string {
  return text
    .split(/[,\n]/)
    .map((seg) => (/\d|flat|house|plot|sector|lane|street|road|nagar|colony|apartment|near|landmark|पास|அருகில்/i.test(seg) ? " [ADDRESS_PART]" : seg))
    .join(",");
}

function replaceAllCI(haystack: string, needle: string, repl: string): string {
  if (!needle) return haystack;
  const esc = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return haystack.replace(new RegExp(esc, "gi"), repl);
}

/** Mask a free-form object for logging. */
export function maskForLog(value: unknown, ctx: MaskContext = {}): unknown {
  if (typeof value === "string") return mask(value, ctx);
  if (Array.isArray(value)) return value.map((v) => maskForLog(v, ctx));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (["phone", "line1", "address", "landmark", "name", "tms_api_key", "apiKey", "api_key"].includes(k)) out[k] = "[REDACTED]";
      else out[k] = maskForLog(v, ctx);
    }
    return out;
  }
  return value;
}
