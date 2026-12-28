import Link from "next/link";
import { requireClient } from "@/lib/context";
import { FORM_SOURCES, formatPhone, timeAgo } from "@/lib/format";
import { CallbackTag, ScorePill, SourceTag, StatusPill, WaPill } from "@/components/Pills";
import { LEAD_LIST_FIELDS, type LeadListRow } from "@/lib/types";

const VIEWS = [
  { key: "all", label: "All" },
  { key: "hot", label: "Hot" },
  { key: "warm", label: "Warm" },
  { key: "cold", label: "Cold" },
  { key: "progress", label: "In chat" },
  { key: "waiting", label: "Waiting for reply" },
  { key: "noreply", label: "No reply" },
  { key: "human", label: "Asked for a person" },
  { key: "callback", label: "Callback requested" },
];

const SOURCES = [
  { key: "all", label: "All sources" },
  { key: "meta_form", label: "Meta form" },
  { key: "meta_ctwa", label: "WhatsApp ad" },
  { key: "whatsapp", label: "Direct WhatsApp" },
  { key: "test", label: "Test form" },
];

export default async function LeadsPage({ searchParams }: { searchParams: Promise<{ score?: string; view?: string; source?: string; q?: string }> }) {
  const { supabase, client } = await requireClient();
  const sp = await searchParams;
  // `score` kept so old links (/leads?score=hot) still work.
  const rawView = sp.view ?? sp.score;
  const view = VIEWS.some((v) => v.key === rawView) ? rawView! : "all";
  const source = SOURCES.some((s) => s.key === sp.source) ? sp.source! : "all";
  const q = (sp.q ?? "").trim().slice(0, 60);

  let query = supabase
    .from("leads")
    .select(LEAD_LIST_FIELDS)
    .eq("client_id", client.id)
    .order("last_activity_at", { ascending: false })
    .limit(200);

  switch (view) {
    case "hot":
    case "warm":
    case "cold":
      query = query.eq("score", view);
      break;
    case "progress": // talking to the bot, not scored yet
      query = query.is("score", null).or("source.in.(whatsapp,meta_ctwa),first_reply_at.not.is.null").eq("needs_human", false);
      break;
    case "waiting":
      query = query.in("source", FORM_SOURCES).is("first_reply_at", null).eq("followup_state", "awaiting_reply");
      break;
    case "noreply":
      query = query.in("source", FORM_SOURCES).is("first_reply_at", null).eq("followup_state", "unresponsive");
      break;
    case "human":
      query = query.eq("needs_human", true);
      break;
    case "callback":
      query = query.not("callback_pref", "is", null).order("callback_at", { ascending: true });
      break;
  }
  if (source !== "all") query = query.eq("source", source);
  if (q) {
    const safe = q.replace(/[%,()*]/g, " ");
    const digits = safe.replace(/\D/g, "");
    query = digits.length >= 4 ? query.ilike("wa_phone", `%${digits}%`) : query.ilike("name", `%${safe}%`);
  }
  const { data: leads, error } = await query.returns<LeadListRow[]>();

  const href = (v: string, s: string = source) => {
    const p = new URLSearchParams();
    if (v !== "all") p.set("view", v);
    if (s !== "all") p.set("source", s);
    if (q) p.set("q", q);
    const qs = p.toString();
    return qs ? `/leads?${qs}` : "/leads";
  };

  return (
    <>
      <header>
        <h1>Leads</h1>
        <p className="sub">Every lead from your Meta forms, WhatsApp ads and direct WhatsApp messages. Open a lead to see the chat and update its status.</p>
      </header>

      <div className="filters">
        {VIEWS.map((v) => (
          <Link key={v.key} href={href(v.key)} className={`chip${view === v.key ? " on" : ""}`}>{v.label}</Link>
        ))}
      </div>
      <div className="filters">
        <form action="/leads" className="filters" style={{ gap: 8 }}>
          {view !== "all" ? <input type="hidden" name="view" value={view} /> : null}
          {q ? <input type="hidden" name="q" value={q} /> : null}
          <label htmlFor="source" style={{ position: "absolute", left: -9999 }}>Source</label>
          <select id="source" name="source" className="select" defaultValue={source}>
            {SOURCES.map((s) => (
              <option key={s.key} value={s.key}>{s.label}</option>
            ))}
          </select>
          <button type="submit" className="chip">Apply</button>
        </form>
        <form className="search" action="/leads" role="search">
          {view !== "all" ? <input type="hidden" name="view" value={view} /> : null}
          {source !== "all" ? <input type="hidden" name="source" value={source} /> : null}
          <label htmlFor="q" style={{ position: "absolute", left: -9999 }}>Search leads</label>
          <input id="q" name="q" type="search" placeholder="Name or phone" defaultValue={q} />
          <button type="submit">Search</button>
        </form>
      </div>

      <div className="tbl-card">
        <table style={{ minWidth: 940 }}>
          <thead>
            <tr>
              <th style={{ paddingLeft: 16 }}>Lead</th>
              <th>Source</th>
              <th>Looking for</th>
              <th>WhatsApp</th>
              <th>Score</th>
              <th>Status</th>
              <th style={{ paddingRight: 16 }}>Last activity</th>
            </tr>
          </thead>
          <tbody>
            {error ? (
              <tr><td colSpan={7} className="empty" style={{ paddingLeft: 16 }}>Couldn&apos;t load leads. Refresh to try again.</td></tr>
            ) : leads && leads.length ? (
              leads.map((l) => (
                <tr key={l.id}>
                  <td className="lead-cell" style={{ paddingLeft: 16 }}>
                    <Link href={`/leads/${l.id}`}>
                      <span className="nm">{l.name || "Unknown"}</span>
                      <span className="ph">{formatPhone(l.wa_phone)}</span>
                    </Link>
                  </td>
                  <td><SourceTag source={l.source} ad={l.ad} /></td>
                  <td>{[l.service_name, l.country].filter(Boolean).join(" · ") || "–"}</td>
                  <td><WaPill lead={l} /></td>
                  <td><ScorePill score={l.score} /></td>
                  <td>
                    <span className="cells">
                      <StatusPill status={l.status} />
                      <CallbackTag pref={l.callback_pref} />
                    </span>
                  </td>
                  <td style={{ paddingRight: 16, color: "var(--muted)" }}>{timeAgo(l.last_activity_at)}</td>
                </tr>
              ))
            ) : (
              <tr><td colSpan={7} className="empty" style={{ paddingLeft: 16 }}>No leads match this filter yet.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
