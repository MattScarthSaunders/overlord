/** Tool flags enforced by the Igor MCP aggregator. */
export type ToolFlag = "money" | "irreversible" | "metered";

export interface ToolDef {
  /** Namespaced name, e.g. fleet.lease_mac */
  name: string;
  description: string;
  flags: ToolFlag[];
  /** JSON Schema-ish input shape for stubs */
  inputSchema: Record<string, unknown>;
}

/** v1 tool catalogue from the spec. */
export const HAND_TOOLS: ToolDef[] = [
  // Fleet
  {
    name: "fleet.lease_mac",
    description: "Lease a Mac mini from the fleet pool",
    flags: ["metered"],
    inputSchema: { type: "object", properties: { hours: { type: "number" } } },
  },
  {
    name: "fleet.release_mac",
    description: "Release a leased Mac mini",
    flags: [],
    inputSchema: {
      type: "object",
      required: ["lease_id"],
      properties: { lease_id: { type: "string" } },
    },
  },
  {
    name: "fleet.exec",
    description: "Run a shell command on a leased mini",
    flags: ["irreversible"],
    inputSchema: {
      type: "object",
      required: ["lease_id", "command"],
      properties: { lease_id: { type: "string" }, command: { type: "string" } },
    },
  },
  {
    name: "fleet.fleet_health",
    description: "Fleet health summary for the person's slots",
    flags: [],
    inputSchema: { type: "object", properties: {} },
  },
  // Commerce
  {
    name: "commerce.find_options",
    description: "Find bookable options for a real-world request",
    flags: [],
    inputSchema: {
      type: "object",
      required: ["intent"],
      properties: { intent: { type: "string" } },
    },
  },
  {
    name: "commerce.hold",
    description: "Hold an option without paying",
    flags: [],
    inputSchema: {
      type: "object",
      required: ["option_id"],
      properties: { option_id: { type: "string" } },
    },
  },
  {
    name: "commerce.book",
    description: "Complete a booking (money)",
    flags: ["money"],
    inputSchema: {
      type: "object",
      required: ["option_id", "amount_gbp"],
      properties: {
        option_id: { type: "string" },
        amount_gbp: { type: "number" },
        merchant: { type: "string" },
      },
    },
  },
  {
    name: "commerce.order",
    description: "Place an order (money)",
    flags: ["money"],
    inputSchema: {
      type: "object",
      required: ["intent", "amount_gbp"],
      properties: {
        intent: { type: "string" },
        amount_gbp: { type: "number" },
        merchant: { type: "string" },
      },
    },
  },
  {
    name: "commerce.cancel",
    description: "Cancel a hold or booking",
    flags: ["irreversible"],
    inputSchema: {
      type: "object",
      required: ["booking_id"],
      properties: { booking_id: { type: "string" } },
    },
  },
  // Wiki (company internal — shared service MCP)
  {
    name: "wiki.search",
    description: "Search the internal wiki for pages about company topics",
    flags: [],
    inputSchema: {
      type: "object",
      required: ["query"],
      properties: {
        query: { type: "string" },
        limit: { type: "number" },
      },
    },
  },
  {
    name: "wiki.read",
    description: "Read a company wiki page by path",
    flags: [],
    inputSchema: {
      type: "object",
      required: ["path"],
      properties: { path: { type: "string" } },
    },
  },
  {
    name: "wiki.today",
    description: "What's going on today: the latest daily update the wiki posted to #general",
    flags: [],
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "wiki.edit",
    description: "Replace a company wiki page and commit to GitHub",
    flags: ["irreversible"],
    inputSchema: {
      type: "object",
      required: ["path", "content"],
      properties: {
        path: { type: "string" },
        content: { type: "string" },
        commit_message: { type: "string" },
      },
    },
  },
  // Workplace
  {
    name: "workplace.slack_draft",
    description: "Draft a Slack message",
    flags: [],
    inputSchema: {
      type: "object",
      required: ["channel_or_user", "text"],
      properties: { channel_or_user: { type: "string" }, text: { type: "string" } },
    },
  },
  {
    name: "workplace.slack_send",
    description: "Send a Slack message on the person's behalf",
    flags: ["irreversible"],
    inputSchema: {
      type: "object",
      required: ["channel_or_user", "text"],
      properties: { channel_or_user: { type: "string" }, text: { type: "string" } },
    },
  },
  {
    name: "workplace.calendar_read",
    description: "Read the person's calendar",
    flags: [],
    inputSchema: {
      type: "object",
      properties: { from: { type: "string" }, to: { type: "string" } },
    },
  },
  {
    name: "workplace.calendar_hold",
    description: "Create a tentative calendar hold",
    flags: [],
    inputSchema: {
      type: "object",
      required: ["title", "start", "end"],
      properties: {
        title: { type: "string" },
        start: { type: "string" },
        end: { type: "string" },
      },
    },
  },
  {
    name: "workplace.email_draft",
    description: "Draft an email",
    flags: [],
    inputSchema: {
      type: "object",
      required: ["to", "subject", "body"],
      properties: {
        to: { type: "string" },
        subject: { type: "string" },
        body: { type: "string" },
      },
    },
  },
  // Igor
  {
    name: "hand.my_mandate",
    description: "Read the owner's mandate aloud / for the face",
    flags: [],
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "hand.my_tasks",
    description: "List recent entries from the owner's private task log",
    flags: [],
    inputSchema: {
      type: "object",
      properties: { limit: { type: "number" } },
    },
  },
  {
    name: "hand.share_recipe",
    description: "Share a recipe with a teammate after spoken approval",
    flags: ["irreversible"],
    inputSchema: {
      type: "object",
      required: ["recipe_id", "to_person_id"],
      properties: {
        recipe_id: { type: "string" },
        to_person_id: { type: "string" },
      },
    },
  },
  {
    name: "hand.request_limit",
    description: "Request a temporary mandate limit increase via Slack",
    flags: [],
    inputSchema: {
      type: "object",
      required: ["dimension", "amount", "approver"],
      properties: {
        dimension: { type: "string" },
        amount: { type: "number" },
        approver: { type: "string" },
      },
    },
  },
];

export function getToolDef(name: string): ToolDef | undefined {
  return HAND_TOOLS.find((t) => t.name === name);
}
