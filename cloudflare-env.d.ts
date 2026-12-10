/// <reference types="@cloudflare/workers-types" />
interface CloudflareEnv {
  DB: D1Database;
  CF_ACCESS_TEAM_DOMAIN: string;
  CF_ACCESS_AUD: string;
  RESEARCH_ENGINE_URL: string;
  RESEARCH_ENGINE_TOKEN: string;
}
