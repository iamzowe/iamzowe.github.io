// 访问数和点赞。页面里需要：
//   <p data-rx-meta hidden></p>      标题下方的小字
//   <div data-rx-like hidden></div>  悬浮点赞按钮，目录页不放
//   <script defer src=".../assets/reactions.js" data-page-key="页面标识"></script>
// 接口连不上时两处都保持隐藏，不影响阅读。
(function () {
  "use strict";
  // 部署 Worker 后换成实际地址；crypto-events 的 CSP connect-src 要同步改
  var API = "https://iamzowe-github-io-reactions.i-m-zowe.workers.dev";
  var TIMEOUT = 8000;

  var pageKey = document.currentScript && document.currentScript.dataset.pageKey;
  var meta = document.querySelector("[data-rx-meta]");
  var box = document.querySelector("[data-rx-like]");
  if (!pageKey || API.indexOf("YOUR-SUBDOMAIN") !== -1) return;

  // 浏览器禁用存储时读写会抛错，这里统一吞掉
  function load(store, key) { try { return window[store].getItem(key); } catch (e) { return null; } }
  function save(store, key, value) { try { window[store].setItem(key, value); } catch (e) { /* 忽略 */ } }

  // 同一浏览器只赞一次，靠本地存储记住
  var likedKey = "rx-liked:" + pageKey;
  var state = { viewCount: 0, likeCount: 0, liked: load("localStorage", likedKey) === "1" };
  var busy = false;

  function call(action) {
    var aborter = new AbortController();
    var timer = setTimeout(function () { aborter.abort(); }, TIMEOUT);
    var data = { pageKey: pageKey };
    // 不设 content-type，默认 text/plain，省掉一次 CORS 预检请求
    var request = action === "stats"
      ? fetch(API + "/v1/stats?" + new URLSearchParams(data), { signal: aborter.signal })
      : fetch(API + "/v1/" + action, { method: "POST", body: JSON.stringify(data), signal: aborter.signal });
    return request
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .finally(function () { clearTimeout(timer); });
  }

  function full(n) { return n.toLocaleString("en-US"); }

  // 缩写只舍不入，不多报
  function floor1(n) { return Math.floor(n * 10) / 10; }

  // 按钮空间小：1 万起缩写，10 万起不带小数
  function short(n) {
    if (n < 1e4) return String(n);
    var unit = n < 1e8 ? 1e4 : 1e8;
    var value = n / unit;
    return (value < 10 ? floor1(value) : Math.floor(value)) + (unit === 1e4 ? "万" : "亿");
  }

  // 标题下方：100 万起缩写，保留一位小数
  function line(n) {
    if (n < 1e6) return full(n) + " ";
    return n < 1e8 ? floor1(n / 1e4) + "万" : floor1(n / 1e8) + "亿";
  }

  var css =
    ":root{--rx-heart:#D64560}" +
    "@media (prefers-color-scheme:dark){:root{--rx-heart:#E8697F}}" +
    "[data-rx-meta]{margin:12px 0 0;font-size:13px;line-height:1.6;color:var(--muted,#6b6a66);font-variant-numeric:tabular-nums}" +
    "[data-rx-like]{position:fixed;z-index:20;right:max(12px,env(safe-area-inset-right,0px));bottom:max(36px,env(safe-area-inset-bottom,0px))}" +
    "[data-rx-meta][hidden],[data-rx-like][hidden]{display:none}" +
    ".rx-btn{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;box-sizing:border-box;width:56px;height:56px;padding:2px 0 0;" +
    "border:1px solid var(--rule,var(--line,#ddd));border-radius:28px;background:var(--surface,var(--panel,#fff));color:var(--ink-2,var(--text,#333));" +
    "box-shadow:0 6px 18px -10px rgba(14,30,28,.35);font-family:inherit;font-size:12px;font-weight:600;line-height:1.2;font-variant-numeric:tabular-nums;cursor:pointer}" +
    ".rx-btn svg{width:22px;height:22px;fill:none;stroke:var(--rx-heart);stroke-width:1.8;stroke-linejoin:round;transition:transform .15s}" +
    ".rx-btn:not(.on):hover svg{transform:scale(1.12)}" +
    ".rx-btn.on{cursor:default}.rx-btn.on svg{fill:var(--rx-heart)}" +
    ".rx-tip{position:absolute;right:calc(100% + 8px);top:50%;transform:translateY(-50%);padding:4px 10px;border-radius:6px;white-space:nowrap;" +
    "font-size:12px;line-height:1.6;background:var(--text,var(--ink,#222));color:var(--bg,var(--paper,#fff))}" +
    ".rx-tip:empty{display:none}" +
    "@media (prefers-reduced-motion:reduce){.rx-btn svg{transition:none}}" +
    "@media print{[data-rx-like]{display:none}}";

  var button, count, tip, tipTimer;

  function build() {
    var style = document.createElement("style");
    style.textContent = css;
    document.head.appendChild(style);
    if (!box) return;
    box.innerHTML =
      '<button type="button" class="rx-btn"><svg viewBox="0 0 24 24" aria-hidden="true">' +
      '<path d="M12 20.5 4.2 12.9a5 5 0 0 1 7.1-7.1l.7.7.7-.7a5 5 0 0 1 7.1 7.1z"/></svg><span></span></button>' +
      '<span class="rx-tip" role="status"></span>';
    button = box.querySelector("button");
    count = button.querySelector("span");
    tip = box.querySelector(".rx-tip");
    button.addEventListener("click", like);
  }

  function say(text) {
    clearTimeout(tipTimer);
    tip.textContent = text;
    tipTimer = setTimeout(function () { tip.textContent = ""; }, 2500);
  }

  function update(stat, liked) {
    state = { viewCount: stat.viewCount, likeCount: stat.likeCount, liked: liked };
    render();
  }

  function render() {
    if (meta) {
      // 没有点赞按钮的页面（目录页）只显示访问数
      meta.textContent = line(state.viewCount) + "次访问" + (box ? " · " + line(state.likeCount) + "赞" : "");
      meta.title = full(state.viewCount) + " 次访问" + (box ? " · " + full(state.likeCount) + " 赞" : "");
      meta.hidden = false;
    }
    if (box) {
      count.textContent = short(state.likeCount);
      button.classList.toggle("on", state.liked);
      button.setAttribute("aria-pressed", String(state.liked));
      button.setAttribute("aria-label", (state.liked ? "已点赞" : "点赞") + "，共 " + full(state.likeCount) + " 个赞");
      box.hidden = false;
    }
  }

  function like() {
    if (busy) return;
    // 再读一次存储：可能刚在另一个标签页里赞过
    if (state.liked || load("localStorage", likedKey) === "1") {
      update(state, true);
      say("已经赞过了");
      return;
    }
    var before = state;
    busy = true;
    update({ viewCount: before.viewCount, likeCount: before.likeCount + 1 }, true);
    call("like")
      .then(function (stat) {
        save("localStorage", likedKey, "1");
        update(stat, true);
        say("谢谢点赞");
      })
      .catch(function () { update(before, false); say("点赞失败，请稍后再试"); })
      .finally(function () { busy = false; });
  }

  // 同一个标签页里刷新只算一次访问
  var seenKey = "rx-seen:" + pageKey;
  var seen = load("sessionStorage", seenKey) === "1";
  call(seen ? "stats" : "view")
    .then(function (stat) {
      save("sessionStorage", seenKey, "1");
      build();
      update(stat, state.liked);
    })
    .catch(function () { /* 保持隐藏 */ });
})();
