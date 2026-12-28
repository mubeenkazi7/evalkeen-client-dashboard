import type { Score, Status } from "@/lib/format";

export type Kpis = {
  new_leads: number;
  form_leads: number;
  ctwa_leads: number;
  direct_leads: number;
  replied: number;
  hot: number;
  warm: number;
  cold: number;
  booked: number;
  callbacks: number;
  after_hours: number;
};

// Cohort view: what happened to the form leads that came in during the period.
export type Funnel = {
  captured: number;
  form_leads: number;
  replied: number;
  waiting: number;
  never_replied: number;
  unresponsive: number;
  qualified: number;
  callbacks: number;
  booked: number;
};

export type CampaignRow = {
  campaign: string;
  channel: "form" | "whatsapp_ad";
  leads: number;
  replied: number;
  hot: number;
  warm: number;
  callbacks: number;
  booked: number;
};

export type ServiceRow = {
  id: string;
  name: string;
  slug: string;
  leads: number;
  hot: number;
  warm: number;
  cold: number;
  hot_not_contacted: number;
  booked: number;
};

export type Summary = {
  kpis: { cur: Kpis; prev: Kpis };
  services: ServiceRow[];
  funnel: { cur: Funnel; prev: Funnel };
  campaigns: CampaignRow[];
  needs_human: number;
};

export type ServiceDetail = {
  service: { id: string; name: string } | null;
  totals: { leads: number; hot: number; warm: number; cold: number; booked: number };
  countries: { name: string; leads: number; hot: number; booked: number }[];
  breakdowns: { title: string; items: { label: string; n: number }[] }[];
};

export type Source = "whatsapp" | "meta_form" | "meta_ctwa" | "test";
export type FollowupState = "awaiting_reply" | "replied" | "unresponsive" | "stopped";

export type AdContext = {
  campaign_name?: string;
  adset_name?: string;
  ad_name?: string;
  form_name?: string;
  // click-to-WhatsApp ads: Meta sends the ad id and headline, not the campaign name
  ad_id?: string;
  headline?: string;
};

export type Lead = {
  id: string;
  wa_phone: string;
  name: string | null;
  service_name: string | null;
  service_id: string | null;
  country: string | null;
  score: Score | null;
  score_points: number | null;
  score_reason: string | null;
  status: Status;
  lost_reason: string | null;
  bot_state: "in_progress" | "done";
  answers: Record<string, string>;
  is_after_hours: boolean;
  first_message_at: string;
  last_activity_at: string;
  source: Source;
  ad: AdContext;
  form_answers: Record<string, string>;
  followup_state: FollowupState | null;
  followup_attempts: number;
  first_reply_at: string | null;
  needs_human: boolean;
  callback_pref: string | null;
  callback_at: string | null;
};

// The fields every list row needs to show source + WhatsApp state.
export const LEAD_LIST_FIELDS =
  "id, name, wa_phone, service_name, country, score, status, last_activity_at, first_message_at, source, ad, followup_state, followup_attempts, first_reply_at, needs_human, callback_pref, callback_at";

export type LeadListRow = Pick<
  Lead,
  | "id" | "name" | "wa_phone" | "service_name" | "country" | "score" | "status" | "last_activity_at" | "first_message_at"
  | "source" | "ad" | "followup_state" | "followup_attempts" | "first_reply_at" | "needs_human" | "callback_pref" | "callback_at"
>;

export type LeadEvent = {
  id: number;
  type: string;
  actor: string;
  data: Record<string, unknown>;
  created_at: string;
};
