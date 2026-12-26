/** WhatsApp-style receipts: ✓ sent, ✓✓ delivered (grey), ✓✓ seen (blue). */
export function Ticks({ delivered, seen }: { delivered: boolean; seen: boolean }) {
  const color = seen ? "text-wa-tick" : "text-gray-400";
  const label = seen ? "Seen" : delivered ? "Delivered" : "Sent";
  return (
    <span className={`inline-flex items-center ${color}`} title={label} aria-label={label}>
      <svg width={delivered ? 16 : 11} height="11" viewBox={delivered ? "0 0 16 11" : "0 0 11 11"} fill="none">
        <path d="M1 6l3 3L10 2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        {delivered && <path d="M6 9l1 0L14 2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />}
      </svg>
    </span>
  );
}

export function TypingBubble({ label }: { label?: string }) {
  return (
    <div className="flex items-center gap-2">
      <div className="rounded-lg rounded-tl-none bg-white px-3 py-2 shadow-sm">
        <span className="flex gap-1">
          <span className="typing-dot h-2 w-2 rounded-full bg-gray-400" />
          <span className="typing-dot h-2 w-2 rounded-full bg-gray-400" />
          <span className="typing-dot h-2 w-2 rounded-full bg-gray-400" />
        </span>
      </div>
      {label && <span className="text-xs text-gray-500">{label}</span>}
    </div>
  );
}

export function timeOf(iso: string) {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
