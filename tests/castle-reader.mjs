import {readFile} from "node:fs/promises";
async function exercise(script, only) {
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
    let state = "guest", channel;
    const calls = [], allPaths = [], overrides = [], signals = [], sent = [], checks = [];
    function deferred() {
      let resolve;
      const promise = new Promise(done => { resolve = done; });
      return {promise, resolve};
    }
    function reply(status, payload, type="application/json") {
      return {status, ok: status >= 200 && status < 300, headers:{get:()=>type},
        json: async()=>payload, text: async()=>payload};
    }
    function once(path, handler) { overrides.push({path, handler}); }
    const timeoutSignal = {
      timeout(ms) {
        check(ms === 15000, "expected request deadline");
        const signal = {addEventListener(event, fn) { this[event] = fn; }};
        signals.push(signal);
        return signal;
      }
    };
    async function fetchApi(url, options) {
      const origin = "https://identity.28825252.top";
      check(url.startsWith(origin + "/"), "unexpected origin");
      check(options.credentials === "include" && options.cache === "no-store", "credential/cache policy");
      const path = url.slice(origin.length);
      calls.push(path);
      allPaths.push(path);
      const index = overrides.findIndex(item => item.path === path);
      if (index >= 0) return overrides.splice(index, 1)[0].handler(options);
      if (path === "/auth/me") return state === "guest" ? reply(401,{}) : reply(200,{
        member_id:"fixture-member", can_read_all:state==="approved", csrf_token:"fixture-csrf"
      });
      if (path === "/api/chapters") return reply(200, {chapters:rows});
      if (path === "/auth/logout") {
        check(options.method === "POST" && options.headers["X-CSRF-Token"] === "fixture-csrf", "logout CSRF");
        state = "guest"; return reply(204,null);
      }
      if (/^\/api\/chapters\/[CG]\d{2}$/.test(path)) {
        if (state === "guest") return reply(401,{});
        if (state === "pending") return reply(403,{});
        return reply(200,"正文示例 <script>fixture-only</script>","text/markdown; charset=utf-8");
      }
      throw Error("unexpected path " + path);
    }
    const location = {hash:"#G12",replace(){throw Error("unexpected redirect");}};
    class LocalUrl {
      constructor(path, base) {
        base = typeof base === "string" ? base : base.href;
        const dir = base.slice(0,base.lastIndexOf("/")+1);
        this.href = path === "." ? dir : dir+path;
      }
    }
    class Channel {
      constructor() { channel = this; }
      postMessage(message) { sent.push(message); }
    }
    const storage = {getItem:()=>null,removeItem(){},setItem(){}};
    const run = Function("document","window","fetch","URL","sessionStorage","location","history","BroadcastChannel","AbortSignal",script);
    run(document,win,fetchApi,LocalUrl,storage,location,{},Channel,timeoutSignal);
    const settle = async()=>{ for(let n=0;n<30;n++) await Promise.resolve(); };
    const nodes = predicate=>mount.shadowRoot.$all(predicate);
    const byText = text=>nodes(node=>node.textContent===text)[0];
    const note = ()=>mount.shadowRoot.entireText();
    const noBody = ()=>!note().includes("正文示例") && !note().includes("過期內容");
    const options = ()=>nodes(node=>node.localName==="option").length;
    async function recheck(next) {
      state = next;
      await win.events.pageshow({persisted:true});
      await settle();
    }
    async function navigate(id) {
      location.hash = "#" + id;
      win.events.hashchange();
      await settle();
    }
    async function scenario(name, fn) {
      if (!only || only === name) { await fn(); checks.push(name); }
    }
    await settle();

    await scenario("guest catalogue policy", async()=>{
      check(calls.length===1 && calls[0]==="/auth/me", "guest issued a catalogue or chapter request");
      check(options()===0 && noBody(), "guest saw catalogue or body");
      check(byText("使用 Google 登入").href.endsWith("return_to="+(layout==="mobile"?"mobile":"reader")), "login return target");
    });
    await scenario("pending catalogue policy", async()=>{
      calls.length = 0;
      await recheck("pending");
      check(calls.join()==="/auth/me" && note().includes("待古堡核准") && options()===0 && noBody(), "pending reader access");
    });
    await scenario("approved chapter", async()=>{
      calls.length = 0;
      await recheck("approved");
      check(calls.join()==="/auth/me,/api/chapters,/api/chapters/G12", "request order");
      check(options()===24 && note().includes("正文示例") && nodes(n=>n.localName==="script").length===0, "invalid rendering");
    });
    await scenario("out-of-order 403 invalidates newer 200", async()=>{
      await recheck("approved");
      const denial=deferred(), late=deferred();
      once("/api/chapters/C01", ()=>denial.promise);
      await navigate("C01");
      once("/api/chapters/G03", ()=>late.promise);
      await navigate("G03");
      denial.resolve(reply(403,{})); await settle();
      late.resolve(reply(200,"過期內容","text/markdown")); await settle();
      check(note().includes("待古堡核准") && noBody() && options()===0, "older denial ignored; late 200 rendered");
      check(sent.includes("entitlement-revoked"), "revocation was not broadcast");
    });
    await scenario("late body after identity refresh", async()=>{
      await recheck("approved");
      const body=deferred();
      once("/api/chapters/C03", ()=>({...reply(200,null,"text/markdown"),text:()=>body.promise}));
      await navigate("C03");
      await recheck("pending");
      body.resolve("過期內容"); await settle();
      check(noBody() && options()===0 && note().includes("待古堡核准"), "refresh race");
    });
    await scenario("late catalogue after logout", async()=>{
      const catalog=deferred();
      once("/api/chapters", ()=>({...reply(200,null),json:()=>catalog.promise}));
      await recheck("approved");
      await byText("登出").events.click();
      calls.length=0;
      catalog.resolve({chapters:rows}); await settle();
      check(options()===0 && noBody() && calls.length===0 && note().includes("尚未登入"), "catalogue restored after logout");
    });
    for (const [status,label] of [[401,"尚未登入"],[403,"待古堡核准"]]) {
      await scenario("catalogue "+status, async()=>{
        once("/api/chapters",()=>reply(status,{}));
        await recheck("approved");
        check(note().includes(label) && options()===0 && noBody(),"catalogue denial");
      });
      await scenario("chapter "+status, async()=>{
        await recheck("approved");
        once("/api/chapters/C06",()=>reply(status,{}));
        await navigate("C06");
        check(note().includes(label) && options()===0 && noBody(),"chapter denial");
      });
    }
    await scenario("unexpected MIME type", async()=>{
      await recheck("approved");
      once("/api/chapters/C07",()=>reply(200,"過期內容","text/markdown-other"));
      await navigate("C07");
      check(noBody() && note().includes("章節暫時無法載入"),"unexpected MIME accepted");
    });
    await scenario("chapter network failure", async()=>{
      await recheck("approved");
      once("/api/chapters/C08",()=>Promise.reject(Error("fixture offline")));
      await navigate("C08");
      check(noBody() && !!byText("重試章節"),"chapter network failure");
    });
    await scenario("request deadline", async()=>{
      await recheck("approved");
      once("/api/chapters/C09",({signal})=>new Promise((_,reject)=>signal.addEventListener("abort",()=>reject(Error("fixture timeout")))));
      await navigate("C09");
      signals.at(-1).abort(); await settle();
      check(noBody() && !!byText("重試章節"),"timeout did not close reader");
    });
    await scenario("logout unconfirmed", async()=>{
      await recheck("approved");
      once("/auth/logout",()=>Promise.reject(Error("fixture offline")));
      const before=sent.length;
      await byText("登出").events.click(); await settle();
      check(noBody() && options()===0 && state==="approved" && sent.length===before && note().includes("尚未確認登出"),"failed logout treated as revoked");
    });
    for (const [message,label] of [["logout","尚未登入"],["entitlement-revoked","待古堡核准"]]) {
      await scenario("cross-tab "+message+" during body read", async()=>{
        await recheck("approved");
        const body=deferred();
        once("/api/chapters/C11",()=>({...reply(200,null,"text/markdown"),text:()=>body.promise}));
        await navigate("C11");
        channel.onmessage({data:message});
        body.resolve("過期內容"); await settle();
        check(noBody() && options()===0 && note().includes(label),"cross-tab race");
      });
    }
    await scenario("local logout during chapter request", async()=>{
      await recheck("approved");
      const late=deferred();
      once("/api/chapters/C12",()=>late.promise);
      await navigate("C12");
      await byText("登出").events.click();
      late.resolve(reply(200,"過期內容","text/markdown")); await settle();
      check(sent.at(-1)==="logout" && noBody() && note().includes("尚未登入"),"local logout race");
    });
    await scenario("no public Markdown fallback", async()=>{
      check(!allPaths.some(path=>path.includes(".md")), "public Markdown request");
    });
    results.push({layout,checks});
  }
  return results;
}
const path = new URL("../assets/castle-reader.js", import.meta.url);
console.log(JSON.stringify(await exercise(await readFile(path,"utf8")),null,2));
