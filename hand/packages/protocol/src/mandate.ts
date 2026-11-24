/** Role groups used for mandate defaults. */
export const RoleGroups = ["engineering", "data", "commercial", "ops"] as const;
export type RoleGroup = (typeof RoleGroups)[number];

export interface MandateLimits {
  /** Browser-minutes / day against A3 runs Hexi starts */
  a3_browser_minutes_per_day: number;
  /** Mac mini slots from the Scaleway pool */
  fleet_slots: number;
  /** Lease length in hours */
  fleet_lease_hours: number;
  /** Max £ per commerce transaction */
  commerce_per_transaction_gbp: number;
  /** Max £ commerce / calendar month */
  commerce_per_month_gbp: number;
  /** Whether Hexi may send Slack/email (vs draft only) */
  external_send: boolean;
}

export interface MandateUsage {
  a3_browser_minutes_today: number;
  commerce_month_gbp: number;
  fleet_slots_in_use: number;
  day_key: string; // YYYY-MM-DD local
  month_key: string; // YYYY-MM
}

export interface Mandate {
  person_id: string;
  /** Unset until an admin assigns one (people who onboard themselves start without). */
  role_group?: RoleGroup;
  limits: MandateLimits;
  usage: MandateUsage;
  /** Project IDs the person may read/run */
  project_ids: string[];
  updated_at: string;
}

export const DEFAULT_MANDATE_LIMITS: MandateLimits = {
  a3_browser_minutes_per_day: 200,
  fleet_slots: 1,
  fleet_lease_hours: 2,
  commerce_per_transaction_gbp: 250,
  commerce_per_month_gbp: 1000,
  external_send: false,
};

export const LEAD_CEILINGS: MandateLimits = {
  a3_browser_minutes_per_day: 2000,
  fleet_slots: 5,
  fleet_lease_hours: 2,
  commerce_per_transaction_gbp: 2500,
  commerce_per_month_gbp: 2500,
  external_send: true,
};

export function emptyUsage(now = new Date()): MandateUsage {
  const day = now.toISOString().slice(0, 10);
  const month = day.slice(0, 7);
  return {
    a3_browser_minutes_today: 0,
    commerce_month_gbp: 0,
    fleet_slots_in_use: 0,
    day_key: day,
    month_key: month,
  };
}

export function createMandate(
  personId: string,
  roleGroup?: RoleGroup,
  overrides?: Partial<MandateLimits>,
): Mandate {
  return {
    person_id: personId,
    ...(roleGroup ? { role_group: roleGroup } : {}),
    limits: { ...DEFAULT_MANDATE_LIMITS, ...overrides },
    usage: emptyUsage(),
    project_ids: [],
    updated_at: new Date().toISOString(),
  };
}

/** Spoken / face summary of a mandate. */
export function formatMandateSpoken(m: Mandate): string {
  const L = m.limits;
  const U = m.usage;
  return [
    `You have ${L.a3_browser_minutes_per_day} browser minutes a day, ${U.a3_browser_minutes_today} used.`,
    `${L.fleet_slots} Mac mini slot${L.fleet_slots === 1 ? "" : "s"}, ${L.fleet_lease_hours}-hour lease.`,
    `Commerce up to £${L.commerce_per_transaction_gbp} per booking, £${L.commerce_per_month_gbp} a month.`,
    L.external_send
      ? "You can send Slack and email on your behalf after a yes."
      : "External messages stay as drafts unless a lead enables send.",
  ].join(" ");
}

export function formatMandateShort(m: Mandate): string {
  const L = m.limits;
  const U = m.usage;
  return [
    `A3 ${U.a3_browser_minutes_today}/${L.a3_browser_minutes_per_day} min`,
    `Fleet ${U.fleet_slots_in_use}/${L.fleet_slots}`,
    `£${U.commerce_month_gbp}/${L.commerce_per_month_gbp} mo`,
  ].join(" · ");
}

export type MandateCheckResult =
  | { ok: true }
  | { ok: false; reason: string; remaining?: number };

export function checkMeteredMinutes(m: Mandate, minutes: number): MandateCheckResult {
  const remaining = m.limits.a3_browser_minutes_per_day - m.usage.a3_browser_minutes_today;
  if (minutes > remaining) {
    return {
      ok: false,
      reason: `That needs ${minutes} browser minutes; you have ${Math.max(0, remaining)} left today.`,
      remaining: Math.max(0, remaining),
    };
  }
  return { ok: true };
}

export function checkCommerceAmount(m: Mandate, amountGbp: number): MandateCheckResult {
  if (amountGbp > m.limits.commerce_per_transaction_gbp) {
    return {
      ok: false,
      reason: `£${amountGbp} is over your £${m.limits.commerce_per_transaction_gbp} per-transaction limit.`,
    };
  }
  const remaining = m.limits.commerce_per_month_gbp - m.usage.commerce_month_gbp;
  if (amountGbp > remaining) {
    return {
      ok: false,
      reason: `£${amountGbp} would exceed your £${m.limits.commerce_per_month_gbp} monthly commerce budget (£${remaining} left).`,
      remaining,
    };
  }
  return { ok: true };
}
