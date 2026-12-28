import Link from "next/link";
import { notFound } from "next/navigation";
import { requireClient } from "@/lib/context";
import { callbackCountdown, formatDateTime, formatPhone, isFormLead, STATUS_LABEL, waLink, waState, type Status } from "@/lib/format";
import { ScorePill, SourceTag, WaPill } from "@/components/Pills";
import StatusBar from "@/components/StatusBar";
import type { Lead, LeadEvent } from "@/lib/types";

const UUID = /^[0-9a-f-]{36}$/i;

function eventLabel(e: LeadEvent): string | null {
  const d = e.data as Record<string, unknown>;
  const s = (k: string) => (d[k] == null ? undefined : String(d[k]));
  switch (e.type) {
    case "lead_captured": {
      const ad = (d.ad ?? {}) as Record<string, string>;
      const from = s("source") === "test" ? "Test form submitted" : "Meta lead form submitted";
      return ad.campaign_name ? `${from} · ${ad.campaign_name}` : from;
    }
    case "qualified":
      return `Qualified as ${s("score") ?? "?"}${s("service") ? ` for ${s("service")}` : ""} by the bot`;
    case "owner_alerted":
      return s("reason") === "callback time not chosen" ? "Owner alerted (lead stopped before picking a call time)" : "Owner alerted on WhatsApp";
    case "status_changed": {
      const to = STATUS_LABEL[s("to") as Status] ?? s("to");
      return `Status changed to ${to}${s("lost_reason") ? ` (${s("lost_reason")})` : ""}`;
    }
    case "followup_sent":
      return s("n") ? `Follow-up ${s("n")} of 3 sent` : "Follow-up sent";
    case "followup_replied":
      return "Lead replied on WhatsApp";
    case "unresponsive":
      return "No reply after 3 follow-ups";
    case "handoff":
      return `Asked for a person${s("reason") ? `: ${s("reason")}` : ""}`;
    case "booked":
      return `Callback requested${s("callback_pref") ? `: ${s("callback_pref")}` : ""}`;
    case "callback_reminder_sent":
      return "Callback reminder sent to the lead";
    case "note":
      return s("text") ?? "Note";
    default:
      return null;
  }
}

// Messages shown as bubbles: the chat itself plus the bot's outbound nudges and reminders.
function bubbleText(e: LeadEvent): string | null {
  const d = e.data as { text?: string };
  if (e.type === "message_in" || e.type === "message_out" || e.type === "followup_sent" || e.type === "callback_reminder_sent") {
    return d.text ? String(d.text) : null;
  }
  return null;
}

export default async function LeadDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const { supabase, client } = await requireClient();

  const { data: lead } = await supabase
    .from("leads")
    .select(
      "id, wa_phone, name, service_name, service_id, country, score, score_points, score_reason, status, lost_reason, bot_state, answers, is_after_hours, first_message_at, last_activity_at, source, ad, form_answers, followup_state, followup_attempts, first_reply_at, needs_human, callback_pref, callback_at",
    )
    .eq("id", id)
    .eq("client_id", client.id)
    .maybeSingle<Lead>();
  if (!lead) notFound();

  const [{ data: events }, { data: labels }] = await Promise.all([
    supabase.from("lead_events").select("id, type, actor, data, created_at").eq("lead_id", id).order("id", { ascending: true }).limit(500).returns<LeadEvent[]>(),
    lead.service_id
      ? supabase.from("service_questions").select("key, label, sort_order").eq("service_id", lead.service_id).order("sort_order").returns<{ key: string; label: string; sort_order: number }[]>()
      : Promise.resolve({ data: [] as { key: string; label: string; sort_order: number }[] }),
  ]);

  const tz = client.timezone;
  const ev = events ?? [];
  const form = isFormLead(lead);
  const labelOf = new Map((labels ?? []).map((l) => [l.key, l.label]));
  const order = new Map((labels ?? []).map((l) => [l.key, l.sort_order]));
  const answers = [
    ...(lead.service_name ? [{ k: "Service", v: lead.service_name }] : []),
    ...(lead.country ? [{ k: "Country", v: lead.country }] : []),
    ...Object.entries(lead.answers ?? {})
      .sort((a, b) => (order.get(a[0]) ?? 99) - (order.get(b[0]) ?? 99))
      .map(([key, v]) => ({ k: labelOf.get(key) ?? key, v })),
  ];
  // Contact fields are already in the header, so the form block shows only what the lead chose.
  const HIDE = new Set(["name", "full_name", "phone", "phone_number", "email"]);
  const formAnswers = Object.entries(lead.form_answers ?? {}).filter(([k, v]) => !HIDE.has(k) && String(v ?? "").trim());

  const chat = ev.map((e) => ({ e, text: bubbleText(e) })).filter((m) => m.text);
  const hasCaptureEvent = ev.some((e) => e.type === "lead_captured");
  const timeline = [
    ...(hasCaptureEvent ? [] : [{ id: 0, label: form ? "Lead form submitted" : lead.source === "meta_ctwa" ? "Messaged from a WhatsApp ad" : "First WhatsApp message", when: lead.first_message_at }]),
    ...ev.map((e) => ({ id: e.id, label: eventLabel(e), when: e.created_at })).filter((t) => t.label),
  ];

  const lastHandoff = [...ev].reverse().find((e) => e.type === "handoff");
  // A reminder counts for the current callback only if it came after the latest callback request.
  const lastBookedId = [...ev].reverse().find((e) => e.type === "booked")?.id ?? 0;
  const reminderSent = ev.some((e) => e.type === "callback_reminder_sent" && e.id > lastBookedId);
  const cd = lead.callback_at ? callbackCountdown(lead.callback_at, tz) : null;
  const wa = waState(lead);
  const followupLine = !form
    ? null
    : lead.first_reply_at
      ? lead.followup_attempts
        ? `Replied after follow-up ${lead.followup_attempts}`
        : "Replied to the first message"
      : wa.tone === "noreply"
        ? "No reply after 3 follow-ups. Worth a call."
        : wa.tone === "waiting"
          ? `No reply yet. ${lead.followup_attempts ? `${lead.followup_attempts} of 3 follow-ups sent.` : "The bot will follow up automatically."}`
          : null;

  return (
    <>
      <Link href="/leads" className="back">← All leads</Link>
      <header className="head" style={{ alignItems: "flex-start" }}>
        <div>
          <h1>{lead.name || "Unknown"}</h1>
          <div className="meta">
            <ScorePill score={lead.score} />
            <WaPill lead={lead} />
            {lead.service_name ? <span>{[lead.service_name, lead.country].filter(Boolean).join(" · ")}</span> : null}
            <span>·</span>
            <span>{formatPhone(lead.wa_phone)}</span>
            {lead.is_after_hours ? <><span>·</span><span>Came in after hours</span></> : null}
          </div>
          <div className="meta" style={{ marginTop: 6 }}>
            <SourceTag source={lead.source} ad={lead.ad} inline />
            {form && (lead.ad?.ad_name || lead.ad?.form_name) ? (
              <span className="src-camp">{[lead.ad?.ad_name && `Ad: ${lead.ad.ad_name}`, lead.ad?.form_name && `Form: ${lead.ad.form_name}`].filter(Boolean).join(" · ")}</span>
            ) : null}
          </div>
        </div>
        <a className="wa" href={waLink(lead.wa_phone)} target="_blank" rel="noopener noreferrer">Open in WhatsApp</a>
      </header>

      {lead.needs_human ? (
        <div className="banner" role="status">
          <span className="dot human" style={{ marginTop: 6 }} />
          <div>
            <b>This lead asked to talk to a person</b>
            <span className="s">
              {(lastHandoff?.data as { reason?: string } | undefined)?.reason ?? "The bot handed over."} The bot has stopped replying to them. Call or message them directly,
              then update the status below.
            </span>
          </div>
        </div>
      ) : null}

      <StatusBar leadId={lead.id} status={lead.status} readOnly={client.status_owner === "crm"} />

      <div className="row" style={{ alignItems: "flex-start" }}>
        <section className="card" style={{ flex: "3 1 400px" }}>
          <h2>Qualification answers</h2>
          {answers.length ? (
            <div className="answers">
              {answers.map((a) => (
                <div key={a.k}>
                  <div className="k">{a.k}</div>
                  <div className="v">{a.v}</div>
                </div>
              ))}
            </div>
          ) : (
            <p className="empty">{form && !lead.first_reply_at ? "The lead hasn't replied on WhatsApp yet." : "The lead hasn't answered any questions yet."}</p>
          )}
          {lead.score_reason ? (
            <div className="reason">
              <strong>Why {lead.score}:</strong> {lead.score_reason}
            </div>
          ) : lead.bot_state === "in_progress" && lead.first_reply_at ? (
            <p className="note">The bot is still collecting answers from this lead.</p>
          ) : null}
          {formAnswers.length ? (
            <>
              <h2 style={{ marginTop: 6 }}>From the lead form</h2>
              <div className="answers">
                {formAnswers.map(([k, v]) => (
                  <div key={k}>
                    <div className="k">{k.replace(/_/g, " ")}</div>
                    <div className="v">{String(v)}</div>
                  </div>
                ))}
              </div>
            </>
          ) : null}
          {followupLine ? <p className="note">{followupLine}</p> : null}
        </section>

        <div style={{ flex: "2 1 260px", display: "flex", flexDirection: "column", gap: 16, minWidth: 0 }}>
          {lead.callback_pref ? (
            <section className="card cbcard">
              <h2>Callback</h2>
              <div className="when">{lead.callback_pref.charAt(0).toUpperCase() + lead.callback_pref.slice(1)}</div>
              {cd ? <div className={`cd${cd.overdue ? " overdue" : ""}`}>Window starts {cd.text}</div> : null}
              <p className="note">{reminderSent ? "Reminder sent to the lead to save your number." : "The lead gets a reminder an hour before, if they booked more than 2 hours ahead."}</p>
            </section>
          ) : null}

          <section className="card">
            <h2>Timeline</h2>
            <div className="timeline">
              {timeline.map((t) => (
                <div className="tl" key={t.id}>
                  <span className="dot" />
                  <div>
                    <div className="l">{t.label}</div>
                    <div className="w">{formatDateTime(t.when, tz)}</div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>

      <section className="card">
        <h2>WhatsApp conversation</h2>
        {chat.length ? (
          <div className="chat">
            {chat.map(({ e, text }) => (
              <div key={e.id} className={`bub ${e.type === "message_in" ? "in" : "out"}`}>
                {text}
                <span className="when">
                  {e.type === "followup_sent" ? "Follow-up · " : e.type === "callback_reminder_sent" ? "Reminder · " : ""}
                  {formatDateTime(e.created_at, tz)}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="empty">No messages recorded yet.</p>
        )}
      </section>
    </>
  );
}
