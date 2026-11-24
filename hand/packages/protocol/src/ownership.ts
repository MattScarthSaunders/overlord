export type OwnershipHealth = "healthy" | "degraded" | "down" | "unknown";

export type OwnershipSource = "a3_project" | "a3_workflow" | "oncall" | "hand_task";

export interface OwnedResource {
  id: string;
  kind: "pipeline" | "workflow" | "machine" | "task" | "project";
  name: string;
  health: OwnershipHealth;
  source: OwnershipSource;
  /** Optional one-line reason when not healthy */
  reason?: string;
  updated_at: string;
}

export interface OwnershipMap {
  person_id: string;
  resources: OwnedResource[];
  /** Aggregate across all owned resources */
  aggregate: OwnershipHealth;
  merged_at: string;
}

export function aggregateHealth(resources: OwnedResource[]): OwnershipHealth {
  if (resources.length === 0) return "unknown";
  if (resources.some((r) => r.health === "down")) return "down";
  if (resources.some((r) => r.health === "degraded")) return "degraded";
  if (resources.every((r) => r.health === "unknown")) return "unknown";
  return "healthy";
}

export function mergeOwnershipMaps(
  personId: string,
  sources: OwnedResource[],
): OwnershipMap {
  // Later sources win on same id
  const byId = new Map<string, OwnedResource>();
  for (const r of sources) {
    byId.set(r.id, r);
  }
  const resources = [...byId.values()];
  return {
    person_id: personId,
    resources,
    aggregate: aggregateHealth(resources),
    merged_at: new Date().toISOString(),
  };
}

export function ownershipSummarySpoken(map: OwnershipMap): string {
  if (map.aggregate === "healthy") {
    return "Everything you own looks healthy.";
  }
  const bad = map.resources.filter((r) => r.health === "down" || r.health === "degraded");
  if (bad.length === 0) return "Ownership status is unknown.";
  const first = bad[0]!;
  const more = bad.length > 1 ? ` and ${bad.length - 1} more` : "";
  return `${first.name} is ${first.health}${first.reason ? `: ${first.reason}` : ""}${more}.`;
}
