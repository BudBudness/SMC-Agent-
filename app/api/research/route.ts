import {NextResponse} from "next/server";
import {gunzipSync} from "node:zlib";
import {getCloudflareContext} from "@opennextjs/cloudflare";
import {requireCloudflareAccess} from "@/lib/cloudflare-access";

export const dynamic = "force-dynamic";

type Resource = "runs" | "reports" | "hypotheses" | "evidence";
interface StoredRecord {
  id: string;
  resource: Resource;
  run_id: string | null;
  created_at: string;
  updated_at: string;
  payload_json: string;
}
interface Env {
  DB: D1Database;
  CF_ACCESS_TEAM_DOMAIN: string;
  CF_ACCESS_AUD: string;
  RESEARCH_ENGINE_URL: string;
  RESEARCH_ENGINE_TOKEN: string;
}

const BASE="https://github.com/BudBudness/SMC-Agent-/releases/download/research-data";
const allowedResources: Resource[]=["runs","reports","hypotheses","evidence"];

async function runtime() {
  const context=await getCloudflareContext({async:true});
  return {env:context.env as unknown as Env, db:(context.env as unknown as Env).DB};
}
async function authorized(req:Request,env:Env) {
  return requireCloudflareAccess(req,env.CF_ACCESS_TEAM_DOMAIN,env.CF_ACCESS_AUD);
}
async function insertRecord(db:D1Database,record:{id:string;resource:Resource;run_id?:string|null;payload:unknown;created_at?:string}) {
  const now=new Date().toISOString();
  await db.prepare(
    "INSERT INTO smc_records (id,resource,run_id,created_at,updated_at,payload_json) VALUES (?,?,?,?,?,?)"
  ).bind(record.id,record.resource,record.run_id??null,record.created_at??now,now,JSON.stringify(record.payload)).run();
}
async function listRecords(db:D1Database,resource:Resource) {
  const rows=await db.prepare(
    "SELECT payload_json FROM smc_records WHERE resource=? ORDER BY created_at DESC LIMIT 500"
  ).bind(resource).all<{payload_json:string}>();
  return (rows.results??[]).map(row=>JSON.parse(row.payload_json));
}
async function canonical() {
  const [a,b]=await Promise.all([
    fetch(BASE+"/EURUSD_research_report.json",{cache:"no-store"}),
    fetch(BASE+"/EURUSD_MTF_dashboard.json.gz",{cache:"no-store"})
  ]);
  if(!a.ok||!b.ok) throw Error("Canonical research release unavailable");
  return {report:await a.json(),mtf:JSON.parse(gunzipSync(Buffer.from(await b.arrayBuffer())).toString("utf8"))};
}
async function executeEngine(env:Env,parameters:Record<string,unknown>) {
  if(!env.RESEARCH_ENGINE_URL||!env.RESEARCH_ENGINE_TOKEN) throw new Error("Cloudflare research-engine container is not configured");
  const response=await fetch(env.RESEARCH_ENGINE_URL.replace(/\/$/,"")+"/run",{
    method:"POST",
    headers:{"Content-Type":"application/json","Authorization":"Bearer "+env.RESEARCH_ENGINE_TOKEN},
    cache:"no-store",
    body:JSON.stringify(parameters),
    signal:AbortSignal.timeout(240000)
  });
  const body=await response.json();
  if(!response.ok||body.status==="FAILED") throw Error(body.error||"Research engine failed");
  return body;
}
function normalizeEngine(engine:any) {
  const report=engine.report||{};
  const market=report.market_state||{};
  return {
    run_version:"2.0",engine_version:engine.engine_version,execution:engine.execution,
    instrument:engine.parameters?.instrument||report.symbol,dataset:engine.source||{},
    look_ahead_policy:engine.lineage?.lookahead_policy||"confirmed swing events expose right-side confirmation timestamps",
    mtf:market.timeframes||{},market_state:market,events:report.events||[],evidence:report.evidence||[],
    benchmarks:engine.benchmarks,replay:engine.replay||[],analogue_research:report.analogue_research||{},
    hypotheses:report.hypotheses||[],conclusion:report.conclusion,dataset_validation:engine.dataset_validation,
    mtf_validation:engine.mtf_validation,lineage:engine.lineage||[],parameters:engine.parameters
  };
}

export async function GET(req:Request) {
  try {
    const {env,db}=await runtime();
    if(!await authorized(req,env)) return NextResponse.json({error:"Unauthorized"},{status:401});
    const q=new URL(req.url).searchParams;
    const resource=q.get("resource");
    if(resource==="runs"||resource==="hypotheses"||resource==="evidence")
      return NextResponse.json(await listRecords(db,resource));
    const x=await canonical();
    return NextResponse.json({report:x.report,mtf:x.mtf,source:x.report.dataset||{}});
  } catch(e) {
    return NextResponse.json({error:e instanceof Error?e.message:"Research data unavailable"},{status:503});
  }
}

export async function POST(req:Request) {
  try {
    const {env,db}=await runtime();
    if(!await authorized(req,env)) return NextResponse.json({error:"Unauthorized"},{status:401});
    const body=await req.json() as Record<string,any>;
    if(body.action==="run") {
      const parameters={
        instrument:body.instrument||body.parameters?.instrument||"EURUSD",
        dataset_artifact:body.parameters?.dataset_artifact,
        start:body.parameters?.start||null,end:body.parameters?.end||null,now:body.parameters?.now||null,
        replay_bars:body.parameters?.replay_bars||2000,
        news_events:body.parameters?.news_events||[],historical_episodes:body.parameters?.historical_episodes||[]
      };
      const engine=await executeEngine(env,parameters);
      const result=normalizeEngine(engine);
      const runId=crypto.randomUUID();
      const completedAt=new Date().toISOString();
      const run={id:runId,instrument:result.instrument,dataset:result.dataset.artifact||"validated release",
        status:"COMPLETED",parameters,result,completed_at:completedAt,created_at:completedAt};
      await insertRecord(db,{id:"runs:"+runId,resource:"runs",payload:run,created_at:completedAt});
      await insertRecord(db,{id:"reports:"+runId,resource:"reports",run_id:runId,payload:{id:runId,run_id:runId,report:result,created_at:completedAt},created_at:completedAt});
      return NextResponse.json({run,result});
    }
    if(body.action==="hypothesis"||body.action==="evidence") {
      const resource:Resource=body.action==="hypothesis"?"hypotheses":"evidence";
      const id=String(body.data?.id||crypto.randomUUID());
      const record={...body.data,id,created_at:body.data?.created_at||new Date().toISOString()};
      await insertRecord(db,{id:resource+":"+id,resource,payload:record,created_at:record.created_at});
      return NextResponse.json(record);
    }
    if(body.action==="report") {
      const rows=await db.prepare("SELECT payload_json FROM smc_records WHERE resource='reports' AND run_id=? ORDER BY created_at DESC")
        .bind(String(body.run_id||"")).all<{payload_json:string}>();
      return NextResponse.json((rows.results??[]).map(row=>JSON.parse(row.payload_json)));
    }
    return NextResponse.json({error:"Unknown action"},{status:400});
  } catch(e) {
    return NextResponse.json({error:e instanceof Error?e.message:"Research operation failed"},{status:500});
  }
}
