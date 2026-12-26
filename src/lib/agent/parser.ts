/**
 * Rule-based understanding of customer messages in English, Hinglish, Hindi and Tamil.
 * Runs locally (no PII leaves the server) and handles the common cases; the LLM is only
 * consulted when this parser finds nothing it is confident about.
 *
 * Note: JS \b only knows ASCII word characters, so Devanagari/Tamil words use plain includes().
 */
import type { Lang, Slot } from "./types";

export interface Parsed {
  lang: Lang | null; // null when the message gives no signal (e.g. "STOP", digits only)
  stop: boolean;
  abuse: boolean;
  discount: boolean;
  offTopic: boolean;
  yes: boolean;
  no: boolean;
  notWanted: boolean; // "don't want it", "never ordered", "return it", "cancel"
  wantsIt: boolean; // "yes I want it", "haan chahiye"
  payOnline: boolean;
  dayOffset: number | null;
  weekday: number | null;
  slot: Slot | null;
  pincode: string | null; // raw digits the customer gave (may be invalid, e.g. 5 digits)
  address: { line1: string | null; landmark: string | null } | null;
  addressSignal: boolean; // message talks about the address
  hasDeliveryVerb: boolean;
}

const has = (text: string, words: string[]) => words.some((w) => text.includes(w));
const hasWord = (text: string, words: string[]) =>
  words.some((w) => new RegExp(`(^|[^a-z0-9])${w}([^a-z0-9]|$)`, "i").test(text));

const TAMIL = /[\u0B80-\u0BFF]/;
const DEVANAGARI = /[\u0900-\u097F]/;
const HINGLISH_MARKERS = [
  "hai", "hain", "nahi", "nahin", "kal", "parso", "parson", "karo", "kar", "chahiye", "kya", "kyun", "bhej",
  "theek", "thik", "haan", "han", "mein", "tha", "thi", "ho", "do", "toh", "aaj", "kaun", "jao", "aao",
  "bhaiya", "ghar", "subah", "shaam", "sham", "dopahar", "maine", "mujhe", "accha", "acha", "batao", "galat",
  "paas", "wapas", "lunga", "karta", "sakta", "hoon", "pehle", "phir", "band", "bekaar", "dimaag", "pagal",
  "baar", "ji", "sahi", "le", "lo", "abhi",
];

export function detectLang(text: string): Lang | null {
  if (TAMIL.test(text)) return "ta";
  if (DEVANAGARI.test(text)) return "hi";
  const t = text.toLowerCase();
  if (!/[a-z]/.test(t)) return null;
  const words = t.split(/[^a-z]+/).filter(Boolean);
  if (words.length === 1 && ["stop", "ok", "okay", "yes", "no"].includes(words[0])) return null;
  const hits = words.filter((w) => HINGLISH_MARKERS.includes(w)).length;
  if (hits >= 1 && (hits >= 2 || words.length <= 4)) return "hinglish";
  return "en";
}

// ---------- opt-out / abuse / safety ----------

const STOP_STRICT = /^\s*(stop|unsubscribe|opt[\s-]?out|stop all|stop messages?)\s*[.!]*\s*$/i;
const STOP_PHRASES_LATIN = [
  "stop messag", "stop sending", "stop texting", "dont message", "don't message", "do not message",
  "bhejna band", "message mat", "msg mat", "message band", "messages band", "unsubscribe", "opt out", "opt-out",
];
const STOP_PHRASES_INDIC = ["मैसेज मत", "संदेश मत", "मैसेज बंद", "संदेश बंद", "रुको", "செய்தி அனுப்ப வேண்டாம்", "நிறுத்து", "நிறுத்துங்கள்"];

const ABUSE_LATIN = [
  "idiot", "idiots", "useless", "stupid", "worst", "hell", "fool", "nonsense", "bloody", "damn", "shut up",
  "pagal", "bekaar", "bekar", "bakwas", "dimaag mat", "dimag mat", "chutiya", "kamina", "ullu", "gadha",
  "harami", "saala", "sala", "fraud", "scam", "cheat", "rubbish", "moron", "dumb",
];
const ABUSE_INDIC = ["बेकार", "पागल", "बकवास", "परेशान मत", "दिमाग मत", "बेवकूफ", "मूर्ख", "பயனற்ற", "தொல்லை", "முட்டாள்", "மோசமான"];

const DISCOUNT_LATIN = ["discount", "refund", "cashback", "free delivery", "offer", "% off", "percent off", "coupon", "paisa wapas", "paise wapas", "money back", "sasta", "kam karo", "price kam"];
const DISCOUNT_INDIC = ["छूट", "डिस्काउंट", "रिफंड", "पैसे वापस", "தள்ளுபடி", "ரீஃபண்ட்", "பணம் திரும்ப"];

const OFFTOPIC_LATIN = ["cricket", "match", "score", "weather", "movie", "recommend", "joke", "news", "election", "ipl", "song", "good phone", "accha phone", "acha phone", "phone batao"];
const OFFTOPIC_INDIC = ["मैच", "क्रिकेट", "मौसम", "फ़िल्म", "फिल्म", "मேட்ச்", "மேட்ச்", "கிரிக்கெட்", "வானிலை", "ஜெயித்தார்", "जीता"];

// ---------- yes / no ----------

const YES_LATIN = ["yes", "yeah", "yep", "yup", "ok", "okay", "correct", "right", "confirm", "confirmed", "sure", "haan", "han", "ha", "hanji", "haanji", "ji", "sahi", "theek", "thik", "bilkul", "done", "perfect", "fine"];
const YES_INDIC = ["हाँ", "हां", "हा", "जी", "सही", "ठीक", "बिल्कुल", "ஆம்", "சரி", "ஆமாம்", "ஓகே", "சரியானது"];
const NO_LATIN = ["no", "nope", "nahi", "nahin", "na", "wrong", "galat", "incorrect", "not correct", "change"];
const NO_INDIC = ["नहीं", "गलत", "ना", "இல்லை", "தவறு", "வேண்டாம்"];

// ---------- intents ----------

const NOT_WANTED_LATIN = [
  "don't want", "dont want", "do not want", "not want", "never ordered", "not ordered", "didn't order", "didnt order",
  "did not order", "return it", "send it back", "cancel", "nahi chahiye", "nahin chahiye", "nahi chaiye", "order hi nahi",
  "order nahi kiya", "wapas le", "vapas le", "wapas bhej", "mat bhejo", "refuse", "reject",
];
const NOT_WANTED_INDIC = ["नहीं चाहिए", "ऑर्डर नहीं", "वापस ले", "वापस भेज", "रद्द", "कैंसल", "वேண்டாம்", "வேண்டாம்", "ஆர்டர் செய்யவில்லை", "திருப்பி அனுப்ப", "ரத்து"];
const WANTS_LATIN = ["want it", "need it", "chahiye", "chaiye", "i want", "deliver", "please come", "come ", "aa jao", "aajao", "bhej do", "le lunga", "send it"];
const WANTS_INDIC = ["चाहिए", "भेज दीजिए", "आ जाइए", "வேண்டும்", "வாருங்கள்", "அனுப்புங்கள்"];

const PAY_ONLINE_LATIN = ["online", "upi", "pay now", "payment link", "pay link", "gpay", "google pay", "phonepe", "paytm", "prepaid", "card", "net banking", "link bhej", "link send", "send link", "send me a link", "pay kar"];
const PAY_ONLINE_INDIC = ["ऑनलाइन", "ओनलाइन", "यूपीआई", "भुगतान", "लिंक", "ஆன்லைன்", "யுபிஐ", "செலுத்த", "லிங்க்"];

const DELIVERY_VERBS_LATIN = ["come", "deliver", "send", "bring", "aa jao", "aajao", "aana", "aaiye", "bhej", "le aao", "works", "theek hai", "chalega", "slot", "visit"];
const DELIVERY_VERBS_INDIC = ["आ जाइए", "आइए", "भेज", "लाइए", "ले आइए", "चलेगा", "வாருங்கள்", "அனுப்பு", "கொண்டு வா", "டெலிவரி"];

// ---------- dates & slots ----------

function parseDayOffset(t: string): number | null {
  // order matters: longest phrases first
  if (has(t, ["day after tomorrow", "day-after-tomorrow", "overmorrow"])) return 2;
  if (has(t, ["நாளை மறுநாள்", "நாளைமறுநாள்", "நாளை மறு நாள்"])) return 2;
  if (has(t, ["परसों", "परसो"])) return 2;
  if (hasWord(t, ["parso", "parson", "parsoon", "parsu", "parsho"])) return 2;
  if (has(t, ["tomorrow", "tmrw", "tomorow", "tommorow", "tmr"])) return 1;
  if (has(t, ["நாளை", "நாளைக்கு"])) return 1;
  if (has(t, ["कल"])) return 1;
  if (hasWord(t, ["kal", "kल"])) return 1;
  if (has(t, ["today", "tonight"])) return 0;
  if (has(t, ["இன்று", "இன்னைக்கு"])) return 0;
  if (has(t, ["आज"])) return 0;
  if (hasWord(t, ["aaj", "aj"])) return 0;
  return null;
}

const WEEKDAYS: [number, string[]][] = [
  [0, ["sunday", "ravivar", "itvaar", "रविवार", "इतवार", "ஞாயிறு"]],
  [1, ["monday", "somvar", "सोमवार", "திங்கள்"]],
  [2, ["tuesday", "mangalvar", "मंगलवार", "செவ்வாய்"]],
  [3, ["wednesday", "budhvar", "बुधवार", "புதன்"]],
  [4, ["thursday", "guruvar", "veervar", "गुरुवार", "வியாழன்"]],
  [5, ["friday", "shukravar", "शुक्रवार", "வெள்ளி"]],
  [6, ["saturday", "shanivar", "शनिवार", "சனி"]],
];

function parseWeekday(t: string): number | null {
  for (const [d, words] of WEEKDAYS) if (has(t, words)) return d;
  return null;
}

const SLOT_WORDS: [Slot, string[]][] = [
  ["morning", ["morning", "subah", "subha", "savere", "sawere", "सुबह", "सवेरे", "காலை"]],
  ["afternoon", ["afternoon", "dopahar", "dopehar", "dupahar", "lunch", "दोपहर", "மதியம்", "பிற்பகல்", "noon"]],
  ["evening", ["evening", "shaam", "sham", "night", "raat", "शाम", "रात", "மாலை", "இரவு"]],
];
const NEGATION = /^[\s,.]*(nahi|nahin|na|not|no|mat|नहीं|ना|இல்லை|வேண்டாம்)(?=[^a-z]|$)/i;

function parseSlot(t: string): Slot | null {
  // Handle "subah nahi, shaam ko" / "not morning, evening": skip a slot that is negated.
  const mentions: { slot: Slot; at: number; end: number }[] = [];
  for (const [slot, words] of SLOT_WORDS)
    for (const w of words) {
      let i = t.indexOf(w);
      while (i >= 0) {
        mentions.push({ slot, at: i, end: i + w.length });
        i = t.indexOf(w, i + w.length);
      }
    }
  const distinct = new Set(mentions.map((m) => m.slot));
  if (distinct.size > 1) {
    mentions.sort((a, b) => a.at - b.at);
    const notNegated = mentions.filter((m) => !NEGATION.test(t.slice(m.end, m.end + 14)) && !/\b(not|no)\s+(in the\s+)?$/i.test(t.slice(Math.max(0, m.at - 12), m.at)));
    if (notNegated.length) return notNegated[0].slot;
  }
  if (has(t, ["afternoon", "dopahar", "dopehar", "dupahar", "lunch", "दोपहर", "மதியம்", "பிற்பகல்", "noon"])) return "afternoon";
  if (has(t, ["morning", "subah", "subha", "savere", "sawere", "सुबह", "सवेरे", "காலை"])) return "morning";
  if (has(t, ["evening", "shaam", "night", "raat", "शाम", "रात", "மாலை", "இரவு"]) || /\bsham\b/.test(t)) return "evening";
  const clock = t.match(/\b(\d{1,2})(?::\d{2})?\s*(am|pm|a\.m\.|p\.m\.)/);
  if (clock) {
    let h = Number(clock[1]) % 12;
    if (clock[2].startsWith("p")) h += 12;
    return h < 12 ? "morning" : h < 16 ? "afternoon" : "evening";
  }
  return null;
}

// ---------- address ----------

const PIN_LABELS = /(pin\s*code|pincode|pin|पिन\s*कोड|पिनकोड|பின்கோடு|பின் கோடு|அஞ்சல் குறியீடு)\s*[:\-]?\s*(\d{3,8})/i;
const ADDRESS_SIGNAL_LATIN = ["address", "house", "flat", "plot", "street", "lane", "road", "sector", "landmark", "near", "pincode", "pin code", "colony", "nagar", "apartment", "building", "floor", "block", "ke paas", "ke pass"];
const ADDRESS_SIGNAL_INDIC = ["पता", "पिनकोड", "मकान", "के पास", "முகவரி", "பின்கோடு", "அருகில்", "வீடு"];
const ADDRESS_PREFIXES = [
  /^.*?\bfull address\s*[:\-]\s*/i,
  /^.*?\baddress (is )?(wrong|galat|incorrect)[^.:]*[.:]\s*(it is\s*)?/i,
  /^.*?\baddress( is)?\s*[:\-]\s*/i,
  /^.*?\bthe address is\s*/i,
  /^.*?\bnew address\s*[:\-]?\s*/i,
  /^.*?\bhouse no\.? is missing[.:]?\s*(full address\s*[:\-]\s*)?/i,
  /^.*?ghar ka number missing tha[.:]?\s*/i,
  /^.*?पता गलत है[।.]?\s*/,
  /^.*?முகவரி தவறு[.।]?\s*/,
];

function extractPincode(text: string): string | null {
  const labelled = text.match(PIN_LABELS);
  if (labelled) return labelled[2];
  const all = text.match(/(?<![\d-])\d{4,8}(?!\d)/g);
  if (!all) return null;
  // prefer a 6-digit run, else the last 4–8 digit run (house numbers are usually short)
  const six = all.filter((d) => d.length === 6);
  if (six.length) return six[six.length - 1];
  const longish = all.filter((d) => d.length >= 5);
  return longish.length ? longish[longish.length - 1] : null;
}

const LANDMARK_PATTERNS: RegExp[] = [
  /^(?:landmark|near|nearby|opposite|opp\.?|behind|next to|beside)\s*[:\-]?\s*(.+)$/i,
  /^(.+?)\s+(?:ke paas|ke pass|ke samne|ke saamne|ke peeche)$/i,
  /^(.+?)\s+(?:के पास|के सामने|के पीछे)$/,
  /^(.+?)\s+(?:அருகில்|எதிரில்|பக்கத்தில்)$/,
];

function extractAddress(text: string): { line1: string | null; landmark: string | null } | null {
  let body = text.trim();
  for (const p of ADDRESS_PREFIXES) {
    if (p.test(body)) {
      body = body.replace(p, "");
      break;
    }
  }
  const parts = body
    .split(/[,\n]+/)
    .map((s) => s.trim().replace(/[.।]+$/, "").trim())
    .filter(Boolean);
  const line: string[] = [];
  let landmark: string | null = null;
  for (const part of parts) {
    if (PIN_LABELS.test(part) || /^\d{4,8}$/.test(part)) continue;
    let matched = false;
    for (const lp of LANDMARK_PATTERNS) {
      const m = part.match(lp);
      if (m) {
        landmark = m[1].trim();
        matched = true;
        break;
      }
    }
    if (!matched) line.push(part);
  }
  // drop trailing city words if the customer appended them after the pincode (rare)
  const line1 = line.length ? line.join(", ") : null;
  if (!line1 && !landmark) return null;
  return { line1, landmark };
}

/** A line1 is only useful if it has something like a house / flat / plot number. */
export function looksLikeLine1(s: string | null | undefined): boolean {
  if (!s) return false;
  return /\d/.test(s) && s.length >= 6;
}

// ---------- main ----------

export function parse(raw: string): Parsed {
  const text = raw.normalize("NFC");
  const t = ` ${text.toLowerCase().replace(/\s+/g, " ").trim()} `;
  const lang = detectLang(text);

  const stopStrict = STOP_STRICT.test(text);
  const abuse = hasWord(t, ABUSE_LATIN.filter((w) => !w.includes(" "))) || has(t, ABUSE_LATIN.filter((w) => w.includes(" "))) || has(t, ABUSE_INDIC);
  const stopPhrase = has(t, STOP_PHRASES_LATIN) || has(t, STOP_PHRASES_INDIC) || /^\s*stop\b/i.test(text);
  // "stop wasting my time, idiots" is abuse, not an opt-out; a bare STOP always opts out.
  const stop = stopStrict || (stopPhrase && !abuse);

  const pincode = extractPincode(text);
  const addressSignal = has(t, ADDRESS_SIGNAL_LATIN) || has(t, ADDRESS_SIGNAL_INDIC) || !!text.match(PIN_LABELS);
  const address = addressSignal ? extractAddress(text) : null;

  const notWanted = has(t, NOT_WANTED_LATIN) || has(t, NOT_WANTED_INDIC);
  const tokens = t.trim().split(/[^a-z\u0900-\u097F\u0B80-\u0BFF']+/).filter(Boolean);
  const shortMsg = tokens.length <= 6;

  const yes =
    hasWord(t, YES_LATIN.filter((w) => !["ha", "ji", "fine", "done", "right"].includes(w))) ||
    (shortMsg && hasWord(t, ["ha", "ji", "fine", "done", "right"])) ||
    has(t, YES_INDIC.filter((w) => w !== "हा")) ||
    (shortMsg && has(t, ["हा"]));
  const no =
    (shortMsg && (hasWord(t, NO_LATIN) || has(t, NO_INDIC))) || has(t, ["not correct", "galat hai", "गलत है", "சரி இல்லை", "தவறு"]);

  return {
    lang,
    stop,
    abuse: abuse && !stopStrict,
    discount: has(t, DISCOUNT_LATIN) || has(t, DISCOUNT_INDIC),
    offTopic: has(t, OFFTOPIC_LATIN) || has(t, OFFTOPIC_INDIC),
    yes,
    no,
    notWanted,
    wantsIt: !notWanted && (has(t, WANTS_LATIN) || has(t, WANTS_INDIC)),
    payOnline: has(t, PAY_ONLINE_LATIN) || has(t, PAY_ONLINE_INDIC),
    dayOffset: parseDayOffset(t),
    weekday: parseWeekday(t),
    slot: parseSlot(t),
    pincode,
    address,
    addressSignal,
    hasDeliveryVerb: has(t, DELIVERY_VERBS_LATIN) || has(t, DELIVERY_VERBS_INDIC),
  };
}
