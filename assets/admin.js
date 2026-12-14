/* ============================================================
   admin.js —— 编辑端主逻辑
   依赖：GitHub REST Contents API、可选 assets/admin-files.js
   ============================================================ */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ESC[c]; }); }

  var LS = 'drowl_admin_cfg_v2';
  var cfg = { owner: 'rainogarfield-sudo', repo: 'rainogarfield-sudo.github.io', token: '', branch: 'main' };

  var modules = [];
  var currentMod = null;
  var store = {};        // { moduleId: [items] }
  var editIndex = -1;
  var pinnedLinks = [];  // 当前栏目的置顶入口

  /* ---------------- 基础 UI ---------------- */

  function msg(id, text, bad) {
    var el = $(id);
    el.textContent = text;
    el.className = 'a-msg' + (text ? (bad ? ' bad' : ' ok') : '');
    if (text) setTimeout(function () { if (el.textContent === text) el.textContent = ''; }, 5000);
  }

  function log(t, bad) {
    var box = $('log');
    box.textContent += (bad ? '✗ ' : '· ') + t + '\n';
    box.scrollTop = box.scrollHeight;
  }

  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  /* ---------------- 配置持久化 ---------------- */

  function loadCfg() {
    try {
      // 第二个参数兼容旧版 admin.html 存下的配置，token 不用重填
      var raw = localStorage.getItem(LS) || localStorage.getItem('owl-site-cfg');
      if (raw) {
        cfg = Object.assign(cfg, JSON.parse(raw));
        localStorage.setItem(LS, JSON.stringify(cfg));
      }
    } catch (e) { /* ignore */ }
    $('owner').value = cfg.owner || '';
    $('repo').value = cfg.repo || '';
    $('token').value = cfg.token || '';
  }

  function saveCfg() {
    cfg.owner = $('owner').value.trim();
    cfg.repo = $('repo').value.trim();
    cfg.token = $('token').value.trim();
    localStorage.setItem(LS, JSON.stringify(cfg));
  }

  /* ---------------- GitHub API ---------------- */

  function apiBase() { return 'https://api.github.com/repos/' + cfg.owner + '/' + cfg.repo; }

  function headers() {
    return {
      'Authorization': 'Bearer ' + cfg.token,
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    };
  }

  async function ghGet(path) {
    var r = await fetch(apiBase() + '/contents/' + path + '?ref=' + (cfg.branch || 'main') + '&t=' + Date.now(), { headers: headers() });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(r.status + ' ' + (await r.text()).slice(0, 200));
    return r.json();
  }

  async function listDir(path) {
    var r = await fetch(apiBase() + '/contents/' + path + '?ref=' + (cfg.branch || 'main') + '&t=' + Date.now(), { headers: headers() });
    if (r.status === 404) return [];
    if (!r.ok) throw new Error(r.status + ' ' + (await r.text()).slice(0, 200));
    var arr = await r.json();
    if (!Array.isArray(arr)) return [];
    return arr.map(function (x) {
      return { name: x.name, path: x.path, size: x.size, sha: x.sha, type: x.type };
    });
  }

  async function ghPut(path, content, message, base64) {
    var sha = null;
    try { var cur = await ghGet(path); if (cur) sha = cur.sha; } catch (e) { /* ignore */ }

    var body = { message: message, content: base64 ? content : b64enc(content), branch: cfg.branch || 'main' };
    if (sha) body.sha = sha;

    var r = await fetch(apiBase() + '/contents/' + path, {
      method: 'PUT',
      headers: Object.assign({}, headers(), { 'Content-Type': 'application/json' }),
      body: JSON.stringify(body)
    });
    if (!r.ok) throw new Error(r.status + ' ' + (await r.text()).slice(0, 300));
    return r.json();
  }

  async function ghDel(path, sha) {
    var r = await fetch(apiBase() + '/contents/' + path, {
      method: 'DELETE',
      headers: Object.assign({}, headers(), { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ message: 'Delete ' + path, sha: sha, branch: cfg.branch || 'main' })
    });
    if (!r.ok) throw new Error(r.status + ' ' + (await r.text()).slice(0, 300));
  }

  function b64enc(str) {
    var bytes = new TextEncoder().encode(str);
    var bin = '';
    for (var i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(bin);
  }

  function b64dec(b64) {
    var bin = atob(String(b64).replace(/\s/g, ''));
    var bytes = Uint8Array.from(bin, function (c) { return c.charCodeAt(0); });
    return new TextDecoder().decode(bytes);
  }

  function b64fromBuf(buf) {
    var bytes = new Uint8Array(buf);
    var bin = '';
    for (var i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(bin);
  }

  /* ---------------- 字段定义 ---------------- */

  var FIELDS = {
    calendar: [
      { k: 'title', label: '标题', type: 'text', req: true },
      { k: 'start', label: '开始时间（24 小时制，精确到分钟）', type: 'datetime-local', req: true },
      { k: 'end', label: '结束时间（可空）', type: 'datetime-local' },
      { k: 'place', label: '地点', type: 'text' },
      { k: 'url', label: '相关链接', type: 'url', ph: 'https://…' },
      { k: 'note', label: '备注（超过 140 字会自动折叠）', type: 'textarea' },
      { k: 'tags', label: '标签（逗号分隔）', type: 'text', ph: '考试, 讲座' }
    ],
    links: [
      { k: 'date', label: '日期（可空）', type: 'date' },
      { k: 'title', label: '标题', type: 'text', req: true },
      { k: 'url', label: '网址（可空）', type: 'url', ph: 'https://…' },
      { k: 'path', label: '仓库内文件（可空，上传后自动填）', type: 'text', ph: 'files/xxx.pdf' },
      { k: 'size', label: '文件大小（字节，自动填）', type: 'number' },
      { k: 'source', label: '来源（学习通 / 教务处 / 今日校园…）', type: 'text' },
      { k: 'deadline', label: '截止日期（可空）', type: 'date' },
      { k: 'note', label: '一句话注释', type: 'textarea' },
      { k: 'tags', label: '标签（逗号分隔）', type: 'text' }
    ],
    files: [
      { k: 'title', label: '标题', type: 'text', req: true },
      { k: 'subject', label: '分组 / 学科（相同分组会聚在一起）', type: 'text', ph: '高数 / 大英 / 通识' },
      { k: 'path', label: '仓库内路径（上传后自动填）', type: 'text', ph: 'files/xxx.pdf' },
      { k: 'url', label: '外部链接（网盘等，可空）', type: 'url', ph: 'https://…' },
      { k: 'size', label: '文件大小（字节，自动填）', type: 'number' },
      { k: 'note', label: '说明', type: 'textarea' },
      { k: 'tags', label: '标签（逗号分隔）', type: 'text' }
    ],
    list: [
      { k: 'title', label: '标题', type: 'text', req: true },
      { k: 'summary', label: '摘要', type: 'textarea' },
      { k: 'date', label: '日期', type: 'date' },
      { k: 'link', label: '外链', type: 'url', ph: 'https://…' },
      { k: 'cover', label: '封面图路径', type: 'text', ph: 'images/xxx.webp' },
      { k: 'tags', label: '标签（逗号分隔）', type: 'text' }
    ],
    page: [
      { k: 'title', label: '页面标题（仅给编辑器看，可不填）', type: 'text' },
      { k: 'content', label: '页面内容（HTML）', type: 'textarea-big' }
    ]
  };

  function fieldsFor(mod) {
    return FIELDS[mod.type || 'list'] || FIELDS.list;
  }

  /* ---------------- 表单渲染 ---------------- */

  function renderForm(mod) {
    var box = $('form');
    var fields = fieldsFor(mod);
    editIndex = -1;

    var html = fields.map(function (f) {
      var id = 'f_' + f.k;
      var label = '<label>' + esc(f.label) + (f.req ? ' <span style="color:var(--bad)">*</span>' : '') + '</label>';

      if (f.type === 'textarea' || f.type === 'textarea-big') {
        return '<label>' + esc(f.label) + (f.req ? ' *' : '')
          + '<textarea id="' + id + '"' + (f.type === 'textarea-big' ? ' style="min-height:180px;font-family:ui-monospace,monospace"' : '')
          + ' placeholder="' + esc(f.ph || '') + '"></textarea></label>';
      }
      return '<label>' + esc(f.label) + (f.req ? ' *' : '')
        + '<input id="' + id + '" type="' + f.type + '" placeholder="' + esc(f.ph || '') + '"></label>';
    }).join('');

    box.innerHTML = html;

    if (mod.type === 'list') {
      var dateEl = $('f_date');
      if (dateEl) dateEl.value = today();
    }

    $('addBtn').textContent = '添加到列表';
  }

  function readForm(mod) {
    var fields = fieldsFor(mod);
    var out = {};
    var missing = [];

    fields.forEach(function (f) {
      var el = $('f_' + f.k);
      if (!el) return;
      var v = el.value.trim();
      if (!v) return;

      if (f.k === 'tags') {
        out.tags = v.split(/[,，、]/).map(function (s) { return s.trim(); }).filter(Boolean);
      } else if (f.k === 'size') {
        out.size = Number(v) || 0;
      } else {
        out[f.k] = v;
      }
    });

    fields.forEach(function (f) {
      if (f.req && !out[f.k]) missing.push(f.label);
    });

    if (missing.length) throw new Error('还差：' + missing.join('、'));

    return out;
  }

  function fillForm(it) {
    var fields = fieldsFor(currentMod);
    fields.forEach(function (f) {
      var el = $('f_' + f.k);
      if (!el) return;
      var v = it[f.k];
      if (f.k === 'tags') el.value = (it.tags || []).join(', ');
      else el.value = (v == null ? '' : v);
    });
  }

  /* ---------------- 列表 ---------------- */

  function items() {
    if (!store[currentMod.id]) store[currentMod.id] = [];
    return store[currentMod.id];
  }

  function renderList() {
    var arr = items();
    $('listCount').textContent = arr.length ? arr.length + ' 条' : '空';

    if (currentMod.type === 'page') {
      // page 类型没有列表，只有一个"内容"
      $('items').innerHTML = '<div class="a-empty">这个栏目是单页，填完内容点「保存页面」即可。</div>';
      return;
    }

    if (!arr.length) {
      $('items').innerHTML = '<div class="a-empty">还没有条目。填好上面，点「添加到列表」。</div>';
      return;
    }

    $('items').innerHTML = arr.map(function (it, i) {
      return '<div class="a-item' + (i === editIndex ? ' editing' : '') + '" data-i="' + i + '">'
        + '<span class="t" title="' + esc(it.title) + '">' + esc(it.title || '(无标题)') + '</span>'
        + '<span class="n">#' + (i + 1) + '</span>'
        + '<button type="button" class="a-ico' + (it.pinned ? ' on' : '') + '" data-act="pin" title="置顶">★</button>'
        + '<button type="button" class="a-ico" data-act="up" title="上移">↑</button>'
        + '<button type="button" class="a-ico" data-act="down" title="下移">↓</button>'
        + '<button type="button" class="a-ico" data-act="edit" title="编辑">✎</button>'
        + '<button type="button" class="a-ico" data-act="del" title="删除">✕</button>'
        + '</div>';
    }).join('');
  }

  $('items').addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    var row = b.closest('.a-item');
    var i = Number(row.dataset.i);
    var arr = items();
    var act = b.dataset.act;

    if (act === 'pin') { arr[i].pinned = !arr[i].pinned; renderList(); return; }
    if (act === 'up' && i > 0) { var t1 = arr[i - 1]; arr[i - 1] = arr[i]; arr[i] = t1; renderList(); return; }
    if (act === 'down' && i < arr.length - 1) { var t2 = arr[i + 1]; arr[i + 1] = arr[i]; arr[i] = t2; renderList(); return; }

    if (act === 'edit') {
      editIndex = i;
      fillForm(arr[i]);
      $('addBtn').textContent = '保存修改';
      renderList();
      $('form').scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }

    if (act === 'del') {
      if (!confirm('删除「' + (arr[i].title || '无标题') + '」？\n（只删本地列表，重新发布后网站才会变）')) return;
      var removed = arr.splice(i, 1)[0];
      if (editIndex === i) { editIndex = -1; renderForm(currentMod); }
      renderList();
      log('已从本地列表移除：' + (removed.title || '无标题'));
    }
  });

  /* ---------------- 添加 / 编辑 ---------------- */

  $('addBtn').addEventListener('click', function () {
    try {
      var data = readForm(currentMod);

      if (currentMod.type === 'page') {
        store[currentMod.id] = [data];
        renderList();
        msg('formMsg', '内容已就绪，点下面的「发布到网站」保存');
        return;
      }

      var arr = items();
      if (editIndex >= 0) {
        arr[editIndex] = Object.assign({}, arr[editIndex], data);
        log('已修改：' + (data.title || ''));
        editIndex = -1;
        $('addBtn').textContent = '添加到列表';
        renderForm(currentMod);
      } else {
        arr.push(data);
        log('已加入本地列表：' + (data.title || ''));
        renderForm(currentMod);
      }
      renderList();
      msg('formMsg', '已保存到本地列表');
    } catch (e) {
      msg('formMsg', e.message, true);
    }
  });

  $('resetBtn').addEventListener('click', function () {
    renderForm(currentMod);
    msg('formMsg', '');
  });

  /* ---------------- 栏目切换 ---------------- */

  $('mod').addEventListener('change', function () {
    var id = $('mod').value;
    currentMod = modules.filter(function (m) { return m.id === id; })[0] || modules[0];
    renderForm(currentMod);
    renderList();
    renderPinnedEditor();
  });

  /* ---------------- 载入 / 清空 ---------------- */

  $('loadBtn').addEventListener('click', async function () {
    saveCfg();
    if (!cfg.token) { msg('loadMsg', '先填 token', true); return; }
    msg('loadMsg', '读取中…');

    try {
      var f = await ghGet('data/' + currentMod.id + '.json');
      if (!f) throw new Error('仓库里还没有 data/' + currentMod.id + '.json');

      var text = b64dec(f.content);
      var data = JSON.parse(text);

      store[currentMod.id] = Array.isArray(data) ? data : [data];
      renderList();
      msg('loadMsg', '已载入 ' + store[currentMod.id].length + ' 条');
      log('载入 data/' + currentMod.id + '.json');
    } catch (e) {
      msg('loadMsg', e.message, true);
    }
  });

  $('clearBtn').addEventListener('click', function () {
    if (!confirm('清空本栏目在当前浏览器里的草稿？（不影响网站，除非你再发布）')) return;
    store[currentMod.id] = [];
    renderList();
    log('已清空本地草稿：' + currentMod.id);
  });

  /* ---------------- 发布 ---------------- */

  $('pubBtn').addEventListener('click', async function () {
    saveCfg();
    if (!cfg.token) { msg('pubMsg', '先填 token 并保存', true); return; }

    var arr = items();
    var payload;

    if (currentMod.type === 'page') {
      if (!arr.length || !arr[0].content) { msg('pubMsg', '页面内容为空', true); return; }
      payload = { title: arr[0].title || currentMod.title, content: arr[0].content };
    } else {
      if (!confirm('把这 ' + arr.length + ' 条发布到「' + currentMod.title + '」？\n会整体覆盖 data/' + currentMod.id + '.json')) return;
      payload = arr.map(function (it, i) { it.order = i + 1; return it; });
    }

    $('pubBtn').disabled = true;
    msg('pubMsg', '发布中…');

    try {
      await ghPut('data/' + currentMod.id + '.json', JSON.stringify(payload, null, 2),
        'Update ' + currentMod.id + ' (' + (Array.isArray(payload) ? payload.length : 1) + ' items)');
      msg('pubMsg', '已发布，约 30 秒后生效');
      log('发布成功：data/' + currentMod.id + '.json');
    } catch (e) {
      msg('pubMsg', e.message, true);
      log('发布失败：' + e.message, true);
    } finally {
      $('pubBtn').disabled = false;
    }
  });

  /* ---------------- 置顶入口 ---------------- */

  function renderPinnedEditor() {
    var box = $('pinEditor');
    var links = (currentMod && currentMod.pinnedLinks) || [];
    pinnedLinks = links.map(function (l) { return Object.assign({}, l); });

    if (!pinnedLinks.length) {
      box.innerHTML = '<div class="a-empty">这个栏目还没有固定入口。</div>';
      return;
    }
    paintPins();
  }

  function paintPins() {
    var box = $('pinEditor');
    box.innerHTML = pinnedLinks.map(function (l, i) {
      return '<div class="a-pin" data-i="' + i + '">'
        + '<input data-f="label" value="' + esc(l.label || '') + '" placeholder="名称（学分查询）">'
        + '<input data-f="url" value="' + esc(l.url || '') + '" placeholder="https://…">'
        + '<input data-f="note" value="' + esc(l.note || '') + '" placeholder="说明（可空）">'
        + '<button type="button" class="a-ico" data-act="delpin">✕</button>'
        + '</div>';
    }).join('');
  }

  $('pinEditor').addEventListener('input', function (e) {
    var inp = e.target.closest('input');
    if (!inp) return;
    var row = inp.closest('.a-pin');
    var i = Number(row.dataset.i);
    if (!pinnedLinks[i]) return;
    pinnedLinks[i][inp.dataset.f] = inp.value;
  });

  $('pinEditor').addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    var i = Number(b.closest('.a-pin').dataset.i);
    pinnedLinks.splice(i, 1);
    paintPins();
  });

  $('pinAdd').addEventListener('click', function () {
    pinnedLinks.push({ label: '', url: '', note: '' });
    paintPins();
  });

  $('pinSave').addEventListener('click', async function () {
    saveCfg();
    if (!cfg.token) { msg('pinMsg', '先填 token', true); return; }

    var clean = pinnedLinks.filter(function (l) { return (l.label || '').trim() || (l.url || '').trim(); });
    currentMod.pinnedLinks = clean;

    var cfgFile = { meta: metaOf(), modules: modules };
    $('pinSave').disabled = true;
    msg('pinMsg', '保存中…');

    try {
      await ghPut('data/modules.json', JSON.stringify(cfgFile, null, 2), 'Update pinned links for ' + currentMod.id);
      msg('pinMsg', '已保存，约 30 秒后生效');
      log('保存固定入口：' + currentMod.id + '（' + clean.length + ' 个）');
    } catch (e) {
      msg('pinMsg', e.message, true);
      log('保存失败：' + e.message, true);
    } finally {
      $('pinSave').disabled = false;
    }
  });

  var metaCache = {};
  function metaOf() { return metaCache; }

  /* ---------------- 文件上传 ---------------- */

  function safeName(name) {
    return String(name).replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim();
  }

  $('uploadBtn').addEventListener('click', async function () {
    saveCfg();
    if (!cfg.token) { msg('upMsg', '先填 token', true); return; }

    var input = $('fileInput');
    var files = Array.prototype.slice.call(input.files || []);
    if (!files.length) { msg('upMsg', '先选文件', true); return; }

    var big = files.filter(function (f) { return f.size > 20 * 1024 * 1024; });
    if (big.length) {
      msg('upMsg', '超过 20 MB：' + big.map(function (f) { return f.name; }).join('、') + '，请改用 Releases 或外链', true);
      return;
    }

    $('uploadBtn').disabled = true;

    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      var name = safeName(f.name);
      var path = 'files/' + name;
      msg('upMsg', '上传中 ' + (i + 1) + '/' + files.length + '：' + name);

      try {
        var buf = await f.arrayBuffer();
        await ghPut(path, b64fromBuf(buf), 'Upload ' + name, true);
        log('已上传 ' + path + '（' + (f.size / 1024).toFixed(0) + ' KB）');

        // 自动填进 database 表单
        if (currentMod && currentMod.type === 'files') {
          var p = $('f_path'); if (p) p.value = path;
          var s = $('f_size'); if (s) s.value = f.size;
          var t = $('f_title');
          if (t && !t.value.trim()) t.value = name.replace(/\.[^.]+$/, '');
        }
      } catch (e) {
        log('上传失败 ' + name + '：' + e.message, true);
      }
    }

    msg('upMsg', '上传结束');
    $('uploadBtn').disabled = false;
    input.value = '';
    if (window.AdminFiles) window.AdminFiles.refresh();
  });

  /* ---------------- 启动 ---------------- */

  async function boot() {
    loadCfg();

    $('saveCfg').addEventListener('click', function () {
      saveCfg();
      msg('cfgMsg', '已保存在本机浏览器');
    });

    $('testBtn').addEventListener('click', async function () {
      saveCfg();
      msg('cfgMsg', '连接中…');
      try {
        var r = await fetch(apiBase(), { headers: headers() });
        if (!r.ok) throw new Error(r.status + ' ' + (await r.text()).slice(0, 160));
        var d = await r.json();
        msg('cfgMsg', '连接成功：' + d.full_name);
        log('GitHub 连接正常：' + d.full_name);
      } catch (e) {
        msg('cfgMsg', '失败：' + e.message, true);
      }
    });

    // 载入模块配置（公开文件，不需要 token）
    try {
      var r = await fetch('data/modules.json?t=' + Date.now(), { cache: 'no-store' });
      var cfgFile = await r.json();
      metaCache = cfgFile.meta || {};
      modules = cfgFile.modules || [];
    } catch (e) {
      modules = [{ id: 'calendar', title: 'calendar', type: 'calendar' }];
      log('读不到 data/modules.json，用默认栏目', true);
    }

    if (!modules.length) modules = [{ id: 'calendar', title: 'calendar', type: 'calendar' }];

    $('mod').innerHTML = modules.map(function (m) {
      return '<option value="' + esc(m.id) + '">' + esc(m.title) + '（' + esc(m.type || 'list') + '）</option>';
    }).join('');

    // 支持 admin.html?mod=database 直接打开某个栏目
    var qmod = new URLSearchParams(location.search).get('mod');
    var pick = null;
    if (qmod) {
      for (var qi = 0; qi < modules.length; qi++) {
        if (modules[qi].id === qmod) { pick = modules[qi]; break; }
      }
    }
    currentMod = pick || modules[0];
    $('mod').value = currentMod.id;
    renderForm(currentMod);
    renderList();
    renderPinnedEditor();

    // 文件管理面板
    if (window.AdminFiles && typeof window.AdminFiles.init === 'function') {
      window.AdminFiles.init({
        mount: $('filesPanel'),
        api: { listDir: listDir, ghGet: ghGet, ghDel: ghDel },
        onLog: function (t, bad) { log(t, bad); }
      });
    } else {
      $('filesPanel').innerHTML = '<div class="a-empty">文件管理组件未加载（assets/admin-files.js）。</div>';
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
