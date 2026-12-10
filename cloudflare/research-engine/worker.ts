import {Container} from "@cloudflare/containers";

interface Env {
  RESEARCH_ENGINE: DurableObjectNamespace<ResearchEngine>;
  RESEARCH_ENGINE_TOKEN: string;
}

export class ResearchEngine extends Container {
  defaultPort=8000;
  sleepAfter="10m";
}

export default {
  async fetch(request:Request,env:Env):Promise<Response> {
    const url=new URL(request.url);
    if(url.pathname==="/health"&&request.method==="GET")
      return Response.json({ok:true,service:"henryz-research-engine-container"});
    if(url.pathname!=="/run"||request.method!=="POST")
      return Response.json({error:"Not found"},{status:404});
    const auth=request.headers.get("authorization")||"";
    if(!env.RESEARCH_ENGINE_TOKEN||auth!=="Bearer "+env.RESEARCH_ENGINE_TOKEN)
      return Response.json({error:"Unauthorized"},{status:401});
    const id=env.RESEARCH_ENGINE.idFromName("canonical-eurusd-engine");
    const stub=env.RESEARCH_ENGINE.get(id);
    return stub.fetch(new Request("http://container/run",{method:request.method,headers:request.headers,body:request.body}));
  }
};
