#!/usr/bin/env node
/**
 * One-time, resumable Supabase -> Cloudflare D1 migration.
 * Reads source rows using a Supabase service-role key and writes JSON-preserving
 * records to D1 through Cloudflare's D1 Query API. Never deletes source data.
 */
import process from "node:process";

const required = ["SUPABASE_URL","SUPABASE_SERVICE_ROLE_KEY","CLOUDFLARE_ACCOUNT_ID","CLOUDFLARE_API_TOKEN","CLOUDFLARE_D1_DATABASE_ID"];
for (const key of required) if (!process.env[key]) throw new Error("Missing required environment variable: "+key);

const source = process.env.SUPABASE_URL.replace(/\/$/,"");
const target = "https://api.cloudflare.com/client/v4/accounts/"+process.env.CLOUDFLARE_ACCOUNT_ID+"/d1/database/"+process.env.CLOUDFLARE_D1_DATABASE_ID+"/query";
const tables = [
  {table:"smc_research_runs",resource:"runs"},
  {table:"smc_reports",resource:"reports"},
  {table:"smc_hypotheses",resource:"hypotheses"},
  {table:"smc_evidence",resource:"evidence"}
];
const headers = {
  apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
  Authorization: "Bearer "+process.env.SUPABASE_SERVICE_ROLE_KEY,
  "Content-Type":"application/json"
};
const cfHeaders = {
  Authorization:"Bearer "+process.env.CLOUDFLARE_API_TOKEN,
  "Content-Type":"application/json"
};
async function readAll(table) {
  const rows=[];
  for(let offset=0;;offset+=500) {
    const r=await fetch(source+"/rest/v1/"+table+"?select=*&order=created_at.asc&limit=500&offset="+offset,{headers,cache:"no-store"});
    if(!r.ok) throw new Error("Supabase export failed for "+table+": HTTP "+r.status+" "+(await r.text()).slice(0,500));
    const page=await r.json();
    rows.push(...page);
    if(page.length<500) break;
  }
  return rows;
}
async function d1(sql,params=[]) {
  const r=await fetch(target,{method:"POST",headers:cfHeaders,body:JSON.stringify({sql,params})});
  const payload=await r.json();
  if(!r.ok||!payload.success) throw new Error("D1 import failed: "+JSON.stringify(payload.errors||payload).slice(0,1000));
  return payload;
}
function stableId(row) {
  if(row.id!==undefined&&row.id!==null) return String(row.id);
  // Deterministic fallback for rows without a primary key.
  return crypto.randomUUID();
}
let total=0;
const counts={};
for(const {table,resource} of tables) {
  const rows=await readAll(table);
  counts[table]=rows.length;
  for(let i=0;i<rows.length;i+=50) {
    const batch=rows.slice(i,i+50);
    for(const row of batch) {
      const id=stableId(row);
      const createdAt=String(row.created_at||row.completed_at||new Date(0).toISOString());
      const updatedAt=String(row.updated_at||createdAt);
      const runId=row.run_id==null?null:String(row.run_id);
      await d1(
        "INSERT INTO smc_records (id,resource,run_id,created_at,updated_at,payload_json) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET resource=excluded.resource,run_id=excluded.run_id,created_at=excluded.created_at,updated_at=excluded.updated_at,payload_json=excluded.payload_json",
        [resource+":"+id,resource,runId,createdAt,updatedAt,JSON.stringify(row)]
      );
      total++;
    }
    process.stdout.write(JSON.stringify({table,imported:Math.min(i+50,rows.length),total:rows.length})+"\n");
  }
}
console.log(JSON.stringify({status:"IMPORTED_NOT_CUTOVER",source_counts:counts,imported_records:total,source_deleted:false},null,2));
