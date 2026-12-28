// 学习页的手机和平板入口：后台脚本。
// 页面要的文件从你自己的 GitHub 私有仓库里取，进度存回同一个仓库。这个文件里没有任何学习内容，也不认识任何仓库：
// 仓库名和访问口令是你在入口页上填的，只存在这台设备的这个浏览器里，只发给 GitHub。
'use strict';
var BASE = new URL('./', self.location.href);                 // 入口页所在的目录
var APP = new URL('app/', BASE).pathname;                      // 这个目录下面的请求，都换成去私有仓库里取
var CFG_STORE = 'learn-cfg', CFG_KEY = new URL('__cfg__', BASE).href, FILES = 'learn-files';
var EVERY = 300;                                               // 进度最多每 5 分钟往仓库里存一次，免得提交记录太碎；切走或关掉页面时也会存
var MIME = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json; charset=utf-8',
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', woff2: 'font/woff2', txt: 'text/plain; charset=utf-8' };
// 页面里从公共 CDN 加载的公式库：加上校验值，文件被人换过就不会运行（这个地址下存着你的口令，不能让来路不明的脚本跑起来）
var SRI = {
  'https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.16.9/katex.min.js': 'sha512-LQNxIMR5rXv7o+b1l8+N1EZMfhG7iFZ9HhnbJkTp4zjNr5Wvst75AqUeFDxeRUa7l5vEDyUiAip//r+EFLLCyA==',
  'https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.16.9/contrib/auto-render.min.js': 'sha512-iWiuBS5nt6r60fCz26Nd0Zqe0nbk1ZTIQbl3Kv7kYsX+yKMUFHzjaH2+AnM6vp2Xs+gNmaBAVWJjSmuPw76Efg==',
  'https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.16.9/katex.min.css': 'sha512-fHwaWebuwA7NSF5Qg/af4UeDx9XqUpYpOGgubo3yWu+b2IQR4UeQwbb42Ti7gVAjNtVoI/I9TEoYeu9omwcC6g=='
};

self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', function (e) {
  var u = new URL(e.request.url);
  if (u.origin !== self.location.origin || u.pathname.indexOf(APP) !== 0) return;      // 入口页自己和别的网站的请求不管
  var rest;
  try { rest = decodeURIComponent(u.pathname.slice(APP.length)); } catch (err) { rest = null; }
  e.respondWith(rest === null ? new Response('', { status: 400 }) : handle(e.request, rest).catch(function () { return json(502, { ok: false }); }));
});

function cfg() {
  return caches.open(CFG_STORE).then(function (c) { return c.match(CFG_KEY); }).then(function (r) { return r ? r.json() : null; }).catch(function () { return null; });
}
function json(code, obj) { return new Response(JSON.stringify(obj), { status: code, headers: { 'Content-Type': MIME.json, 'Cache-Control': 'no-store' } }); }
function page(msg, why) {
  // 打不开的时候给人看的一页：说清楚原因，给一个回入口页的链接
  var back = BASE.pathname + (why ? '?why=' + why : '') + '#setup';
  return new Response('<!DOCTYPE html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>学习页</title>' +
    '<body style="font:16px/1.7 -apple-system,system-ui,sans-serif;max-width:32em;margin:3em auto;padding:0 1.2em;color:#222"><p>' + msg + '</p><p><a href="' + back + '">回到入口页</a></p></body></html>',
    { status: 200, headers: { 'Content-Type': MIME.html, 'Cache-Control': 'no-store' } });
}
function gh(c, path, opt) {
  opt = opt || {}; opt.cache = 'no-store';
  opt.headers = Object.assign({ Authorization: 'Bearer ' + c.token, Accept: 'application/vnd.github+json' }, opt.headers || {});
  return fetch((c.api || 'https://api.github.com') + '/repos/' + c.repo + '/contents/' + path, opt);
}
function within(p, ms) { return Promise.race([p, new Promise(function (_, no) { setTimeout(function () { no(new Error('timeout')); }, ms); })]); }
function b64e(s) { var b = new TextEncoder().encode(s), o = '', i; for (i = 0; i < b.length; i += 0x8000) o += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(o); }
function b64d(s) { var bin = atob(String(s || '').replace(/\s/g, '')), b = new Uint8Array(bin.length), i; for (i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i); return new TextDecoder().decode(b); }

function handle(req, rest) {
  return cfg().then(function (c) {
    var m = /^_learn\/progress\/([a-z0-9-]+)$/.exec(rest);
    if (rest === '_learn/ping') return json(200, { ok: !!c, every: EVERY, remote: true });
    if (!c) return rest.indexOf('_learn/') === 0 ? json(401, { ok: false }) : page('这台设备上还没有填仓库和口令。', '');
    if (m) return req.method === 'PUT' ? save(c, m[1], req) : req.method === 'GET' ? load(c, m[1]) : json(405, { ok: false });
    if (rest.indexOf('_learn/') === 0 || req.method !== 'GET') return json(404, { ok: false });
    return file(c, rest || 'index.html');
  });
}

// ---------- 页面文件：仓库里 lines/ 下的同名文件 ----------
function file(c, path) {
  if (/(^|\/)\.\.?(\/|$)/.test(path) || path.charAt(0) === '/') return Promise.resolve(new Response('', { status: 400 }));
  var ext = (/\.([a-z0-9]+)$/i.exec(path) || [])[1], type = MIME[String(ext).toLowerCase()] || 'application/octet-stream', isPage = /\.html$/.test(path);
  var key = new URL('app/' + path, BASE).href;
  function cached() { return caches.open(FILES).then(function (k) { return k.match(key); }); }
  return within(gh(c, 'lines/' + path, { headers: { Accept: 'application/vnd.github.raw+json' } }), 12000).then(function (r) {
    if (r.status === 401) return isPage ? page('访问口令不对，或者已经过期、被作废了。', 'token') : new Response('', { status: 401 });
    if (r.status === 404 || r.status === 403) return isPage ? page(r.status === 403 ? 'GitHub 拒绝了这次请求：口令没有读这个仓库的权限，或者请求太频繁，过一会儿再试。' : '仓库里没有找到这一页：仓库名可能不对，或者口令没有读这个仓库内容的权限。', 'repo') : new Response('', { status: r.status });
    if (!r.ok) throw new Error(r.status);
    var body = isPage ? r.text().then(pin) : r.arrayBuffer();
    return body.then(function (b) {
      var out = new Response(b, { status: 200, headers: { 'Content-Type': type, 'Cache-Control': 'no-store' } });
      var copy = out.clone();
      caches.open(FILES).then(function (k) { return k.put(key, copy); }).catch(function () { /* 存不了副本不要紧 */ });
      return out;
    });
  }).catch(function () {
    // 这次连不上 GitHub：上次取到过的先用着
    return cached().then(function (r) { return r || (isPage ? page('连不上 GitHub，这一页以前也没有打开过。换个网络或者过一会儿再试。', 'net') : new Response('', { status: 504 })); });
  });
}
function pin(html) {
  Object.keys(SRI).forEach(function (u) {
    html = html.split('src="' + u + '"').join('src="' + u + '" integrity="' + SRI[u] + '" crossorigin="anonymous"')
      .split('href="' + u + '"').join('href="' + u + '" integrity="' + SRI[u] + '" crossorigin="anonymous"');
  });
  return html;
}

// ---------- 进度：仓库里 progress/pages/<线>.json，一条线一个文件 ----------
var listing = null;      // 哪些线已经有进度文件；记 5 秒，首页一次问十几条线时不用每条都去 GitHub 问一遍
function known(c) {
  if (listing && Date.now() - listing.at < 5000) return listing.p;
  var p = gh(c, 'progress/pages').then(function (r) {
    if (r.status === 404) return {};
    if (!r.ok) throw new Error(r.status);
    return r.json().then(function (a) { var o = {}; (Array.isArray(a) ? a : []).forEach(function (x) { o[x.name] = 1; }); return o; });
  });
  listing = { at: Date.now(), p: p };
  p.catch(function () { listing = null; });
  return p;
}
function load(c, id) {
  return known(c).then(function (names) {
    if (!names[id + '.json']) return json(200, { ok: true, data: null, rev: '' });
    return gh(c, 'progress/pages/' + id + '.json').then(function (r) {
      if (r.status === 404) return json(200, { ok: true, data: null, rev: '' });
      if (r.status === 401) return json(401, { ok: false });
      if (!r.ok) return json(502, { ok: false });
      return r.json().then(function (j) {
        var data = null;
        try { data = JSON.parse(b64d(j.content)); } catch (e) { data = null; }      // 文件坏了就当没有，下次存的时候整份重写
        return json(200, { ok: true, data: data && typeof data === 'object' ? data : null, rev: j.sha || '' });
      });
    });
  }, function () { return json(502, { ok: false }); });
}
function save(c, id, req) {
  var rev = req.headers.get('X-Learn-Rev') || '';
  return req.text().then(function (t) {
    var data = null;
    try { data = JSON.parse(t); } catch (e) { data = null; }
    if (!data || typeof data !== 'object' || Array.isArray(data) || t.length > 512 * 1024) return json(400, { ok: false });
    var body = { message: '页面进度：' + id + '（手机或平板上学的）', content: b64e(JSON.stringify(data)) };
    if (rev) body.sha = rev;
    listing = null;
    return gh(c, 'progress/pages/' + id + '.json', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(function (r) {
      if (r.status === 409 || r.status === 422) return json(409, { ok: false });      // 仓库里那份在这期间被别处改过：让页面重新读一遍、合并后再存
      if (r.status === 401) return json(401, { ok: false });
      if (!r.ok) return json(502, { ok: false });
      return r.json().then(function (j) { return json(200, { ok: true, rev: (j.content && j.content.sha) || '' }); });
    });
  }, function () { return json(400, { ok: false }); });
}
