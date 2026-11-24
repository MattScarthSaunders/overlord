import { config as loadEnv } from "dotenv";
import { resolve } from "node:path";

if (process.env.HAND_HOME) loadEnv({ path: resolve(process.env.HAND_HOME, ".env"), quiet: true });
loadEnv({ path: resolve(process.cwd(), "../../.env"), quiet: true });
loadEnv({ path: resolve(process.cwd(), ".env"), quiet: true });
