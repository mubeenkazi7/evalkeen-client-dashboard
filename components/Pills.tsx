import { SOURCE_LABEL, STATUS_LABEL, scoreLabel, waState, type Status } from "@/lib/format";
import type { AdContext } from "@/lib/types";

export function ScorePill({ score }: { score: string | null }) {
  return <span className={`pill ${score ?? "none"}`}>{scoreLabel(score)}</span>;
}

export function StatusPill({ status }: { status: Status }) {
  return <span className={`pill ${status}`}>{STATUS_LABEL[status] ?? status}</span>;
}

export function WaPill({ lead }: { lead: Parameters<typeof waState>[0] }) {
  const s = waState(lead);
  return <span className={`pill wa-${s.tone}`}>{s.label}</span>;
}

// Source with the campaign underneath (lists), or inline (detail header).
export function SourceTag({ source, ad, inline }: { source: string; ad?: AdContext | null; inline?: boolean }) {
  const label = SOURCE_LABEL[source] ?? source;
  const campaign = source !== "whatsapp" ? ad?.campaign_name || ad?.headline : "";
  if (inline) {
    return (
      <span className={`src src-${source}`}>
        {label}
        {campaign ? <span className="src-camp"> · {campaign}</span> : null}
      </span>
    );
  }
  return (
    <span className="src-cell">
      <span className={`src src-${source}`}>{label}</span>
      {campaign ? <span className="src-camp">{campaign}</span> : null}
    </span>
  );
}

export function CallbackTag({ pref }: { pref: string | null }) {
  if (!pref) return null;
  return <span className="pill cb" title={`Asked for a call ${pref}`}>Callback</span>;
}
