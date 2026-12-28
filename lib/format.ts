export const STATUSES = ["new", "contacted", "booked", "consulted", "lost"] as const;
export type Status = (typeof STATUSES)[number];
export type Score = "hot" | "warm" | "cold";

export const STATUS_LABEL: Record<Status, string> = {
  new: "New",
  contacted: "Contacted",
  booked: "Booked",
  consulted: "Consulted",
  lost: "Lost",
};

export function scoreLabel(score: string | null | undefined) {
  if (!score) return "In progress";
  return score.charAt(0).toUpperCase() + score.slice(1);
}

export function timeAgo(iso: string) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
}

export function formatDateTime(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone,
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

export function formatDay(d: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-IN", { timeZone, day: "numeric", month: "short" }).format(d);
}

// Full number: the team needs it to call the lead.
export function formatPhone(phone: string) {
  const p = phone.replace(/\D/g, "");
  if (p.startsWith("91") && p.length === 12) return `+91 ${p.slice(2, 7)} ${p.slice(7)}`;
  return "+" + p;
}

export function waLink(phone: string) {
  return "https://wa.me/" + phone.replace(/\D/g, "");
}

export type Range = "7" | "30";
export function parseRange(v: string | string[] | undefined): Range {
  return v === "30" ? "30" : "7";
}
export function rangeBounds(range: Range) {
  const to = new Date();
  const from = new Date(to.getTime() - Number(range) * 24 * 3600 * 1000);
  return { from, to };
}

export function pct(n: number, d: number) {
  return d ? Math.round((n / d) * 100) : 0;
}

// ---------- lead source + WhatsApp state ----------

export const SOURCE_LABEL: Record<string, string> = { meta_form: "Meta form", meta_ctwa: "WhatsApp ad", whatsapp: "Direct WhatsApp", test: "Test form" };

// Leads who filled a form first. Click-to-WhatsApp ad leads message us themselves, so they are not form leads.
export const FORM_SOURCES = ["meta_form", "test"];

export function isFormLead(l: { source?: string | null }) {
  return !!l.source && FORM_SOURCES.includes(l.source);
}

export type WaTone = "chat" | "waiting" | "noreply" | "human" | "stopped" | "replied";

// Where the lead is on WhatsApp, from data the bot already stores.
// Separate from Status, which is the team's own pipeline.
export function waState(l: {
  source?: string | null;
  followup_state?: string | null;
  followup_attempts?: number | null;
  first_reply_at?: string | null;
  needs_human?: boolean | null;
}): { label: string; tone: WaTone } {
  if (l.needs_human) return { label: "Asked for a person", tone: "human" };
  if (!isFormLead(l)) return { label: "In chat", tone: "chat" };
  if (l.followup_state === "stopped") return { label: "Said not now", tone: "stopped" };
  if (l.first_reply_at || l.followup_state === "replied") return { label: "Replied", tone: "replied" };
  if (l.followup_state === "unresponsive") return { label: "No reply on WhatsApp", tone: "noreply" };
  const n = Math.min(Number(l.followup_attempts) || 0, 3);
  return { label: n ? `Waiting · nudge ${n} of 3` : "Messaged · waiting", tone: "waiting" };
}

// "in 40 min", "in 3h", "overdue by 25 min", "tomorrow 12:00 pm" style countdown for a callback window start.
export function callbackCountdown(iso: string, timeZone: string) {
  const diff = (new Date(iso).getTime() - Date.now()) / 60000;
  const abs = Math.abs(diff);
  const span = abs < 60 ? `${Math.round(abs)} min` : abs < 48 * 60 ? `${Math.round(abs / 60)}h` : `${Math.round(abs / 1440)}d`;
  if (diff < -1) return { text: `overdue by ${span}`, overdue: true };
  if (diff <= 1) return { text: "now", overdue: false };
  return { text: diff < 24 * 60 ? `in ${span}` : formatDateTime(iso, timeZone), overdue: false };
}

// End of the current day in the client's timezone, as a UTC Date.
export function endOfToday(timeZone: string) {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })
    .formatToParts(now)
    .reduce<Record<string, string>>((a, p) => ((a[p.type] = p.value), a), {});
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  const offsetMs = asUtc - now.getTime(); // tz offset from UTC
  const endLocalAsUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, 23, 59, 59);
  return new Date(endLocalAsUtc - offsetMs);
}

export function delta(cur: number, prev: number) {
  const d = cur - prev;
  if (d === 0) return { text: "Same as previous period", tone: "muted" as const };
  return { text: `${d > 0 ? "↑" : "↓"} ${Math.abs(d)} vs previous period`, tone: d > 0 ? ("up" as const) : ("down" as const) };
}
