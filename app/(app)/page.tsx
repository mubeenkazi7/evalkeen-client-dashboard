import Link from "next/link";
import { requireClient } from "@/lib/context";
import { FORM_SOURCES, callbackCountdown, delta, endOfToday, formatDateTime, formatDay, parseRange, pct, rangeBounds, timeAgo, waState } from "@/lib/format";
import { LEAD_LIST_FIELDS, type LeadListRow, type Summary } from "@/lib/types";

const PER_GROUP = 5;

type Item = { lead: LeadListRow; title: string; sub: string; dot: string };

export default async function Overview({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const { supabase, client } = await requireClient();
  const range = parseRange((await searchParams).range);
  const { from, to } = rangeBounds(range);
  const tz = client.timezone;
  const noReplyCutoff = new Date(Date.now() - (client.no_reply_alert_min || 120) * 60000).toISOString();

  const base = () => supabase.from("leads").select(LEAD_LIST_FIELDS, { count: "exact" }).eq("client_id", client.id);

  const [
    { data: summary, error },
    human,
    due,
    upcoming,
    hot,
    noReply,
    warm,
    { data: handoffs },
  ] = await Promise.all([
    supabase.rpc("dashboard_summary", { p_from: from.toISOString(), p_to: to.toISOString(), p_client: client.id }),
    // 1. asked for a person (leaves the list once staff move it on from New)
    base().eq("needs_human", true).eq("status", "new").order("last_activity_at", { ascending: false }).limit(PER_GROUP).returns<LeadListRow[]>(),
    // 2. callbacks due by end of today, including overdue
    base().eq("status", "new").not("callback_at", "is", null).lte("callback_at", endOfToday(tz).toISOString()).order("callback_at", { ascending: true }).limit(PER_GROUP).returns<LeadListRow[]>(),
    // 3. callbacks booked for a later day
    base().eq("status", "new").gt("callback_at", endOfToday(tz).toISOString()).order("callback_at", { ascending: true }).limit(PER_GROUP).returns<LeadListRow[]>(),
    // 4. hot, not contacted, no callback asked
    base().eq("status", "new").eq("score", "hot").is("callback_pref", null).eq("needs_human", false).order("last_activity_at", { ascending: false }).limit(PER_GROUP).returns<LeadListRow[]>(),
    // 5. form leads with no WhatsApp reply after the client's threshold (default 2h)
    base()
      .eq("status", "new")
      .in("source", FORM_SOURCES)
      .is("first_reply_at", null)
      .in("followup_state", ["awaiting_reply", "unresponsive"])
      .lt("first_message_at", noReplyCutoff)
      .order("first_message_at", { ascending: false })
      .limit(PER_GROUP)
      .returns<LeadListRow[]>(),
    // 6. warm, not contacted, no callback asked
    base().eq("status", "new").eq("score", "warm").is("callback_pref", null).eq("needs_human", false).order("last_activity_at", { ascending: false }).limit(PER_GROUP).returns<LeadListRow[]>(),
    supabase
      .from("lead_events")
      .select("lead_id, data, created_at")
      .eq("client_id", client.id)
      .eq("type", "handoff")
      .order("created_at", { ascending: false })
      .limit(50)
      .returns<{ lead_id: string; data: { reason?: string }; created_at: string }[]>(),
  ]);

  if (error || !summary) {
    return <div className="card"><p className="empty">Couldn&apos;t load the dashboard. Refresh to try again.</p></div>;
  }
  const s = summary as Summary;
  const cur = s.kpis.cur;
  const prev = s.kpis.prev;
  const f = s.funnel.cur;

  const rate = pct(cur.replied, cur.form_leads);
  const prevRate = pct(prev.replied, prev.form_leads);
  const sources = [
    { key: "meta_form", label: "Meta forms", n: cur.form_leads },
    { key: "meta_ctwa", label: "WhatsApp ads", n: cur.ctwa_leads ?? 0 },
    { key: "whatsapp", label: "Direct WhatsApp", n: cur.direct_leads },
  ];
  const kpis: { label: string; value: string; d: ReturnType<typeof delta> | { text: string; tone: "up" | "down" | "muted" }; split?: typeof sources }[] = [
    { label: "Total leads", value: String(cur.new_leads), d: delta(cur.new_leads, prev.new_leads), split: sources },
    {
      label: "Form leads who replied",
      value: cur.form_leads ? `${rate}%` : "–",
      d: cur.form_leads
        ? rate === prevRate || !prev.form_leads
          ? { text: `${cur.replied} of ${cur.form_leads} replied`, tone: "muted" as const }
          : { text: `${rate > prevRate ? "↑" : "↓"} ${Math.abs(rate - prevRate)} pts vs previous period`, tone: rate > prevRate ? ("up" as const) : ("down" as const) }
        : { text: "No form leads yet", tone: "muted" as const },
    },
    { label: "Hot leads", value: String(cur.hot), d: delta(cur.hot, prev.hot) },
    { label: "Callbacks requested", value: String(cur.callbacks), d: delta(cur.callbacks, prev.callbacks) },
  ];

  const reasonOf = new Map<string, string>();
  for (const h of handoffs ?? []) if (!reasonOf.has(h.lead_id) && h.data?.reason) reasonOf.set(h.lead_id, h.data.reason);
  const what = (l: LeadListRow) => [l.service_name, l.country].filter(Boolean).join(" · ");
  const seen = new Set<string>();
  const uniq = (rows: LeadListRow[] | null) => (rows ?? []).filter((l) => (seen.has(l.id) ? false : (seen.add(l.id), true)));

  const groups: { key: string; title: string; count: number; view: string; items: Item[] }[] = [
    {
      key: "human",
      title: "Asked for a person",
      count: human.count ?? 0,
      view: "human",
      items: uniq(human.data).map((l) => ({
        lead: l,
        dot: "human",
        title: `${l.name || "Unknown"} wants to talk to someone`,
        sub: [reasonOf.get(l.id), what(l), `last message ${timeAgo(l.last_activity_at)}`].filter(Boolean).join(" · "),
      })),
    },
    {
      key: "due",
      title: "Calls due today",
      count: due.count ?? 0,
      view: "callback",
      items: uniq(due.data).map((l) => {
        const cd = callbackCountdown(l.callback_at!, tz);
        return {
          lead: l,
          dot: "due",
          title: `Call ${l.name || "Unknown"} ${l.callback_pref ?? ""}`.trim(),
          sub: [l.score ? `${l.score[0].toUpperCase()}${l.score.slice(1)}` : null, what(l), cd.overdue ? cd.text : `starts ${cd.text}`].filter(Boolean).join(" · "),
        };
      }),
    },
    {
      key: "upcoming",
      title: "Upcoming calls",
      count: upcoming.count ?? 0,
      view: "callback",
      items: uniq(upcoming.data).map((l) => ({
        lead: l,
        dot: "due",
        title: `Call ${l.name || "Unknown"} on ${formatDateTime(l.callback_at!, tz)}`,
        sub: [l.score ? `${l.score[0].toUpperCase()}${l.score.slice(1)}` : null, what(l)].filter(Boolean).join(" · "),
      })),
    },
    {
      key: "hot",
      title: "Hot leads not contacted",
      count: hot.count ?? 0,
      view: "hot",
      items: uniq(hot.data).map((l) => ({ lead: l, dot: "hot", title: `Hot lead: ${l.name || "Unknown"}`, sub: `${what(l)} · last message ${timeAgo(l.last_activity_at)}` })),
    },
    {
      key: "noreply",
      title: "Didn't reply on WhatsApp: worth a call",
      count: noReply.count ?? 0,
      view: "noreply",
      items: uniq(noReply.data).map((l) => ({
        lead: l,
        dot: "noreply",
        title: `${l.name || "Unknown"} filled the form but hasn't replied`,
        sub: [l.ad?.campaign_name, waState(l).label, `form ${timeAgo(l.first_message_at)}`].filter(Boolean).join(" · "),
      })),
    },
    {
      key: "warm",
      title: "Warm leads not contacted",
      count: warm.count ?? 0,
      view: "warm",
      items: uniq(warm.data).map((l) => ({ lead: l, dot: "warm", title: `Warm lead: ${l.name || "Unknown"}`, sub: `${what(l)} · last message ${timeAgo(l.last_activity_at)}` })),
    },
  ].filter((g) => g.items.length);
  const waiting = groups.reduce((n, g) => n + g.count, 0);

  const steps = [
    { l: "Form leads", n: f.form_leads, p: null as number | null },
    { l: "Replied on WhatsApp", n: f.replied, p: pct(f.replied, f.form_leads) },
    { l: "Qualified by the bot", n: f.qualified, p: pct(f.qualified, f.form_leads) },
    { l: "Asked for a call", n: f.callbacks, p: pct(f.callbacks, f.form_leads) },
  ];

  return (
    <>
      <header className="head">
        <div>
          <h1>Overview</h1>
          <p className="sub">
            Last {range} days · {formatDay(from, tz)} – {formatDay(to, tz)}, compared with the {range} days before
          </p>
        </div>
        <div className="seg" role="group" aria-label="Period">
          <Link href="/?range=7" className={range === "7" ? "on" : undefined}>7 days</Link>
          <Link href="/?range=30" className={range === "30" ? "on" : undefined}>30 days</Link>
        </div>
      </header>

      <div className="grid-kpi">
        {kpis.map((k) => (
          <div key={k.label} className="card kpi" style={{ gap: 8 }}>
            <div className="label">{k.label}</div>
            <div className="value">{k.value}</div>
            <div className={`delta ${k.d.tone}`}>{k.d.text}</div>
            {k.split ? (
              <div className="ksplit">
                {k.split.map((x) => (
                  <span key={x.key}><b>{x.n}</b> {x.label}</span>
                ))}
              </div>
            ) : null}
          </div>
        ))}
      </div>

      <section className="card">
        <div className="head" style={{ alignItems: "baseline" }}>
          <h2>What happened to your form leads</h2>
          <span className="note">Leads that came in during this period, and how far each one got</span>
        </div>
        {f.form_leads ? (
          <>
            <div className="funnel">
              {steps.map((st) => (
                <div key={st.l} className="fstep">
                  <span className="n">{st.n}</span>
                  <span className="l">{st.l}</span>
                  {st.p !== null ? <span className="p">{st.p}% of form leads</span> : null}
                </div>
              ))}
            </div>
            <div className="fside">
              <span><b>{f.waiting}</b> still being followed up</span>
              <span><b>{f.never_replied}</b> never replied</span>
              <span><b>{f.booked}</b> consultations booked by your team</span>
            </div>
          </>
        ) : (
          <p className="empty">No form leads in this period yet.</p>
        )}
      </section>

      <section className="card">
        <div className="head" style={{ alignItems: "center" }}>
          <h2>Needs your attention</h2>
          <span className="count">{waiting} waiting</span>
        </div>
        {groups.length ? (
          groups.map((g) => (
            <div key={g.key} className="att-group">
              <div className="att-head">
                <span>{g.title} · {g.count}</span>
                {g.count > g.items.length ? <Link href={`/leads?view=${g.view}`}>View all →</Link> : null}
              </div>
              <div className="att">
                {g.items.map((it) => (
                  <Link key={it.lead.id} href={`/leads/${it.lead.id}`}>
                    <span className={`dot ${it.dot}`} />
                    <span style={{ minWidth: 0 }}>
                      <span className="t" style={{ display: "block" }}>{it.title}</span>
                      <span className="s" style={{ display: "block" }}>{it.sub}</span>
                    </span>
                    <span className="open">Open →</span>
                  </Link>
                ))}
              </div>
            </div>
          ))
        ) : (
          <p className="empty">Nothing waiting. Every lead that needs a person has been handled.</p>
        )}
      </section>

      {s.campaigns.length ? (
        <section className="card">
          <div className="head" style={{ alignItems: "baseline" }}>
            <h2>Leads by campaign</h2>
            <span className="note">Meta forms by campaign, WhatsApp ads by ad headline</span>
          </div>
          <div className="tbl-wrap">
            <table style={{ minWidth: 720 }}>
              <thead>
                <tr>
                  <th style={{ paddingLeft: 0 }}>Campaign or ad</th>
                  <th>Type</th>
                  <th>Leads</th>
                  <th>Replied</th>
                  <th>Hot</th>
                  <th>Warm</th>
                  <th>Callbacks</th>
                  <th style={{ paddingRight: 0 }}>Booked</th>
                </tr>
              </thead>
              <tbody>
                {s.campaigns.map((c) => (
                  <tr key={`${c.channel}:${c.campaign}`}>
                    <td style={{ paddingLeft: 0 }} className="strong">{c.campaign}</td>
                    <td>{c.channel === "whatsapp_ad" ? "WhatsApp ad" : "Form"}</td>
                    <td className="strong">{c.leads}</td>
                    <td>{c.channel === "whatsapp_ad" ? "–" : <>{c.replied} <span style={{ color: "var(--muted)" }}>({pct(c.replied, c.leads)}%)</span></>}</td>
                    <td className="hotnum">{c.hot}</td>
                    <td>{c.warm}</td>
                    <td>{c.callbacks}</td>
                    <td style={{ paddingRight: 0 }}>{c.booked}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <section className="card">
        <div className="head" style={{ alignItems: "baseline" }}>
          <h2>Enquiries by service</h2>
          <span className="note">Click a service to see what leads are asking for</span>
        </div>
        <div className="tbl-wrap">
          <table style={{ minWidth: 720 }}>
            <thead>
              <tr>
                <th style={{ paddingLeft: 0 }}>Service</th>
                <th>Leads</th>
                <th>Hot</th>
                <th>Warm</th>
                <th>Cold</th>
                <th>Hot, not contacted</th>
                <th>Booked</th>
                <th style={{ paddingRight: 0 }}>Booking rate</th>
              </tr>
            </thead>
            <tbody>
              {s.services.map((v) => (
                <tr key={v.id}>
                  <td style={{ paddingLeft: 0 }}>
                    <Link className="rowlink" href={`/services/${v.id}?range=${range}`}>{v.name}</Link>
                  </td>
                  <td className="strong">{v.leads}</td>
                  <td className="hotnum">{v.hot}</td>
                  <td>{v.warm}</td>
                  <td>{v.cold}</td>
                  <td className={v.hot_not_contacted > 0 ? "alert" : undefined}>{v.hot_not_contacted}</td>
                  <td>{v.booked}</td>
                  <td className="strong" style={{ paddingRight: 0 }}>{v.leads ? `${pct(v.booked, v.leads)}%` : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
