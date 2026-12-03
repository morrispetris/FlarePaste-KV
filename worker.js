// FlarePaste-KV — pastebin on Cloudflare Workers + KV only. No R2, no D1, no build step.
// Bind a KV namespace as PASTES. Optional secret: CREATE_TOKEN (if set, creating requires it).
// GUI: full web interface in this single file — editor with line numbers, drag & drop,
// expiry presets, recent pastes (browser-local), copy/raw/download, delete with token.
const MAX_BYTES = 2 * 1024 * 1024; // 2 MiB per paste (KV allows 25 MiB values; keep pastes small)
const ID_CHARS = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
function rid(n=6){const a=new Uint8Array(n);crypto.getRandomValues(a);return [...a].map(x=>ID_CHARS[x%ID_CHARS.length]).join("")}
function esc(s){return s.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
async function sha(s){const b=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s));return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("")}
const CSS = ":root{--bg:#f6f7f9;--card:#fff;--fg:#17202a;--mut:#66707a;--bd:#d8dde3;--acc:#f48120;--code:#0d1117;--codefg:#e6edf3}html[data-theme=dark]{--bg:#0d1117;--card:#161b22;--fg:#e6edf3;--mut:#8b949e;--bd:#30363d}*{box-sizing:border-box}body{font-family:system-ui,-apple-system,'Segoe UI',sans-serif;background:var(--bg);color:var(--fg);margin:0}header{display:flex;align-items:center;gap:12px;padding:12px 20px;background:var(--card);border-bottom:1px solid var(--bd)}header .logo{font-weight:800;font-size:20px}header .logo span{color:var(--acc)}header .tag{color:var(--mut);font-size:13px}header nav{margin-left:auto;display:flex;gap:8px}main{max-width:980px;margin:20px auto;padding:0 16px 40px}.card{background:var(--card);border:1px solid var(--bd);border-radius:12px;padding:16px;margin-bottom:16px}button,.btn{background:var(--acc);color:#fff;border:0;border-radius:8px;padding:9px 16px;font-size:14px;cursor:pointer;text-decoration:none;display:inline-block}button.ghost,.btn.ghost{background:transparent;color:var(--fg);border:1px solid var(--bd)}button.danger{background:#c0392b}button:disabled{opacity:.5}.editor{display:flex;border:1px solid var(--bd);border-radius:10px;overflow:hidden;background:var(--code)}#ln{padding:12px 8px;text-align:right;color:#6e7681;background:var(--code);font:13px/1.5 ui-monospace,Menlo,Consolas,monospace;white-space:pre;user-select:none;overflow:hidden;min-width:44px}textarea#content{flex:1;height:52vh;border:0;outline:0;resize:vertical;padding:12px;background:var(--code);color:var(--codefg);font:13px/1.5 ui-monospace,Menlo,Consolas,monospace;white-space:pre}.row{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:12px}label{font-size:13px;color:var(--mut)}select,input[type=text],input[type=password]{padding:8px 10px;border:1px solid var(--bd);border-radius:8px;background:var(--card);color:var(--fg);font-size:14px}.stat{color:var(--mut);font-size:13px;margin-left:auto}pre.code{background:var(--code);color:var(--codefg);padding:16px;border-radius:10px;overflow:auto;font:13px/1.5 ui-monospace,Menlo,Consolas,monospace}pre.code .l{display:flex}pre.code .n{color:#6e7681;text-align:right;min-width:40px;padding-right:14px;user-select:none;flex:none}pre.wrap{white-space:pre-wrap;word-break:break-word}.hide-n .n{display:none}.result{display:none}.result.show{display:block}.linkbox{display:flex;gap:8px}.linkbox input{flex:1}.recent div{display:flex;gap:10px;align-items:center;padding:7px 0;border-bottom:1px solid var(--bd);font-size:14px}.recent div:last-child{border:0}.recent a{color:var(--acc);text-decoration:none;font-family:ui-monospace,monospace}.recent .t{color:var(--mut);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1}.recent button{padding:4px 10px;font-size:12px}.drop{border:2px dashed var(--acc)!important}.err{color:#c0392b;font-size:14px;min-height:18px}code{background:var(--bg);padding:2px 6px;border-radius:5px;font-size:13px}.small{font-size:13px;color:var(--mut)}";
const HEAD = "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><title>FlarePaste</title><style>"+CSS+"</style><script>try{document.documentElement.dataset.theme=localStorage.getItem('fp-theme')||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light')}catch(e){}</script><header><div class=logo>Flare<span>Paste</span></div><div class=tag>Workers + KV only · no R2</div><nav><a class='btn ghost' href='/'>+ New paste</a><button class=ghost id=theme type=button>🌗 Theme</button></nav></header><script>document.getElementById('theme').onclick=function(){var t=document.documentElement.dataset.theme==='dark'?'light':'dark';document.documentElement.dataset.theme=t;try{localStorage.setItem('fp-theme',t)}catch(e){}};</script>";
const page=(body,status)=>new Response(HEAD+"<main>"+body+"</main>",{status:status||200,headers:{"content-type":"text/html;charset=utf-8"}});
function homePage(origin){ return page(
"<div class=card id=dropzone><div class=editor><div id=ln>1</div><textarea id=content placeholder='Paste text, code or a log here — or drag & drop a text file…' autofocus></textarea></div>"
+"<div class=row><label>Expires <select id=ttl><option value=0>Never</option><option value=600>10 minutes</option><option value=3600>1 hour</option><option value=86400>1 day</option><option value=604800>7 days</option><option value=2592000>30 days</option></select></label>"
+"<label>Custom ID <input type=text id=custom placeholder='optional' size=12></label>"
+"<label>Create token <input type=password id=token placeholder='only if required' size=14></label>"
+"<span class=stat id=stat>0 lines · 0 B</span></div>"
+"<div class=row><button id=create>Create paste</button><button class=ghost id=filebtn type=button>Open file…</button><input type=file id=file hidden><button class=ghost id=clear type=button>Clear</button></div>"
+"<div class=err id=err></div></div>"
+"<div class='card result' id=result><h3 style='margin-top:0'>✅ Paste created</h3><div class=linkbox><input type=text id=link readonly><button id=copy type=button>Copy link</button></div>"
+"<p class=small>Raw: <a id=rawlink href='#'></a></p><p class=small>Delete token (save it — it's the only way to delete this paste):</p><div class=linkbox><input type=text id=deltok readonly><button class=ghost id=copydel type=button>Copy</button><button class=danger id=delnow type=button>Delete now</button></div></div>"
+"<div class='card recent' id=recentcard style='display:none'><h3 style='margin-top:0'>Recent pastes in this browser</h3><div id=recent></div></div>"
+"<div class=card><h3 style='margin-top:0'>curl</h3><pre class=code>echo hello | curl --data-binary @- "+esc(origin)+"/\ncat file.txt | curl --data-binary @- "+esc(origin)+"/</pre></div>"
+"<script>"
+"var ta=document.getElementById('content'),ln=document.getElementById('ln'),stat=document.getElementById('stat'),err=document.getElementById('err');"
+"function upd(){var v=ta.value,n=v?v.split('\\n').length:1,s='';for(var i=1;i<=n;i++)s+=i+'\\n';ln.textContent=s;stat.textContent=n+' lines · '+new Blob([v]).size+' B';}"
+"ta.addEventListener('input',upd);ta.addEventListener('scroll',function(){ln.scrollTop=ta.scrollTop});"
+"ta.addEventListener('keydown',function(e){if(e.key==='Tab'){e.preventDefault();var s=ta.selectionStart;ta.setRangeText('  ',s,ta.selectionEnd,'end');upd();}});upd();"
+"function loadFile(f){if(!f)return;if(f.size>2097152){err.textContent='File too large (max 2 MiB)';return;}f.text().then(function(t){ta.value=t;upd();err.textContent='';});}"
+"var dz=document.getElementById('dropzone');['dragover','dragenter'].forEach(function(ev){dz.addEventListener(ev,function(e){e.preventDefault();dz.classList.add('drop')})});['dragleave','drop'].forEach(function(ev){dz.addEventListener(ev,function(e){e.preventDefault();dz.classList.remove('drop')})});"
+"dz.addEventListener('drop',function(e){loadFile(e.dataTransfer.files[0])});"
+"document.getElementById('filebtn').onclick=function(){document.getElementById('file').click()};document.getElementById('file').onchange=function(e){loadFile(e.target.files[0])};"
+"document.getElementById('clear').onclick=function(){ta.value='';upd();ta.focus()};"
+"function recent(){try{return JSON.parse(localStorage.getItem('fp-recent')||'[]')}catch(e){return[]}}"
+"function saveRecent(id,title){var r=recent().filter(function(x){return x.id!==id});r.unshift({id:id,t:title||id,at:Date.now()});r=r.slice(0,20);try{localStorage.setItem('fp-recent',JSON.stringify(r))}catch(e){}renderRecent();}"
+"function renderRecent(){var r=recent(),c=document.getElementById('recentcard'),box=document.getElementById('recent');if(!r.length){c.style.display='none';return;}c.style.display='';box.innerHTML='';r.forEach(function(x){var d=document.createElement('div');var a=document.createElement('a');a.href='/'+x.id;a.textContent=x.id;var s=document.createElement('span');s.className='t';s.textContent=x.t;var dt=document.createElement('span');dt.className='small';dt.textContent=new Date(x.at).toLocaleString();var b=document.createElement('button');b.className='ghost';b.textContent='Forget';b.onclick=function(){try{localStorage.setItem('fp-recent',JSON.stringify(recent().filter(function(y){return y.id!==x.id})))}catch(e){}renderRecent();};d.append(a,s,dt,b);box.appendChild(d);});}renderRecent();"
+"var created=null;"
+"document.getElementById('create').onclick=function(){err.textContent='';var body={content:ta.value,ttl_seconds:+document.getElementById('ttl').value,custom_id:document.getElementById('custom').value.trim()};if(!body.content){err.textContent='Paste is empty';return;}var h={'content-type':'application/json'};var tk=document.getElementById('token').value;if(tk)h['x-create-token']=tk;this.disabled=true;var btn=this;"
+"fetch('/api/create',{method:'POST',headers:h,body:JSON.stringify(body)}).then(function(r){return r.json().then(function(j){return{ok:r.ok,j:j}})}) .then(function(x){btn.disabled=false;if(!x.ok){err.textContent=x.j.error||'Create failed';return;}created=x.j;document.getElementById('link').value=x.j.url;var rl=document.getElementById('rawlink');rl.href=x.j.raw_url;rl.textContent=x.j.raw_url;document.getElementById('deltok').value=x.j.delete_token;document.getElementById('result').classList.add('show');saveRecent(x.j.id,ta.value.split('\\n')[0].slice(0,60));document.getElementById('result').scrollIntoView({behavior:'smooth'});}).catch(function(e){btn.disabled=false;err.textContent=String(e)});};"
+"function copy(id,btn){var el=document.getElementById(id);el.select();navigator.clipboard.writeText(el.value).then(function(){var o=btn.textContent;btn.textContent='Copied!';setTimeout(function(){btn.textContent=o},1200)});}"
+"document.getElementById('copy').onclick=function(){copy('link',this)};document.getElementById('copydel').onclick=function(){copy('deltok',this)};"
+"document.getElementById('delnow').onclick=function(){if(!created||!confirm('Delete this paste now?'))return;fetch('/api/'+created.id,{method:'DELETE',headers:{'x-delete-token':created.delete_token}}).then(function(r){if(r.ok){document.getElementById('result').classList.remove('show');try{localStorage.setItem('fp-recent',JSON.stringify(recent().filter(function(y){return y.id!==created.id})))}catch(e){}renderRecent();err.textContent='';alert('Deleted');}else alert('Delete failed');});};"
+"</script>"); }
function viewPage(id,content,origin){ const lines=content.split("\n"); const numbered=lines.map((l,i)=>"<span class=l><span class=n>"+(i+1)+"</span><span>"+esc(l)+"</span></span>").join("");
 return page("<div class=card><div class=row style='margin-top:0'><strong style='font-family:ui-monospace,monospace'>/"+esc(id)+"</strong><span class=stat>"+lines.length+" lines · "+new TextEncoder().encode(content).length+" B</span></div>"
 +"<div class=row><button id=copy type=button>Copy</button><a class='btn ghost' href='/raw/"+esc(id)+"'>Raw</a><a class='btn ghost' id=dl href='#'>Download .txt</a><button class=ghost id=wrap type=button>Wrap: off</button><button class=ghost id=nums type=button>Line numbers: on</button></div>"
 +"<pre class=code id=code>"+numbered+"</pre>"
 +"<div class=row><label>Delete token <input type=password id=deltok size=22></label><button class=danger id=del type=button>Delete this paste</button><span class=err id=err></span></div></div>"
 +"<script>var raw=null;function getRaw(){if(raw!==null)return Promise.resolve(raw);return fetch('/raw/"+esc(id)+"').then(function(r){return r.text()}).then(function(t){raw=t;return t});}"
 +"document.getElementById('copy').onclick=function(b){getRaw().then(function(t){navigator.clipboard.writeText(t);b.target.textContent='Copied!';setTimeout(function(){b.target.textContent='Copy'},1200)});};"
 +"document.getElementById('dl').onclick=function(e){e.preventDefault();getRaw().then(function(t){var a=document.createElement('a');a.href=URL.createObjectURL(new Blob([t],{type:'text/plain'}));a.download='"+esc(id)+".txt';a.click();});};"
 +"var w=false;document.getElementById('wrap').onclick=function(){w=!w;document.getElementById('code').classList.toggle('wrap',w);this.textContent='Wrap: '+(w?'on':'off');};"
 +"document.getElementById('nums').onclick=function(){var c=document.getElementById('code');c.classList.toggle('hide-n');this.textContent='Line numbers: '+(c.classList.contains('hide-n')?'off':'on');};"
 +"document.getElementById('del').onclick=function(){var tk=document.getElementById('deltok').value;if(!tk){document.getElementById('err').textContent='Enter the delete token';return;}if(!confirm('Delete this paste?'))return;fetch('/api/"+esc(id)+"',{method:'DELETE',headers:{'x-delete-token':tk}}).then(function(r){if(r.ok)location.href='/';else document.getElementById('err').textContent='Bad delete token';});};"
 +"</script>"); }
export default { async fetch(req, env){
  if(!env.PASTES) return new Response("KV binding PASTES is not configured",{status:500});
  const url=new URL(req.url), path=url.pathname;
  if((req.method==="POST"||req.method==="PUT") && (path==="/"||path==="/api/create"||req.method==="PUT")){
    if(env.CREATE_TOKEN && req.headers.get("x-create-token")!==env.CREATE_TOKEN){
      if((req.headers.get("content-type")||"").includes("application/json")) return Response.json({error:"Unauthorized: missing X-Create-Token"},{status:401});
      return new Response("Unauthorized: missing X-Create-Token",{status:401}); }
    let content="", ttl=0, custom="";
    const ct=req.headers.get("content-type")||"";
    const isJson=ct.includes("application/json");
    if(isJson){const j=await req.json().catch(()=>({}));content=j.content||"";ttl=+j.ttl_seconds||0;custom=j.custom_id||"";}
    else if(ct.includes("form")){const f=await req.formData();content=f.get("content")||"";ttl=+f.get("ttl_seconds")||0;custom=f.get("custom_id")||"";}
    else content=await req.text();
    if(req.method==="PUT" && path!=="/" && path!=="/api/create") custom=decodeURIComponent(path.slice(1));
    const fail=(msg,st)=> isJson ? Response.json({error:msg},{status:st}) : new Response(msg,{status:st});
    if(!content) return fail("Empty paste",400);
    if(new TextEncoder().encode(content).length>MAX_BYTES) return fail("Paste too large (max 2 MiB)",413);
    const id=custom||rid(6);
    if(!/^[A-Za-z0-9._-]{3,64}$/.test(id)) return fail("Invalid id",400);
    if(await env.PASTES.get(id)) return fail("ID already exists",409);
    const del=rid(20), opts={metadata:{created:Date.now(),delete_hash:await sha(del)}};
    if(ttl>=60) opts.expirationTtl=Math.min(ttl,31536000);
    await env.PASTES.put(id,content,opts);
    const link=url.origin+"/"+id;
    if(isJson) return Response.json({id:id,url:link,raw_url:url.origin+"/raw/"+id,delete_token:del},{headers:{"x-delete-token":del}});
    const isBrowser=(req.headers.get("accept")||"").includes("text/html") && ct.includes("form");
    if(isBrowser) return page("<div class=card><h3 style='margin-top:0'>✅ Paste created</h3><p><a href='/"+esc(id)+"'>"+esc(link)+"</a></p><p class=small>Raw: <a href='/raw/"+esc(id)+"'>"+esc(url.origin)+"/raw/"+esc(id)+"</a></p><p class=small>Delete token (keep it): <code>"+del+"</code></p></div>");
    return new Response(link+"\n",{headers:{"content-type":"text/plain","x-delete-token":del}});
  }
  if(req.method==="DELETE" && path.startsWith("/api/")){
    const id=decodeURIComponent(path.slice(5)), rec=await env.PASTES.getWithMetadata(id);
    if(!rec.value) return new Response("Not found",{status:404});
    if(!rec.metadata || await sha(req.headers.get("x-delete-token")||"")!==rec.metadata.delete_hash) return new Response("Bad delete token",{status:403});
    await env.PASTES.delete(id); return new Response("Deleted\n");
  }
  if(req.method==="GET" && path.startsWith("/raw/")){
    const v=await env.PASTES.get(decodeURIComponent(path.slice(5))); if(v===null) return page("<div class=card>Not found</div>",404);
    return new Response(v,{headers:{"content-type":"text/plain;charset=utf-8"}});
  }
  if(req.method==="GET" && path==="/favicon.ico") return new Response(null,{status:204});
  if(req.method==="GET" && path.length>1){
    const id=decodeURIComponent(path.slice(1)); const v=await env.PASTES.get(id); if(v===null) return page("<div class=card><h3 style='margin-top:0'>Not found</h3><p class=small>This paste doesn't exist (or it expired).</p></div>",404);
    return viewPage(id,v,url.origin);
  }
  return homePage(url.origin);
}};
