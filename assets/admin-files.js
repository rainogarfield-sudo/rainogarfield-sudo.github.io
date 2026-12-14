/*!
 * admin-files.js — 文件管理面板（零依赖 / 原生 DOM / ES2020）
 *
 * 对外接口：
 *   window.AdminFiles = {
 *     init({ mount, api, onLog })  // mount: 容器 DOM；api: { listDir, ghGet, ghDel }；onLog: (msg, isErr) => void
 *     refresh()                    // 重新扫描，返回 Promise
 *   }
 *
 * 只调用宿主注入的 api，不自己拼 token、不发 fetch。
 * 所有动态文本均经 esc() 转义；唯一的内联 style 是进度条宽度。
 */
(function () {
  'use strict';

  if (window.AdminFiles) return;

  var CSS_ID = 'fm-css';
  var FILE_DIR = 'files';
  var DATA_DIR = 'data';
  var MAX_LIST = 10;

  var CSS = [
    '.fm{font:13.5px/1.7 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",system-ui,sans-serif;color:var(--fg,#1c1c1a);margin-top:6px}',
    '.fm *{box-sizing:border-box}',
    '.fm-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;padding:11px 13px;background:var(--chip,#f1efea);border-radius:11px;margin:0 0 12px}',
    '.fm-stat{color:var(--muted,#77756e);font-size:13px;white-space:nowrap}',
    '.fm-stat b{color:var(--fg,#1c1c1a);font-weight:600;font-variant-numeric:tabular-nums}',
    '.fm-stat.is-bad b{color:var(--bad,#c0402a)}',
    '.fm-spacer{flex:1 1 auto;min-width:0}',
    '.fm-btn{border:1px solid var(--line,#e6e4df);background:var(--card,#fff);color:var(--fg,#1c1c1a);padding:6px 13px;border-radius:9px;font:inherit;font-size:13px;line-height:1.5;cursor:pointer}',
    '.fm-btn:hover:not(:disabled){border-color:var(--muted,#77756e)}',
    '.fm-btn:disabled{opacity:.45;cursor:default}',
    '.fm-btn-danger{color:var(--bad,#c0402a);border-color:var(--bad,#c0402a)}',
    '.fm-btn-danger:hover:not(:disabled){background:var(--bad,#c0402a);color:var(--card,#fff)}',
    '.fm-note{margin:0 0 12px;padding:9px 13px;border-left:3px solid #d0552f;background:var(--chip,#f1efea);border-radius:0 8px 8px 0;color:var(--muted,#77756e);font-size:12.5px;line-height:1.7}',
    '.fm-progress{margin:0 0 12px}',
    '.fm-progress-text{font-size:12.5px;color:var(--muted,#77756e);margin:0 0 6px;word-break:break-all}',
    '.fm-track{height:6px;background:var(--line,#e6e4df);border-radius:999px;overflow:hidden}',
    '.fm-fill{display:block;height:100%;width:0;background:var(--good,#2e7d4f);border-radius:999px;transition:width .18s ease}',
    '.fm-scroll{overflow-x:auto;border:1px solid var(--line,#e6e4df);border-radius:11px;background:var(--card,#fff)}',
    '.fm-table{width:100%;border-collapse:collapse;min-width:520px;font-size:13.5px}',
    '.fm-table th{text-align:left;font-size:12px;font-weight:600;letter-spacing:.02em;color:var(--muted,#77756e);background:var(--chip,#f1efea);padding:9px 12px;border-bottom:1px solid var(--line,#e6e4df);white-space:nowrap}',
    '.fm-table td{padding:9px 12px;border-bottom:1px solid var(--line,#e6e4df);vertical-align:middle}',
    '.fm-table tr:last-child td{border-bottom:0}',
    '.fm-row.is-orphan td{background:rgba(192,64,42,.055)}',
    '.fm-name{display:block;line-height:1.45;word-break:break-all}',
    '.fm-path{display:block;margin-top:1px;font-size:11.5px;line-height:1.4;color:var(--muted,#77756e);word-break:break-all}',
    '.fm-size{color:var(--muted,#77756e);white-space:nowrap;font-variant-numeric:tabular-nums}',
    '.fm-chips{display:flex;flex-wrap:wrap;gap:4px}',
    '.fm-chip{font-size:11.5px;line-height:1.7;color:var(--muted,#77756e);background:var(--chip,#f1efea);border-radius:999px;padding:0 8px;white-space:nowrap}',
    '.fm-tag-bad{font-size:12.5px;font-weight:600;color:var(--bad,#c0402a);white-space:nowrap}',
    '.fm-tag-warn{font-size:12.5px;color:var(--muted,#77756e);white-space:nowrap}',
    '.fm-act-col{width:1%;white-space:nowrap;text-align:right}',
    '.fm-empty{padding:26px 14px;text-align:center;color:var(--muted,#77756e);font-size:13.5px}',
    '.fm-loading{padding:20px 14px;text-align:center;color:var(--muted,#77756e);font-size:13.5px}'
  ].join('\n');

  /* ---------------- 工具 ---------------- */

  var ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return ESC_MAP[c]; });
  }

  function errMsg(e) {
    if (!e) return '未知错误';
    if (typeof e === 'string') return e.slice(0, 200);
    return String(e.message || e.status || e).slice(0, 200);
  }

  function baseName(p) {
    var s = String(p || '');
    var i = s.lastIndexOf('/');
    return i === -1 ? s : s.slice(i + 1);
  }

  function fmtSize(n) {
    if (n == null) return '—';
    var v = Number(n);
    if (!isFinite(v) || v < 0) return '—';
    var units = ['B', 'KB', 'MB', 'GB', 'TB'];
    var i = 0;
    while (v >= 1024 && i < units.length - 1) { v = v / 1024; i++; }
    var txt = i === 0 ? String(Math.round(v)) : v.toFixed(v >= 100 ? 0 : 1);
    return txt + ' ' + units[i];
  }

  function b64ToText(b64) {
    var bin = atob(String(b64 == null ? '' : b64).replace(/\s+/g, ''));
    var len = bin.length;
    var bytes = new Uint8Array(len);
    for (var i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  }

  // 把条目里的 path 归一化：去掉 ./, 前导 / 以及 ?query / #hash
  function normPath(v) {
    if (typeof v !== 'string') return '';
    var p = v.trim();
    if (!p) return '';
    p = p.split('#')[0].split('?')[0];
    p = p.replace(/^\.\//, '').replace(/^\/+/, '');
    return p;
  }

  // 限并发地跑异步任务，保证扫描 data/ 时不至于一次性打满
  async function mapLimit(items, limit, fn) {
    var out = new Array(items.length);
    var cursor = 0;
    var n = Math.max(1, Math.min(limit, items.length || 1));
    var workers = [];
    for (var w = 0; w < n; w++) {
      workers.push((async function () {
        for (;;) {
          var i = cursor++;
          if (i >= items.length) return;
          out[i] = await fn(items[i], i);
        }
      })());
    }
    await Promise.all(workers);
    return out;
  }

  function ensureCss() {
    if (document.getElementById(CSS_ID)) return;
    var st = document.createElement('style');
    st.id = CSS_ID;
    st.textContent = CSS;
    (document.head || document.documentElement).appendChild(st);
  }

  /* ---------------- 状态 ---------------- */

  var state = {
    mount: null,
    api: null,
    onLog: null,
    files: [],        // { name, path, size, sha, refs:string[], orphan:boolean, unknown:boolean }
    titles: new Map(),// data/*.json 的 id -> title
    refsOk: true,     // data/ 是否被完整读取（false 时禁用批量清理）
    busy: false,      // 正在删除
    scanning: false,
    progress: null,   // { done, total, label }
    error: ''
  };

  var scanSeq = 0;

  function log(msg, isErr) {
    if (typeof state.onLog !== 'function') return;
    try {
      state.onLog(String(msg), !!isErr);
    } catch (e) {
      console.warn('[AdminFiles] onLog 回调抛错：', e);
    }
  }

  /* ---------------- 扫描 ---------------- */

  function normalize(list, dir) {
    if (!Array.isArray(list)) return [];
    var out = [];
    var seen = new Set();
    for (var i = 0; i < list.length; i++) {
      var raw = list[i];
      if (!raw || typeof raw !== 'object') continue;
      if (raw.type === 'dir' || raw.type === 'tree') continue;
      var name = String(raw.name || baseName(raw.path) || '').trim();
      var path = String(raw.path || (name ? dir + '/' + name : '')).trim();
      if (!path || seen.has(path)) continue;
      seen.add(path);
      out.push({
        name: name || baseName(path),
        path: path,
        size: isFinite(raw.size) ? Number(raw.size) : null,
        sha: String(raw.sha || '')
      });
    }
    return out;
  }

  async function scan() {
    var api = state.api;
    var warnings = [];
    var refsOk = true;

    /* 1. files/ 全量 */
    var rawFiles;
    try {
      rawFiles = await api.listDir(FILE_DIR);
    } catch (e) {
      warnings.push('读取 ' + FILE_DIR + '/ 失败：' + errMsg(e));
      rawFiles = [];
    }
    var files = normalize(rawFiles, FILE_DIR);

    /* 2. data/ 目录清单 */
    var dataList;
    try {
      dataList = normalize(await api.listDir(DATA_DIR), DATA_DIR);
    } catch (e) {
      refsOk = false;
      warnings.push('读取 ' + DATA_DIR + '/ 失败：' + errMsg(e));
      dataList = [];
    }

    /* 3. modules.json：id -> title */
    var titles = new Map();
    try {
      var mod = await api.ghGet(DATA_DIR + '/modules.json');
      if (mod && mod.content) {
        var parsedMod = JSON.parse(b64ToText(mod.content));
        /* 兼容两种写法：{ meta, modules: [...] } 与裸数组 [...] */
        var mods = Array.isArray(parsedMod)
          ? parsedMod
          : (parsedMod && Array.isArray(parsedMod.modules) ? parsedMod.modules : []);
        for (var m = 0; m < mods.length; m++) {
          var mm = mods[m];
          if (mm && mm.id) titles.set(String(mm.id), String(mm.title || mm.id));
        }
      }
    } catch (e) {
      warnings.push('读取 ' + DATA_DIR + '/modules.json 失败，栏目名回退为文件名：' + errMsg(e));
    }

    /* 4. 逐个 data/*.json 收集 path 引用 */
    var refs = new Map(); // 文件 path -> Set(栏目名)
    var jsons = dataList.filter(function (f) {
      return /\.json$/i.test(f.name) && f.name.toLowerCase() !== 'modules.json';
    });

    await mapLimit(jsons, 4, async function (f) {
      var got;
      try {
        got = await api.ghGet(f.path);
      } catch (e) {
        refsOk = false;
        warnings.push('读取 ' + f.path + ' 失败：' + errMsg(e));
        return;
      }
      if (!got || !got.content) return;
      var arr;
      try {
        arr = JSON.parse(b64ToText(got.content));
      } catch (e) {
        refsOk = false;
        warnings.push(f.path + ' 不是合法 JSON：' + errMsg(e));
        return;
      }
      if (!Array.isArray(arr)) return;
      var key = f.name.replace(/\.json$/i, '');
      for (var i = 0; i < arr.length; i++) {
        var item = arr[i];
        if (!item || typeof item !== 'object') continue;
        var p = item.path;
        var vals = Array.isArray(p) ? p : [p];
        for (var j = 0; j < vals.length; j++) {
          var np = normPath(vals[j]);
          if (!np) continue;
          if (!refs.has(np)) refs.set(np, new Set());
          refs.get(np).add(key);
        }
      }
    });

    /* 5. 组装行 */
    var existed = new Set(files.map(function (f) { return f.path; }));
    var dangling = 0;
    refs.forEach(function (_set, p) { if (!existed.has(p)) dangling++; });
    if (dangling) warnings.push('有 ' + dangling + ' 处引用指向 ' + FILE_DIR + '/ 里不存在的文件');

    var rows = files.map(function (f) {
      var set = refs.get(f.path);
      var list = set ? Array.from(set) : [];
      return {
        name: f.name,
        path: f.path,
        size: f.size,
        sha: f.sha,
        refs: list,
        orphan: refsOk && list.length === 0,
        unknown: !refsOk && list.length === 0
      };
    });
    rows.sort(function (a, b) {
      return (Number(b.orphan) - Number(a.orphan)) || a.path.localeCompare(b.path, 'zh-Hans-CN');
    });

    return { rows: rows, titles: titles, refsOk: refsOk, warnings: warnings };
  }

  /**
   * 重新扫描。
   * @param {{keepProgress?: boolean}} [opts] keepProgress=true 时保留当前进度条
   *        （批量清理结束时用，好让用户看到最终结果；其余场景一律清掉旧进度）
   */
  async function refresh(opts) {
    var mount = state.mount;
    if (!mount) return;
    if (!(opts && opts.keepProgress)) state.progress = null;
    var seq = ++scanSeq;
    state.scanning = true;
    state.error = '';
    render();

    var result;
    try {
      result = await scan();
    } catch (e) {
      if (seq === scanSeq) {
        state.scanning = false;
        state.error = '扫描失败：' + errMsg(e);
        render();
        log(state.error, true);
      }
      return;
    }
    if (seq !== scanSeq) return;

    state.files = result.rows;
    state.titles = result.titles;
    state.refsOk = result.refsOk;
    state.scanning = false;
    render();

    var total = result.rows.length;
    var size = result.rows.reduce(function (s, r) { return s + (isFinite(r.size) ? r.size : 0); }, 0);
    var orphans = result.rows.filter(function (r) { return r.orphan; }).length;
    log('扫描完成：' + FILE_DIR + '/ 共 ' + total + ' 个文件（' + fmtSize(size) + '），孤儿 ' + orphans + ' 个', false);
    result.warnings.forEach(function (w) { log(w, true); });
  }

  /* ---------------- 渲染 ---------------- */

  function rowHtml(r, i) {
    var cls = 'fm-row' + (r.orphan ? ' is-orphan' : '');
    var refs;
    if (r.refs.length) {
      refs = '<div class="fm-chips">' + r.refs.map(function (k) {
        return '<span class="fm-chip">' + esc(state.titles.get(k) || k) + '</span>';
      }).join('') + '</div>';
    } else if (r.unknown) {
      refs = '<span class="fm-tag-warn">引用未知</span>';
    } else {
      refs = '<span class="fm-tag-bad">未被引用</span>';
    }
    return '<tr class="' + cls + '">' +
      '<td><span class="fm-name">' + esc(r.name) + '</span><span class="fm-path">' + esc(r.path) + '</span></td>' +
      '<td class="fm-size">' + esc(fmtSize(r.size)) + '</td>' +
      '<td>' + refs + '</td>' +
      '<td class="fm-act-col"><button type="button" class="fm-btn fm-btn-del" data-act="del" data-i="' + i + '"' +
        (state.busy || state.scanning ? ' disabled' : '') + '>删除</button></td>' +
      '</tr>';
  }

  function render() {
    var mount = state.mount;
    if (!mount) return;

    var rows = state.files;
    var total = rows.length;
    var totalSize = rows.reduce(function (s, r) { return s + (isFinite(r.size) ? r.size : 0); }, 0);
    var orphans = rows.filter(function (r) { return r.orphan; });

    var html = '';

    /* 摘要条 */
    html += '<div class="fm-bar">' +
      '<span class="fm-stat"><b>' + total + '</b> 个文件</span>' +
      '<span class="fm-stat">总大小 <b>' + esc(fmtSize(totalSize)) + '</b></span>' +
      '<span class="fm-stat' + (orphans.length ? ' is-bad' : '') + '"><b>' + orphans.length + '</b> 个孤儿</span>' +
      '<span class="fm-spacer"></span>' +
      '<button type="button" class="fm-btn fm-btn-danger" data-act="clean"' +
        (state.busy || state.scanning || !orphans.length || !state.refsOk ? ' disabled' : '') +
        '>清理全部孤儿文件</button>' +
      '<button type="button" class="fm-btn" data-act="refresh"' +
        (state.busy || state.scanning ? ' disabled' : '') + '>' +
        (state.scanning ? '扫描中…' : '重新扫描') + '</button>' +
      '</div>';

    /* 引用统计不完整时的提示 */
    if (!state.refsOk && !state.scanning) {
      html += '<p class="fm-note">data/ 读取不完整，引用统计可能不准；「清理全部孤儿文件」已停用，避免误删。</p>';
    }

    /* 进度条 */
    if (state.progress) {
      var p = state.progress;
      var pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
      html += '<div class="fm-progress">' +
        '<div class="fm-progress-text" data-fm="ptext">' +
          esc(p.label || ('正在删除 ' + p.done + '/' + p.total)) + '</div>' +
        '<div class="fm-track"><i class="fm-fill" data-fm="pfill" style="width:' + pct + '%"></i></div>' +
        '</div>';
    }

    /* 主体 */
    if (state.error) {
      html += '<div class="fm-empty">' + esc(state.error) + '</div>';
    } else if (!total && state.scanning) {
      html += '<div class="fm-loading">正在扫描 ' + esc(FILE_DIR) + '/ 与 ' + esc(DATA_DIR) + '/ …</div>';
    } else if (!total) {
      html += '<div class="fm-empty is-empty">' + esc(FILE_DIR) + '/ 里还没有文件</div>';
    } else {
      html += '<div class="fm-scroll"><table class="fm-table">' +
        '<thead><tr><th>文件名</th><th>大小</th><th>引用情况</th><th class="fm-act-col">操作</th></tr></thead>' +
        '<tbody>' +
        rows.map(function (r, i) { return rowHtml(r, i); }).join('') +
        '</tbody></table></div>';
    }

    mount.innerHTML = html;
  }

  function paintProgress() {
    var mount = state.mount;
    var p = state.progress;
    if (!mount || !p) return;
    var txt = mount.querySelector('[data-fm="ptext"]');
    var fill = mount.querySelector('[data-fm="pfill"]');
    if (!txt && !fill) { render(); return; }
    if (txt) txt.textContent = p.label || ('正在删除 ' + p.done + '/' + p.total);
    if (fill) fill.style.width = (p.total ? Math.round((p.done / p.total) * 100) : 0) + '%';
  }

  /* ---------------- 删除 ---------------- */

  async function deleteOne(row) {
    if (state.busy || state.scanning) return;

    var question;
    if (row.refs.length) {
      var names = row.refs.map(function (k) { return state.titles.get(k) || k; }).join('、');
      question = '该文件正被 database 引用，删除后条目里的链接会失效。\n\n' +
        row.path + '\n引用栏目：' + names + '\n\n仍要删除这个文件吗？';
    } else {
      question = '确定删除 ' + row.path + '？\n\n这个文件没有被任何栏目引用。';
    }
    if (!window.confirm(question)) return;

    state.busy = true;
    state.progress = null;
    render();

    try {
      await state.api.ghDel(row.path, row.sha);
      log('已删除 ' + row.path + '（' + fmtSize(row.size) + '）', false);
    } catch (e) {
      log('删除失败 ' + row.path + '：' + errMsg(e), true);
    } finally {
      state.busy = false;
      await refresh();
    }
  }

  async function cleanOrphans() {
    if (state.busy || state.scanning) return;

    var targets = state.files.filter(function (r) { return r.orphan; });
    if (!targets.length) { log('没有孤儿文件需要清理', false); return; }
    if (!state.refsOk) { log('引用统计不完整，已停止批量清理', true); return; }

    var shown = targets.slice(0, MAX_LIST).map(function (r) { return '· ' + r.name; }).join('\n');
    var rest = targets.length > MAX_LIST ? '\n… 等 ' + (targets.length - MAX_LIST) + ' 个' : '';
    var okConfirm = window.confirm('确定删除下面 ' + targets.length + ' 个未被引用的文件？删除后无法恢复。\n\n' + shown + rest);
    if (!okConfirm) return;

    state.busy = true;
    state.progress = { done: 0, total: targets.length, label: '正在删除 0/' + targets.length };
    render();

    var ok = 0;
    var fails = [];

    for (var i = 0; i < targets.length; i++) {
      var r = targets[i];
      state.progress = { done: i, total: targets.length, label: '正在删除 ' + (i + 1) + '/' + targets.length + '：' + r.name };
      paintProgress();
      try {
        await state.api.ghDel(r.path, r.sha);
        ok++;
        log('已删除 ' + r.path, false);
      } catch (e) {
        fails.push(r.path + '（' + errMsg(e) + '）');
        log('删除失败 ' + r.path + '：' + errMsg(e), true);
      }
      state.progress = { done: i + 1, total: targets.length, label: '正在删除 ' + (i + 1) + '/' + targets.length + '：' + r.name };
      paintProgress();
    }

    state.busy = false;
    state.progress = {
      done: targets.length,
      total: targets.length,
      label: '已完成：成功 ' + ok + ' 个' + (fails.length ? '，失败 ' + fails.length + ' 个' : '')
    };
    log('孤儿清理完成：成功 ' + ok + ' 个' + (fails.length ? '，失败 ' + fails.length + ' 个' : ''), fails.length > 0);
    if (fails.length) log('失败文件：' + fails.join('；'), true);

    await refresh({ keepProgress: true });
  }

  /* ---------------- 事件 ---------------- */

  function onClick(e) {
    var btn = e.target && e.target.closest ? e.target.closest('button[data-act]') : null;
    if (!btn) return;
    var act = btn.getAttribute('data-act');
    if (act === 'del') {
      var i = Number(btn.getAttribute('data-i'));
      var row = state.files[i];
      if (row) deleteOne(row);
    } else if (act === 'clean') {
      cleanOrphans();
    } else if (act === 'refresh') {
      refresh();
    }
  }

  /* ---------------- 入口 ---------------- */

  function init(opts) {
    var o = opts || {};
    var mount = o.mount;
    if (!mount || !mount.nodeType) throw new TypeError('AdminFiles.init: 需要传入一个 DOM 容器 mount');
    var api = o.api;
    if (!api || typeof api.listDir !== 'function' || typeof api.ghGet !== 'function' || typeof api.ghDel !== 'function') {
      throw new TypeError('AdminFiles.init: api 需要 listDir / ghGet / ghDel 三个方法');
    }

    ensureCss();

    state.mount = mount;
    state.api = api;
    state.onLog = typeof o.onLog === 'function' ? o.onLog : null;
    state.files = [];
    state.titles = new Map();
    state.refsOk = true;
    state.busy = false;
    state.scanning = false;
    state.progress = null;
    state.error = '';

    mount.classList.add('fm');
    mount.innerHTML = '';

    if (!mount.__fmBound) {
      mount.addEventListener('click', onClick);
      mount.__fmBound = true;
    }

    render();
    return refresh();
  }

  window.AdminFiles = { init: init, refresh: refresh };
})();
