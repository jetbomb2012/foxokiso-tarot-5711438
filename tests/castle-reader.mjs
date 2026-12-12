import {readFile} from "node:fs/promises";
async function exercise(script) {
  const check = (ok, label) => { if (!ok) throw Error(label); };
  const results = [];
  for (const layout of ["desktop", "mobile"]) {
    class Node {
      constructor(tag, text="") {
        this.localName = tag; this.textContent = text; this.children = []; this.dataset = {};
        this.attrs = {}; this.events = {};
      }
      append(...children) { this.children.push(...children); }
      replaceChildren(...children) { this.children = children; }
      setAttribute(key, value) { this.attrs[key] = value; }
      hasAttribute(key) { return Object.hasOwn(this.attrs, key); }
      addEventListener(key, fn) { this.events[key] = fn; }
      attachShadow() { return this.shadowRoot = new Node("#shadow"); }
      $all(predicate) {
        return [this, ...this.children.flatMap(x => x.$all(predicate))].filter(predicate);
      }
      entireText() { return this.textContent + this.children.map(c=>c.entireText()).join(""); }
    }
    const mount = new Node("div"),win = new Node("window");
    mount.dataset.castleReader=layout; mount.setAttribute("data-castle-reader",layout);
    const document = {
      currentScript:{src:"https://28825252.top/assets/castle-reader.js"},
      createElement: tag=>new Node(tag), createTextNode: text=>new Node("#text", text),
      createDocumentFragment:()=>new Node("#fragment"),querySelectorAll:()=>[mount]
    };
    const rows=["C","G"].flatMap(g=>Array.from({length:12},(_,n)=>({id:g+String(n+1).padStart(2,"0"),title:"測試章節"})));
    let state="guest", grace=0, pending=null;
    const calls=[];
    function reply(code,payload,type="application/json") {
      return {status:code, ok:code>=200 && code<300,headers:{get:()=>type},
        json:async()=>payload,text:async()=>payload};
    }
    async function fetchApi(url,options) {
      calls.push({url,options});
      check(url.startsWith("https://identity.28825252.top/"), "unexpected origin");
      check(options.credentials==="include" && options.cache==="no-store", "request credentials/cache");
      const path=url.replace("https://identity.28825252.top","");
      if(path==="/auth/me") return state==="guest"?reply(401,{}):reply(200,{
        member_id:"test-member",can_read_all:state==="allowed",csrf_token:"test-csrf"});
      if(path==="/api/chapters") return reply(200,{chapters:rows});
      if(path==="/auth/logout") {
        check(options.method==="POST" && options.headers["X-CSRF-Token"]==="test-csrf","logout contract");
        state="guest"; return reply(204,null);
      }
      if(path.startsWith("/api/chapters/")) {
        if(grace) return await new Promise(r=>{ pending=r; });
        if(state==="pending") return reply(403,{});
        if(state==="guest") return reply(401,{});
        return reply(200,"# 章節正文\n\n正文示例 <script>test-only</script>","text/markdown; charset=utf-8");
      }
      throw Error(path);
    }
    const location={hash:"#G12",replace(){throw Error("Unexpected redirect");}};
    class LocalUrl {
      constructor(path, base) {
        base=typeof base==="string"?base:base.href;const dir=base.slice(0,base.lastIndexOf("/")+1);this.href=path==="."?dir:dir+path;
      }
    }
    const store={getItem:()=>null,removeItem(){},setItem(){}};
    const run=Function("document","window","fetch","URL","sessionStorage","location","history","BroadcastChannel",script);
    run(document,win,fetchApi,LocalUrl,store,location,{},class {postMessage() {}});
    const settle=async()=>{for(let n=0;n<20;n++)await Promise.resolve();};
    const nodes=(f)=>mount.shadowRoot.$all(f);
    const byText=t=>nodes(n=>n.textContent===t)[0];
    const note=()=>mount.shadowRoot.entireText();
    const recheck=async()=>{await win.events.pageshow({persisted:true});await settle();};
    await settle();
    check(note().includes("尚未登入") && nodes(n=>n.localName==="option").length===24,"guest and public directory");
    check(!calls.some(x=>/chapters\//.test(x.url)),"guest must not fetch body");
    const login=byText("使用 Google 登入");
    check(login.href.endsWith("return_to="+(layout==="mobile"?"mobile":"reader")),"login target");
    state="pending"; await recheck();
    check(note().includes("閱讀權待古堡核准") && !calls.some(x=>/chapters\//.test(x.url)),"pending member");
    state="allowed"; await byText("重新確認").events.click();await settle();
    check(calls.some(c=>c.url.endsWith("/api/chapters/G12")) && note().includes("正文示例"),"authorized access");
    check(nodes(n=>n.localName==="script").length===0,"raw HTML stays text");
    state="pending"; location.hash="#C03"; await win.events.hashchange();await settle();
    check(note().includes("閱讀權待古堡核准")&&!note().includes("正文示例"),"server 403 clears content");
    state="allowed";await recheck();
    grace=1;location.hash="#C01";await win.events.hashchange();await settle();
    await byText("登出").events.click();await settle();
    check(state==="guest" && note().includes("尚未登入"),"logout completes");
    pending(reply(200,"舊請求不應出現","text/markdown"));await settle();
    check(!note().includes("舊請求不應出現") && !note().includes("正文示例"),"logout clears in-flight chapter");
    state="allowed";grace=0;await recheck();
    state="guest";location.hash="#G01";await win.events.hashchange();await settle();
    check(note().includes("尚未登入") && !note().includes("正文示例"),"server 401 clears content");
    check(calls.every(c=>!c.url.includes(".md")),"no public fallback");
    results.push({layout, checks: ["guest catalogue 24", "approved return target", "pending", "approved chapter",
       "text-only HTML", "revocation 403", "logout CSRF", "late response discarded", "expiry 401", "no direct Markdown"]});
  }
  return results;
}
const path = new URL("../assets/castle-reader.js", import.meta.url);
console.log(JSON.stringify(await exercise(await readFile(path,"utf8")),null,2));
