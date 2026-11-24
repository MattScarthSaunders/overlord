/** Tool flags enforced by the Hexi MCP aggregator. */
export type ToolFlag = "money" | "irreversible" | "metered";

export interface ToolDef {
  /** Namespaced name, e.g. a3.run_workflow */
  name: string;
  description: string;
  flags: ToolFlag[];
  /** JSON Schema-ish input shape for stubs */
  inputSchema: Record<string, unknown>;
}

/** v1 tool catalogue from the spec. */
export const HAND_TOOLS: ToolDef[] = [
  // A3
  {
    name: "a3.list_projects",
    description: "List A3 projects the person is a member of",
    flags: [],
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "a3.run_status",
    description: "Get run status, error rates and latency for a pipeline or workflow",
    flags: [],
    inputSchema: {
      type: "object",
      properties: { project_id: { type: "string" }, workflow_id: { type: "string" } },
    },
  },
  {
    name: "a3.run_workflow",
    description: "Start an A3 workflow run",
    flags: ["metered"],
    inputSchema: {
      type: "object",
      required: ["workflow_id"],
      properties: {
        workflow_id: { type: "string" },
        browser_minutes_estimate: { type: "number" },
      },
    },
  },
  {
    name: "a3.rerun_failures",
    description: "Re-queue failed runs for a workflow",
    flags: ["metered"],
    inputSchema: {
      type: "object",
      required: ["workflow_id"],
      properties: {
        workflow_id: { type: "string" },
        limit: { type: "number" },
        browser_minutes_estimate: { type: "number" },
      },
    },
  },
  {
    name: "a3.scaffold_workflow",
    description: "Open a draft A3 project and scaffold a workflow via the A3 agent",
    flags: [],
    inputSchema: {
      type: "object",
      required: ["brief"],
      properties: { brief: { type: "string" }, project_name: { type: "string" } },
    },
  },
  {
    name: "a3.get_trace",
    description: "Fetch the full A3 trace for a run",
    flags: [],
    inputSchema: {
      type: "object",
      required: ["run_id"],
      properties: { run_id: { type: "string" } },
    },
  },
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
  // Hotel Universe
  {
    name: "hotel.search_hotels",
    description: "Search hotels near a place within a budget",
    flags: [],
    inputSchema: {
      type: "object",
      required: ["near", "check_in"],
      properties: {
        near: { type: "string" },
        check_in: { type: "string" },
        check_out: { type: "string" },
        max_gbp: { type: "number" },
      },
    },
  },
  {
    name: "hotel.hotel_details",
    description: "Hotel details by id",
    flags: [],
    inputSchema: {
      type: "object",
      required: ["hotel_id"],
      properties: { hotel_id: { type: "string" } },
    },
  },
  {
    name: "hotel.nearby_poi",
    description: "Points of interest near a location",
    flags: [],
    inputSchema: {
      type: "object",
      required: ["near"],
      properties: { near: { type: "string" }, kind: { type: "string" } },
    },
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
  // Wiki (UBIO internal — shared service MCP)
  {
    name: "wiki.search",
    description: "Search the UBIO internal wiki for pages about company topics",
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
    description: "Read a UBIO wiki page by path",
    flags: [],
    inputSchema: {
      type: "object",
      required: ["path"],
      properties: { path: { type: "string" } },
    },
  },
  {
    name: "wiki.today",
    description: "What's going on at UBIO today: the latest daily update the wiki posted to #general",
    flags: [],
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "wiki.edit",
    description: "Replace a UBIO wiki page and commit to GitHub",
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
  // Hexi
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
