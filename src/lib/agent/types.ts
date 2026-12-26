export type Lang = "en" | "hi" | "hinglish" | "ta";
export type Slot = "morning" | "afternoon" | "evening";
export type ReasonCode =
  | "CUSTOMER_NOT_REACHABLE"
  | "ADDRESS_ISSUE"
  | "FUTURE_DELIVERY_REQUESTED"
  | "CUSTOMER_REFUSED"
  | "COD_NOT_READY";

export type ActionKind = "reattempt" | "address" | "prepaid" | "rto" | "opt_out";

/** The NDR as the agent needs it. PII (phone, address) stays out of anything sent to an LLM. */
export interface NdrContext {
  ndr_id: string;
  awb: string;
  brand: string;
  reason_code: ReasonCode | string;
  courier_remark?: string;
  payment_mode?: string;
  cod_amount?: number;
  customer: { name: string; phone?: string; preferred_language?: string | null };
  address: { line1: string; city: string; pincode: string; landmark?: string };
  items?: { name: string; qty: number }[];
}

export type Phase =
  | "awaiting_reply" // opener sent, nothing back yet
  | "collecting" // talking, no complete outcome yet
  | "confirming" // outcome read back, waiting for yes/no
  | "resolved" // write-back done
  | "opted_out"
  | "closed" // closed politely (abuse)
  | "handed_off" // given to the ops desk (no reply after reminder, or write failed)
  | "human"; // ops took over

export interface PendingOutcome {
  kind: ActionKind;
  date?: string; // YYYY-MM-DD (IST)
  slot?: Slot;
  dayOffset?: number;
  line1?: string;
  landmark?: string;
  pincode?: string;
  city?: string;
  reason?: string;
}

export interface AgentState {
  phase: Phase;
  lang: Lang;
  pending: PendingOutcome | null;
  reminders: number;
  redirects: number;
  outcome: PendingOutcome | null; // what was finally written
  awaiting?: "slot" | "day" | "pincode" | "line1" | "landmark" | "choice" | null;
}

export type WriteAction =
  | { kind: "reattempt"; date: string; slot: Slot; note?: string }
  | { kind: "address"; line1: string; landmark: string; city: string; pincode: string }
  | { kind: "prepaid" }
  | { kind: "rto"; reason: string }
  | { kind: "opt_out" };

export type WriteResult =
  | { ok: true; data: Record<string, unknown>; replayed?: boolean; verified?: boolean }
  | { ok: false; code: string; message: string; retryable: boolean };

export interface PincodeInfo {
  valid: boolean;
  serviceable: boolean;
}

export interface LlmClassification {
  intent:
    | "reattempt"
    | "address"
    | "prepaid"
    | "rto"
    | "opt_out"
    | "abuse"
    | "off_topic"
    | "discount"
    | "yes"
    | "no"
    | "unclear";
  day_offset?: number | null;
  weekday?: number | null; // 0=Sun..6=Sat
  slot?: Slot | null;
  language?: Lang | null;
}

export interface AgentTools {
  today(): string; // YYYY-MM-DD in IST
  checkPincode(pincode: string): Promise<PincodeInfo>;
  write(action: WriteAction): Promise<WriteResult>;
  /** Optional LLM fallback. Receives masked text only. */
  classify?(maskedText: string, ctx: { reason: string; phase: Phase }): Promise<LlmClassification | null>;
}

export interface BrandConfig {
  tone: "friendly" | "formal";
  allowedActions: ActionKind[];
  languages: Lang[];
  opsContact: string;
}

export interface AgentEvent {
  type: string;
  detail?: Record<string, unknown>;
}

export interface TurnResult {
  state: AgentState;
  replies: string[];
  events: AgentEvent[];
}
