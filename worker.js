// FlarePaste-KV — pastebin on Cloudflare Workers + KV only. No R2, no D1, no build step.
// Bind a KV namespace as PASTES. Optional secret: CREATE_TOKEN (if set, creating requires it).
const MAX_BYTES = 2 * 1024 * 1024; // 2 MiB per paste (KV allows 25 MiB values; keep pastes small)
const ID_CHARS = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
function rid(n=6){const a=new Uint8Array(n);crypto.getRandomValues(a);return [...a].map(x=>ID_CHARS[x%ID_CHARS.length]).join("")}
function esc(s){return s.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
async function sha(s){const b=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s));return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("")}
const page=(body)=>new Response(`<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>FlarePaste</title><style>body{font-family:system-ui;max-width:860px;margin:24px auto;padding:0 16px}textarea{width:100%;height:55vh}pre{white-space:pre-wrap;word-break:break-word;background:#111;color:#eee;padding:16px;border-radius:8px}button,a.btn{padding:8px 14px}</style>${body}`,{headers:{"content-type":"text/html;charset=utf-8"}});
export default { async fetch(req, env){
  if(!env.PASTES) return new Response("KV binding PASTES is not configured",{status:500});
  const url=new URL(req.url), path=url.pathname;
  // create: API, form, raw body, and curl -T -
  if((req.method==="POST"||req.method==="PUT") && (path==="/"||path==="/api/create")){
    if(env.CREATE_TOKEN && req.headers.get("x-create-token")!==env.CREATE_TOKEN) return new Response("Unauthorized: missing X-Create-Token",{status:401});
    let content="", ttl=0, custom="";
    const ct=req.headers.get("content-type")||"";
    if(ct.includes("application/json")){const j=await req.json().catch(()=>({}));content=j.content||"";ttl=+j.ttl_seconds||0;custom=j.custom_id||"";}
    else if(ct.includes("form")){const f=await req.formData();content=f.get("content")||"";ttl=+f.get("ttl_seconds")||0;custom=f.get("custom_id")||"";}
    else content=await req.text();
    if(req.method==="PUT" && path!=="/") custom=decodeURIComponent(path.slice(1));
    if(!content) return new Response("Empty paste",{status:400});
    if(new TextEncoder().encode(content).length>MAX_BYTES) return new Response("Paste too large (max 2 MiB)",{status:413});
    const id=custom||rid(6);
    if(!/^[A-Za-z0-9._-]{3,64}$/.test(id)) return new Response("Invalid id",{status:400});
    if(await env.PASTES.get(id)) return new Response("ID already exists",{status:409});
    const del=rid(20), opts={metadata:{created:Date.now(),delete_hash:await sha(del)}};
    if(ttl>=60) opts.expirationTtl=Math.min(ttl,31536000);
    await env.PASTES.put(id,content,opts);
    const link=`${url.origin}/${id}`;
    const isBrowser=(req.headers.get("accept")||"").includes("text/html") && ct.includes("form");
    if(isBrowser) return page(`<h1>Created</h1><p><a href="/${esc(id)}">${esc(link)}</a></p><p>Raw: <a href="/raw/${esc(id)}">${esc(url.origin)}/raw/${esc(id)}</a></p><p>Delete token (keep it): <code>${del}</code></p>`);
    return new Response(link+"\n",{headers:{"content-type":"text/plain","x-delete-token":del}});
  }
  if(req.method==="DELETE" && path.startsWith("/api/")){
    const id=decodeURIComponent(path.slice(5)), rec=await env.PASTES.getWithMetadata(id);
    if(!rec.value) return new Response("Not found",{status:404});
    if(!rec.metadata || await sha(req.headers.get("x-delete-token")||"")!==rec.metadata.delete_hash) return new Response("Bad delete token",{status:403});
    await env.PASTES.delete(id); return new Response("Deleted\n");
  }
  if(req.method==="GET" && path.startsWith("/raw/")){
    const v=await env.PASTES.get(decodeURIComponent(path.slice(5))); if(v===null) return new Response("Not found",{status:404});
    return new Response(v,{headers:{"content-type":"text/plain;charset=utf-8"}});
  }
  if(req.method==="GET" && path.length>1){
    const id=decodeURIComponent(path.slice(1)); const v=await env.PASTES.get(id); if(v===null) return new Response("Not found",{status:404});
    return page(`<p><a href="/">← New paste</a> &nbsp; <a href="/raw/${esc(id)}">Raw</a></p><pre>${esc(v)}</pre>`);
  }
  return page(`<h1>FlarePaste</h1><p>Worker + KV only — no R2, no payment method needed to activate R2.</p><form method=post action=/><textarea name=content placeholder="Paste text / code / log here" required></textarea><p><label>Expire after (seconds, 0 = never, min 60): <input name=ttl_seconds type=number value=0 min=0></label> <label>Custom ID (optional): <input name=custom_id></label></p><button>Create paste</button></form><h3>curl</h3><pre>echo hello | curl --data-binary @- ${esc(url.origin)}/
cat file.txt | curl --data-binary @- ${esc(url.origin)}/</pre>`);
}};
