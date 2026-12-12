/* Castle Identity ebook reader and account controls. No browser token storage. */
(() => {
  "use strict";
  const identity = "https://identity.28825252.top";
  const ids = new Set(["C", "G"].flatMap(group =>
    Array.from({length: 12}, (_, n) => group + String(n + 1).padStart(2, "0"))));
  const assetBase = new URL(".", document.currentScript.src);
  const memberText = {
    loading: "正在確認會員狀態…", guest: "尚未登入",
    pending: "已登入，閱讀權待古堡核准", approved: "古堡會員 · 已開放全 24 章",
    unavailable: "暫時無法確認會員狀態"
  };

  function el(tag, text, cls) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  }
  function action(text, handler) {
    const button = el("button", text, "action");
    button.type = "button";
    button.addEventListener("click", handler);
    return button;
  }
  function api(path, options = {}) {
    return fetch(identity + path, {
      ...options, credentials: "include", cache: "no-store",
      referrerPolicy: "no-referrer", redirect: "error"
    });
  }
  function chapterFromHash() {
    const id = location.hash.slice(1);
    return ids.has(id) ? id : "C01";
  }
  // Construct only elements owned by the renderer. Untrusted HTML, image URLs
  // and link destinations remain text. Markdown never creates executable nodes.
  function markdown(source) {
    const fragment = document.createDocumentFragment();
    let paragraph = [], list = null, code = null;
    function inline(node, value) {
      for (const token of value.split(/(\*\*[^*\n]+\*\*|\x60[^\x60\n]+\x60)/g)) {
        if (token.startsWith("**") && token.endsWith("**") && token.length > 4)
          node.append(el("strong", token.slice(2, -2)));
        else if (token.startsWith("\x60") && token.endsWith("\x60") && token.length > 2)
          node.append(el("code", token.slice(1, -1)));
        else node.append(document.createTextNode(token));
      }
    }
    function flush() {
      if (paragraph.length) {
        const p = el("p");
        inline(p, paragraph.join("\n"));
        fragment.append(p);
        paragraph = [];
      }
      list = null;
    }
    for (const line of source.replace(/\r\n?/g, "\n").split("\n")) {
      if (/^\s*\x60\x60\x60/.test(line)) {
        flush();
        if (code) { fragment.append(el("pre", code.join("\n"))); code = null; }
        else code = [];
      } else if (code) code.push(line);
      else if (!line.trim()) flush();
      else if (/^#{1,6}\s+/.test(line)) {
        flush();
        const match = /^(#{1,6})\s+(.*)$/.exec(line);
        const heading = el("h" + Math.max(2, match[1].length));
        inline(heading, match[2]);
        fragment.append(heading);
      } else if (/^(?:---+|\*\*\*+)$/.test(line.trim())) {
        flush(); fragment.append(el("hr"));
      } else if (/^>\s?/.test(line)) {
        flush();
        const quote = el("blockquote"); inline(quote, line.replace(/^>\s?/, "")); fragment.append(quote);
      } else {
        const item = /^\s*(?:(\d+)[.)]|[-*+])\s+(.*)$/.exec(line);
        if (item) {
          const tag = item[1] ? "ol" : "ul";
          if (!list || list.localName !== tag) {
            flush(); list = el(tag);
            if (item[1]) list.start = Number(item[1]);
            fragment.append(list);
          }
          const li = el("li"); inline(li, item[2]); list.append(li);
        } else { list = null; paragraph.push(line); }
      }
    }
    flush();
    if (code) fragment.append(el("pre", code.join("\n")));
    return fragment;
  }

  function mount(host) {
    const reader = host.hasAttribute("data-castle-reader");
    const mobile = host.dataset.castleReader === "mobile";
    const root = host.attachShadow({mode: "open"});
    const style = el("link");
    style.rel = "stylesheet"; style.href = new URL("castle-reader.css", assetBase).href;
    root.append(style);
    const shell = el("section", undefined, reader ? "reader" : "account");
    root.append(shell);
    const header = el("header");
    if (reader) {
      const home = el("a", "返回電子書首頁", "back");
      home.href = "/";
      header.append(home, el("h1", "古堡電子書"));
    }
    const status = el("span", memberText.loading);
    status.setAttribute("role", "status");
    const bar = el("div", undefined, "account-bar");
    const actions = el("div", undefined, "actions");
    bar.append(status, actions); header.append(bar); shell.append(header);
    const layout = el("div", undefined, mobile ? "layout mobile" : "layout");
    const nav = el("nav"), view = el("article");
    nav.setAttribute("aria-label", "章節目錄");
    view.setAttribute("aria-label", "章節內文");
    if (reader) { layout.append(nav, view); shell.append(layout); }

    let statusName = "loading", member = null, current = chapterFromHash(), catalogue = [];
    let generation = 0, readVersion = 0, loggingOut = false, disabledByPage = false;
    let channel = null;
    try { channel = new BroadcastChannel("castle-identity-session"); } catch {}
    function protectedReset() {
      ++readVersion;
      view.replaceChildren();
    }
    function loginLink() {
      const link = el("a", "使用 Google 登入", "action primary");
      link.href = identity + "/auth/google/login?return_to=" + (mobile ? "mobile" : reader ? "reader" : "home");
      link.addEventListener("click", () => {
        try {
          if (reader) sessionStorage.setItem("castle-reader-return",
            JSON.stringify({mobile, chapter: current}));
        } catch {}
      });
      return link;
    }
    function renderAccount() {
      status.textContent = memberText[statusName];
      actions.replaceChildren();
      if (statusName === "guest") actions.append(loginLink());
      if (statusName === "approved" || statusName === "pending")
        actions.append(action("登出", logout));
      if (statusName === "unavailable" || statusName === "pending")
        actions.append(action("重新確認", refresh));
    }
    function notes(message) { view.replaceChildren(el("p", message, "notice")); }
    function renderGate() {
      switch (statusName) {
        case "guest": notes("登入後可查看古堡會員的閱讀權。"); break;
        case "pending": notes("古堡核准後，即可閱讀 C 與 G 系列全部 24 章。"); break;
        case "unavailable": notes("身分服務暫時無法連線。"); break;
        default: notes("正在載入…");
      }
    }
    function renderChoices() {
      nav.replaceChildren(el("h2", "章節目錄"));
      if (!catalogue.length) return;
      const label = el("label", "選擇章節", "select-label");
      const select = el("select");
      for (const group of ["C", "G"]) {
        const section = el("section", undefined, "group");
        section.append(el("h3", group + " 系列"));
        const options = el("optgroup");
        options.label = group + " 系列";
        for (const chapter of catalogue.filter(row => row.id.startsWith(group))) {
          const name = chapter.id + "　" + chapter.title;
          const option = el("option", name);
          option.value = chapter.id; options.append(option);
          const link = el("a", name, "chapter");
          link.href = "#" + chapter.id;
          if (current === chapter.id) link.setAttribute("aria-current", "page");
          section.append(link);
        }
        nav.append(section); select.append(options);
      }
      select.value = current;
      select.addEventListener("change", () => { location.hash = select.value; });
      label.append(select); nav.append(label);
    }
    async function showChapter() {
      protectedReset();
      if (statusName !== "approved") { renderGate(); return; }
      if (!catalogue.length) { notes("章節目錄尚未載入。"); return; }
      const id = current, ticket = readVersion;
      notes("正在載入章節…");
      try {
        const response = await api("/api/chapters/" + id);
        if (ticket !== readVersion) return;
        if (response.status === 401 || response.status === 403) {
          if (response.status === 401) member = null;
          statusName = response.status === 401 ? "guest" : "pending";
          renderAccount(); renderGate(); return;
        }
        if (!response.ok) throw Error();
        if (!(response.headers.get("Content-Type") || "").toLowerCase().startsWith("text/markdown")) throw Error();
        const body = await response.text();
        if (ticket === readVersion) view.replaceChildren(markdown(body));
      } catch {
        if (ticket === readVersion) {
          notes("章節暫時無法載入。");
          view.append(action("重試章節", showChapter));
        }
      }
    }
    async function loadCatalogue() {
      try {
        const response = await api("/api/chapters");
        if (!response.ok) throw Error();
        const {chapters} = await response.json();
        if (!Array.isArray(chapters) || chapters.length !== ids.size ||
            chapters.some(row => !row || !ids.has(row.id) || typeof row.title !== "string") ||
            new Set(chapters.map(row => row.id)).size !== ids.size) throw Error();
        catalogue = chapters.slice().sort((a, b) => a.id.localeCompare(b.id));
        renderChoices();
        if (!disabledByPage && statusName === "approved") await showChapter();
      } catch {
        nav.replaceChildren(el("h2", "章節目錄"), el("p", "目錄暫時無法載入。"), action("重試目錄", loadCatalogue));
      }
    }
    async function refresh() {
      if (loggingOut || disabledByPage) return;
      const ticket = ++generation;
      member = null; statusName = "loading"; protectedReset(); renderAccount();
      if (reader) renderGate();
      try {
        const response = await api("/auth/me");
        let info = null;
        if (response.status !== 401) {
          if (!response.ok) throw Error();
          info = await response.json();
          if (typeof info.member_id !== "string" || typeof info.can_read_all !== "boolean" ||
              typeof info.csrf_token !== "string" || !info.csrf_token) throw Error();
        }
        if (ticket !== generation) return;
        member = info;
        statusName = !info ? "guest" : info.can_read_all ? "approved" : "pending";
        if (reader && info) {
          let saved;
          try {
            const raw = sessionStorage.getItem("castle-reader-return");
            sessionStorage.removeItem("castle-reader-return");
            if (raw) saved = JSON.parse(raw);
          } catch {}
          if (saved && ids.has(saved.chapter)) {
            if (saved.mobile && !mobile) {
              location.replace("/md-reader-mobile.html#" + saved.chapter);
              return;
            }
            current = saved.chapter;
            history.replaceState(null, "", "#" + current);
            renderChoices();
          }
        }
      } catch {
        if (ticket !== generation) return;
        statusName = "unavailable";
      }
      renderAccount();
      if (reader) await showChapter();
    }
    async function logout() {
      if (!member || loggingOut) return;
      loggingOut = true; generation++;
      const token = member.csrf_token;
      member = null; statusName = "loading"; protectedReset(); renderAccount();
      if (reader) renderGate();
      try {
        const response = await api("/auth/logout", {
          method: "POST", headers: {"X-CSRF-Token": token}
        });
        if (response.status !== 204 && response.status !== 401) throw Error();
        statusName = "guest";
        if (channel) channel.postMessage("logout");
      } catch {
        statusName = "unavailable";
      } finally {
        loggingOut = false;
        renderAccount();
        if (reader) renderGate();
      }
    }
    if (channel) channel.onmessage = event => {
      if (event.data === "logout") {
        generation++; protectedReset(); member = null; statusName = "guest";
        renderAccount(); if (reader) renderGate();
      }
    };
    window.addEventListener("pagehide", () => {
      disabledByPage = true; generation++; protectedReset(); member = null; statusName = "loading";
      renderAccount();
    });
    window.addEventListener("pageshow", event => {
      disabledByPage = false;
      if (event.persisted) refresh();
    });
    window.addEventListener("hashchange", () => {
      current = chapterFromHash();
      if (reader) { renderChoices(); showChapter(); }
    });
    if (reader) loadCatalogue();
    refresh();
  }
  document.querySelectorAll("[data-castle-account],[data-castle-reader]").forEach(mount);
})();
