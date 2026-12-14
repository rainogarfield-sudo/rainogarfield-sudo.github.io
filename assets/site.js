/* ============================================================
   Dr. Owl · 前端运行时
   契约见 CONTRACT.md
   ============================================================ */
(function () {
  'use strict';

  /* ---------------- 基础工具 ---------------- */

  var $ = function (id) { return document.getElementById(id); };

  var ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ESC_MAP[c]; }); }

  function getJSON(path) {
    return fetch(path, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error(path + ' -> ' + r.status);
      return r.json();
    });
  }

  function fmtSize(n) {
    var b = Number(n) || 0;
    if (b <= 0) return '';
    if (b < 1024) return b + ' B';
    if (b < 1048576) return (b / 1024).toFixed(b < 10240 ? 1 : 0) + ' KB';
    return (b / 1048576).toFixed(1) + ' MB';
  }

  var DOW = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  function parseTime(s) {
    if (!s) return null;
    var t = Date.parse(String(s).replace(' ', 'T'));
    return isFinite(t) ? new Date(t) : null;
  }

  function fmtDate(s) {
    var d = parseTime(s);
    if (!d) return String(s || '');
    return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + DOW[d.getDay()];
  }

  function todayStr() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  // 剩余天数：今天 0，未来正数，过去负数
  function daysLeft(dateStr) {
    var d = parseTime(dateStr);
    if (!d) return null;
    var a = new Date(); a.setHours(0, 0, 0, 0);
    var b = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    return Math.round((b - a) / 86400000);
  }

  function sortItems(a, b) {
    return (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0)
      || Number(a.order == null ? 999 : a.order) - Number(b.order == null ? 999 : b.order)
      || (parseTime(b.start || b.date) || 0) - (parseTime(a.start || a.date) || 0);
  }

  /* ---------------- 折叠组件（契约） ---------------- */

  window.SiteUI = window.SiteUI || {};

  window.SiteUI.clamp = function (mount, text, chars, lines) {
    var s = String(text == null ? '' : text);
    var limit = chars || 140;
    var p = document.createElement('p');
    p.className = 'clamp';
    if (lines) p.style.setProperty('-webkit-line-clamp', String(lines));
    p.textContent = s;
    mount.appendChild(p);

    if (s.length > limit) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'viewmore';
      b.textContent = 'view more';
      b.addEventListener('click', function () {
        var open = p.classList.toggle('open');
        b.textContent = open ? '收起' : 'view more';
      });
      mount.appendChild(b);
    }
    return mount;
  };

  /* ---------------- 搜索 / 标签工具条 ---------------- */

  function buildTools(items, state, onChange, opts) {
    opts = opts || {};
    var hay = opts.hay || function (it) {
      return [it.title, it.note, it.summary, it.source, it.subject, it.place].filter(Boolean).join(' ');
    };

    var bar = document.createElement('div');
    bar.className = 'bar';

    var input = document.createElement('input');
    input.type = 'search';
    input.placeholder = opts.placeholder || '搜索标题或说明…';
    input.value = state.q || '';
    input.addEventListener('input', function () {
      state.q = input.value.trim().toLowerCase();
      onChange();
    });
    bar.appendChild(input);

    var tags = [];
    items.forEach(function (it) {
      (it.tags || []).forEach(function (t) { if (t && tags.indexOf(t) < 0) tags.push(t); });
    });

    tags.slice(0, 8).forEach(function (t) {
      var c = document.createElement('button');
      c.type = 'button';
      c.className = 'chip' + (state.tag === t ? ' on' : '');
      c.textContent = '#' + t;
      c.addEventListener('click', function () {
        state.tag = state.tag === t ? '' : t;
        Array.prototype.forEach.call(bar.querySelectorAll('.chip'), function (x) {
          x.classList.toggle('on', x.textContent === '#' + state.tag);
        });
        onChange();
      });
      bar.appendChild(c);
    });

    return bar;
  }

  function matches(it, state, hay) {
    if (state.tag && (it.tags || []).indexOf(state.tag) < 0) return false;
    if (!state.q) return true;
    return hay(it).toLowerCase().indexOf(state.q) >= 0;
  }

  /* ---------------- 渲染器：links（activity / competition） ---------------- */

  window.SiteRender = window.SiteRender || {};

  window.SiteRender.links = function (items, mount) {
    var state = { q: '', tag: '' };
    var hay = function (it) {
      return [it.title, it.note, it.source, it.date, it.deadline].filter(Boolean).join(' ');
    };

    var tools = $('tools');
    var bar = buildTools(items, state, paint, { hay: hay, placeholder: '搜索活动或竞赛…' });
    tools.appendChild(bar);

    var box = document.createElement('div');
    mount.appendChild(box);

    function dateTag(it) {
      if (!it.date) return '';
      return '<span class="l-date">' + esc(it.date) + '</span>';
    }

    function fileBtn(it) {
      if (!it.path) return '';
      return '<a class="l-file" href="' + esc(it.path) + '" target="_blank" rel="noopener" download>' +
        '\u2193 \u9644\u4EF6' + (it.size ? ' ' + esc(fmtSize(it.size)) : '') + '</a>';
    }

    function due(it) {
      if (!it.deadline) return '';
      var n = daysLeft(it.deadline);
      if (n === null) return '<span class="l-due">' + esc(it.deadline) + '</span>';
      var cls = n < 0 ? ' over' : (n <= 7 ? ' soon' : '');
      var txt = n < 0 ? '已截止' : (n === 0 ? '今天截止' : n + ' 天后截止');
      return '<span class="l-due' + cls + '" title="' + esc(it.deadline) + '">' + txt + '</span>';
    }

    function paint() {
      var shown = items.filter(function (it) { return matches(it, state, hay); });
      if (!shown.length) {
        box.innerHTML = '<div class="empty">这里还没有内容。</div>';
        return;
      }
      box.innerHTML = '<div class="l-list">' + shown.map(function (it) {
        var title = esc(it.title || '(无标题)');
        var head = it.url
          ? '<a class="l-title" href="' + esc(it.url) + '" target="_blank" rel="noopener">' + title + '</a>'
          : '<span class="l-title">' + title + '</span>';

        return '<div class="l-item">'
          + '<div class="l-head">'
          + (it.pinned ? '<span class="pin">★</span>' : '')
          + head
          + (it.source ? '<span class="l-src">' + esc(it.source) + '</span>' : '')
          + dateTag(it)
          + due(it)
          + fileBtn(it)
          + '</div>'
          + (it.note ? '<p class="l-note">' + esc(it.note).slice(0, 220) + '</p>' : '')
          + ((it.tags && it.tags.length)
            ? '<div class="l-tags">' + it.tags.map(function (t) { return '#' + esc(t); }).join(' ') + '</div>'
            : '')
          + '</div>';
      }).join('') + '</div>';

      // 长 note 用统一折叠
      Array.prototype.forEach.call(box.querySelectorAll('.l-note'), function (p) {
        if (p.textContent.length > 140) {
          var full = p.textContent;
          p.textContent = full;
          p.classList.add('clamp');
          var b = document.createElement('button');
          b.type = 'button';
          b.className = 'viewmore';
          b.textContent = 'view more';
          b.addEventListener('click', function () {
            var open = p.classList.toggle('open');
            b.textContent = open ? '收起' : 'view more';
          });
          p.parentNode.insertBefore(b, p.nextSibling);
        }
      });
    }

    paint();
  };

  /* ---------------- 渲染器：files（database） ---------------- */

  window.SiteRender.files = function (items, mount) {
    var state = { q: '', tag: '' };
    var hay = function (it) {
      return [it.title, it.note, it.subject, it.group, (it.tags || []).join(' ')].filter(Boolean).join(' ');
    };

    var tools = $('tools');
    var hint = ({ campus: '搜教务、课程、活动…', competition: '搜竞赛名或关键词…' })[window.__currentMod] || '搜索资料名或学科…';
    tools.appendChild(buildTools(items, state, paint, { hay: hay, placeholder: hint }));

    var box = document.createElement('div');
    mount.appendChild(box);

    function actions(it) {
      var out = [];
      if (it.path) {
        out.push('<a class="f-btn" href="' + esc(it.path) + '" target="_blank" rel="noopener" download>下载</a>');
      }
      if (it.url) {
        out.push('<a class="f-btn" href="' + esc(it.url) + '" target="_blank" rel="noopener">打开链接</a>');
      }
      return out.join('');
    }

    function paint() {
      var shown = items.filter(function (it) { return matches(it, state, hay); });
      if (!shown.length) {
        box.innerHTML = '<div class="empty">这里还没有资料。</div>';
        return;
      }

      // 按学科分组（组的先后由组内最小 order 决定，order 相同再按拼音）
      var groups = {};
      var minOrder = {};
      shown.forEach(function (it) {
        var k = String(it.subject || it.group || '').trim() || '未分类';
        (groups[k] = groups[k] || []).push(it);
        var o = Number(it.order);
        if (!isFinite(o)) o = 999;
        if (minOrder[k] === undefined || o < minOrder[k]) minOrder[k] = o;
      });

      var keys = Object.keys(groups).sort(function (a, b) {
        if (a === '未分类') return 1;
        if (b === '未分类') return -1;
        var d = minOrder[a] - minOrder[b];
        return d !== 0 ? d : a.localeCompare(b, 'zh');
      });

      box.innerHTML = keys.map(function (k) {
        var rows = groups[k].slice().sort(sortItems).map(function (it) {
          return '<div class="f-row">'
            + '<div class="f-name" title="' + esc(it.title) + '">'
            + (it.pinned ? '<span class="pin">★</span>' : '')
            + esc(it.title || '(无标题)')
            + (it.kind === 'link' ? ' <span class="l-src">链接</span>' : '')
            + '</div>'
            + '<div class="f-note">' + esc(it.note || '') + '</div>'
            + '<div class="f-size">' + esc(fmtSize(it.size)) + '</div>'
            + '<div class="f-acts">' + actions(it) + '</div>'
            + '</div>';
        }).join('');

        return '<section class="f-group">'
          + '<h2 class="f-ghead">' + esc(k) + '<span class="f-count">' + groups[k].length + '</span></h2>'
          + rows
          + '</section>';
      }).join('');
    }

    paint();
  };

  /* ---------------- 渲染器：cards（other / 通用） ---------------- */

  window.SiteRender.cards = function (items, mount) {
    var state = { q: '', tag: '' };
    var hay = function (it) { return [(it.title || ''), (it.summary || ''), (it.tags || []).join(' ')].join(' '); };

    $('tools').appendChild(buildTools(items, state, paint, { hay: hay }));

    var box = document.createElement('div');
    mount.appendChild(box);

    function card(it) {
      var cover = it.cover ? '<img class="cover" src="' + esc(it.cover) + '" alt="" loading="lazy">' : '';
      var inner = cover
        + '<h3>' + (it.pinned ? '<span class="pin">★</span>' : '') + esc(it.title) + '</h3>'
        + (it.summary ? '<p>' + esc(it.summary) + '</p>' : '')
        + '<div class="meta">'
        + (it.date ? '<span>' + esc(it.date) + '</span>' : '')
        + (it.tags || []).map(function (t) { return '<span>#' + esc(t) + '</span>'; }).join('')
        + (it.link ? '<span>查看原文 →</span>' : '')
        + '</div>';

      return it.link
        ? '<a class="card" href="' + esc(it.link) + '" target="_blank" rel="noopener">' + inner + '</a>'
        : '<div class="card">' + inner + '</div>';
    }

    function paint() {
      var shown = items.filter(function (it) { return matches(it, state, hay); });
      if (!shown.length) { box.innerHTML = '<div class="empty">这里还没有内容。</div>'; return; }
      box.innerHTML = '<div class="list">' + shown.map(card).join('') + '</div>';
    }

    paint();
  };

  /* ---------------- 日历降级（calendar.js 缺失时） ---------------- */

  function renderAgendaFallback(items, mount) {
    var d = document.createElement('div');
    d.className = 'empty';
    d.textContent = '日历组件未加载（assets/calendar.js），先按列表显示。';
    mount.appendChild(d);

    if (!items.length) {
      var e = document.createElement('div');
      e.className = 'empty';
      e.textContent = '这里还没有内容。';
      mount.appendChild(e);
      return;
    }

    var groups = {};
    items.slice().sort(function (a, b) {
      return (parseTime(a.start) || 0) - (parseTime(b.start) || 0);
    }).forEach(function (it) {
      var d0 = parseTime(it.start);
      var k = d0 ? (d0.getFullYear() + '-' + String(d0.getMonth() + 1).padStart(2, '0') + '-' + String(d0.getDate()).padStart(2, '0')) : '未定日期';
      (groups[k] = groups[k] || []).push(it);
    });

    var wrap = document.createElement('div');
    wrap.className = 'c-agenda';

    Object.keys(groups).forEach(function (k) {
      var sec = document.createElement('div');
      sec.className = 'c-agroup';
      sec.innerHTML = '<h3 class="c-gtitle">' + esc(fmtDate(k)) + '</h3>';

      groups[k].forEach(function (it) {
        var t = parseTime(it.start);
        var hhmm = t ? (String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0')) : '';
        var row = document.createElement('div');
        row.className = 'c-row';
        row.innerHTML = '<div class="c-time">' + esc(hhmm) + '</div>'
          + '<div class="c-body">'
          + '<div class="c-etitle">' + esc(it.title) + '</div>'
          + (it.place ? '<div class="c-meta"><span>' + esc(it.place) + '</span></div>' : '')
          + '</div>';

        if (it.note) {
          var holder = document.createElement('div');
          window.SiteUI.clamp(holder, it.note, 140, 4);
          row.querySelector('.c-body').appendChild(holder);
        }
        if (it.url) {
          var a = document.createElement('a');
          a.href = it.url;
          a.target = '_blank';
          a.rel = 'noopener';
          a.className = 'viewmore';
          a.textContent = '相关链接 →';
          row.querySelector('.c-body').appendChild(a);
        }
        sec.appendChild(row);
      });

      wrap.appendChild(sec);
    });

    mount.appendChild(wrap);
  }

  /* ---------------- 启动 ---------------- */

  var meta = { siteTitle: 'Dr. Owl', siteDesc: '', footer: '' };
  var modules = [];
  var active = '';

  function renderPinned(mod) {
    var box = $('pinned');
    var links = (mod && mod.pinnedLinks) || [];
    if (!links.length) { box.hidden = true; box.innerHTML = ''; return; }

    box.hidden = false;
    box.innerHTML = links.map(function (l) {
      return '<a class="p-card" href="' + esc(l.url || '#') + '" target="_blank" rel="noopener">'
        + '<span class="p-arrow">→</span>'
        + '<span class="p-label">' + esc(l.label || '入口') + '</span>'
        + (l.note ? '<span class="p-note">' + esc(l.note) + '</span>' : '')
        + '</a>';
    }).join('');
  }

  function clearBody() {
    $('tools').innerHTML = '';
    $('main').innerHTML = '';
  }

  function show(id) {
    var mod = modules.filter(function (m) { return m.id === id; })[0] || modules[0];
    if (!mod) return;

    active = mod.id;
    Array.prototype.forEach.call($('tabs').children, function (b) {
      b.classList.toggle('on', b.dataset.id === mod.id);
    });

    renderPinned(mod);
    clearBody();
    $('main').innerHTML = '<div class="empty">加载中…</div>';

    var type = mod.type || 'list';

    if (type === 'page') {
      getJSON('data/' + mod.id + '.json').then(function (d) {
        $('main').innerHTML = '<article class="page">' + (d.content || '<p>（这里还没写内容）</p>') + '</article>';
      }).catch(function () {
        $('main').innerHTML = '<div class="err">读不到 data/' + esc(mod.id) + '.json</div>';
      });
      return;
    }

    window.__currentMod = mod.id;
    getJSON('data/' + mod.id + '.json').then(function (list) {
      var items = Array.isArray(list) ? list.slice().sort(sortItems) : [];
      clearBody();

      if (type === 'calendar') {
        if (window.SiteRender && typeof window.SiteRender.calendar === 'function') {
          window.SiteRender.calendar(items, $('main'), { mode: 'month' });
        } else {
          renderAgendaFallback(items, $('main'));
        }
        return;
      }

      if (type === 'links') {
        window.SiteRender.links(items, $('main'));
        return;
      }

      if (type === 'files') {
        window.SiteRender.files(items, $('main'));
        return;
      }

      window.SiteRender.cards(items, $('main'));
    }).catch(function () {
      clearBody();
      $('main').innerHTML = '<div class="empty">这里还没有内容。</div>';
    });
  }

  function boot() {
    getJSON('data/modules.json').then(function (cfg) {
      meta = Object.assign(meta, cfg.meta || {});
      modules = (cfg.modules || []).slice().sort(function (a, b) {
        return (a.order == null ? 99 : a.order) - (b.order == null ? 99 : b.order);
      });

      if (meta.logo) { $('siteLogo').src = meta.logo; $('siteLogo').hidden = false; }
      $('siteTitle').textContent = meta.siteTitle || 'Dr. Owl';
      document.title = meta.siteTitle || 'Dr. Owl';

      if (meta.siteDesc) { $('siteDesc').textContent = meta.siteDesc; $('siteDesc').hidden = false; }

      if (meta.contact) {
        var a = document.createElement('a');
        a.href = 'mailto:' + meta.contact;
        a.textContent = meta.contact;
        $('siteContact').appendChild(a);
        $('siteContact').hidden = false;
      }

      if (meta.footer) {
        $('footL').textContent = meta.footer;
        $('footR').textContent = '© ' + new Date().getFullYear();
      } else {
        document.querySelector('.foot').style.display = 'none';
      }

      var tabs = $('tabs');
      modules.forEach(function (m) {
        var b = document.createElement('button');
        b.type = 'button';
        b.textContent = m.title;
        b.dataset.id = m.id;
        b.addEventListener('click', function () {
          if (location.hash.slice(1) === m.id) show(m.id);
          else location.hash = m.id;
        });
        tabs.appendChild(b);
      });

      window.addEventListener('hashchange', function () {
        show(location.hash.slice(1));
      });

      show(location.hash.slice(1) || (modules[0] && modules[0].id));
    }).catch(function (e) {
      $('main').innerHTML = '<div class="err">读不到 data/modules.json（' + esc(e.message) + '）。<br>'
        + '① 确认文件和 index.html 在同一仓库、路径大小写一致；<br>'
        + '② 本地预览请用本地服务器：<code>python -m http.server 8899</code></div>';
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
