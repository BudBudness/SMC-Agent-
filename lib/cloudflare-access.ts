import {createRemoteJWKSet,jwtVerify} from "jose";

const jwksCache=new Map<string,ReturnType<typeof createRemoteJWKSet>>();
export async function requireCloudflareAccess(request:Request,teamDomain:string,audience:string):Promise<boolean>{
  if(process.env.NODE_ENV==="development" && !teamDomain && !audience) return true;
  if(!teamDomain||!audience) return false;
  const token=request.headers.get("Cf-Access-Jwt-Assertion");
  if(!token) return false;
  const issuer=teamDomain.startsWith("https://")?teamDomain:"https://"+teamDomain;
  let jwks=jwksCache.get(issuer);
  if(!jwks){jwks=createRemoteJWKSet(new URL(issuer.replace(/\/$/,"")+"/cdn-cgi/access/certs"));jwksCache.set(issuer,jwks);}
  try{await jwtVerify(token,jwks,{issuer,audience});return true;}catch{return false;}
}
