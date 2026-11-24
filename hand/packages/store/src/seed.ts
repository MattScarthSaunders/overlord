import type { MemoryStore } from "./memory-store.js";

/** Seed a pilot person + device so the simulator can connect immediately. */
export function seedPilot(store: MemoryStore): {
  personId: string;
  deviceId: string;
  email: string;
} {
  const deviceId = "hand-sim-001";
  store.registerDevice({
    id: deviceId,
    public_key: "sim-ed25519-pubkey-hand-sim-001",
  });

  // Real Workspace login for the pilot (portal Google sign-in).
  const pilotEmail = "mg@ub.io";
  const existing = store.personByEmail(pilotEmail) ?? store.personByEmail("marcus@ubio.ai");
  if (existing) {
    store.bindDevice(deviceId, existing.id);
    store.rehydrateVault(existing.id);
    return { personId: existing.id, deviceId, email: existing.email };
  }

  const { person } = store.onboard({
    email: pilotEmail,
    name: "Marcus",
    role_group: "engineering",
    device_id: deviceId,
  });

  return { personId: person.id, deviceId, email: person.email };
}
