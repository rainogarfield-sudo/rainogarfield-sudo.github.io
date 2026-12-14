/*!
 * calendar.js — 月历 + 时间轴渲染器（零依赖，ES2020）
 * 接口：window.SiteRender.calendar(items, mount, opts)
 * 契约：site/CONTRACT.md v2 §1.3 / §2 / §3 / §4
 *
 * 标记与 site.css 的「月历组件」区块、site.js 的日历降级实现保持一致：
 *   .c-toolbar .c-title .c-spacer .c-btn(.on)
 *   .c-grid .c-dow .c-day(.has-ev/.c-out/.c-today/.c-sel) .c-daynum .c-events .c-event .c-more
 *   .c-detail .c-dhead .c-row .c-time .c-body .c-etitle .c-meta .c-note
 *   .c-agenda .c-agroup .c-gtitle
 * 本文件不注入任何样式，视觉全部交给 assets/site.css。
 */
(function () {
  'use strict';

  var win = typeof window !== 'undefined' ? window : null;
  if (!win) return;
  win.SiteRender = win.SiteRender || {};

  /* ───────────────────────── 基础工具 ───────────────────────── */

  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ESC[c]; });
  };

  var DOW_CN = ['日', '一', '二', '三', '四', '五', '六'];   // getDay() 索引
  var DOW_HEAD = ['一', '二', '三', '四', '五', '六', '日'];  // 周一为第一列
  var DASH = '\u2013';                                        // –
  var NOTE_LIMIT = 140;
  var NOTE_LINES = 4;

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function keyOf(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function hhmm(d) { return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
  function startOfMonth(d) { return new Date(d.getFullYear(), d.getMonth(), 1); }
  function daysInMonth(y, m) { return new Date(y, m + 1, 0).getDate(); }

  // 契约格式 YYYY-MM-DDTHH:mm：new Date() 按【本地时区】解析（不带 Z、不引时区库）。
  var ISO_LOCAL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

  function parseLocal(v) {
    if (v instanceof Date) return isNaN(v.getTime()) ? null : new Date(v.getTime());
    var s = String(v == null ? '' : v).trim();
    if (!s) return null;
    if (ISO_LOCAL.test(s)) {
      var d = new Date(s);                       // 本地解析，不加 Z
      return isNaN(d.getTime()) ? null : d;
    }
    // 容错：YYYY-MM-DD、带秒、带空格的写法，一律按本地时间拼装
    var m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
    if (!m) return null;
    var t = new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0), 0);
    return isNaN(t.getTime()) ? null : t;
  }

  /* ───────────────────────── 数据归一化 ───────────────────────── */

  function normalize(items) {
    var list = Array.isArray(items) ? items : [];
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (!it || typeof it !== 'object') continue;
      var st = parseLocal(it.start);
      var ev = {
        title: String(it.title == null ? '' : it.title),
        start: st,
        end: null,
        place: it.place ? String(it.place) : '',
        url: it.url ? String(it.url) : '',
        note: it.note ? String(it.note) : '',
        tags: Array.isArray(it.tags) ? it.tags.filter(Boolean).map(String) : [],
        pinned: !!it.pinned
      };
      if (!ev.title) ev.title = '\uFF08\u672A\u547D\u540D\uFF09'; // （未命名）
      if (st) {
        var en = parseLocal(it.end);
        // end 早于 start 视为没有 end，避免出现 "16:00–14:30"
        if (en && en.getTime() >= st.getTime()) ev.end = en;
      }
      out.push(ev);
    }
    var t = function (e) { return e.start ? e.start.getTime() : Number.MAX_SAFE_INTEGER; };
    out.sort(function (a, b) {
      return (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (t(a) - t(b));   // 置顶优先，再按时间升序
    });
    return out;
  }

  function groupByDay(evs) {
    var map = new Map();
    for (var i = 0; i < evs.length; i++) {
      var e = evs[i];
      if (!e.start) continue;
      var k = keyOf(e.start);
      var arr = map.get(k);
      if (!arr) { arr = []; map.set(k, arr); }
      arr.push(e);
    }
    return map;
  }

  /* ───────────────────────── 片段渲染 ───────────────────────── */

  function timeText(e) {
    if (!e.start) return '\u2014';
    if (!e.end) return hhmm(e.start);
    return hhmm(e.start) + DASH + hhmm(e.end);
  }

  // 月历格子里的极简条目：只有标题，靠 .c-event 的 ellipsis 截断
  function miniEvent(e) {
    return '<div class="c-event">' + esc(e.title) + '</div>';
  }

  // 详情 / 时间轴里的一整行；note 交给 SiteUI.clamp，索引记进 jobs
  function fullRow(e, jobs) {
    var title = e.url
      ? '<a class="c-etitle" href="' + esc(e.url) + '" target="_blank" rel="noopener">' + esc(e.title) + '</a>'
      : '<span class="c-etitle">' + esc(e.title) + '</span>';

    var meta = '';
    if (e.place || e.tags.length) {
      meta = '<div class="c-meta">' +
        (e.place ? '<span>' + esc(e.place) + '</span>' : '') +
        e.tags.map(function (tag) { return '<span>#' + esc(tag) + '</span>'; }).join('') +
      '</div>';
    }

    var note = '';
    if (e.note) {
      var idx = jobs.length;
      jobs.push(e.note);
      note = '<div class="c-note" data-ni="' + idx + '"></div>';
    }

    return '<div class="c-row">' +
      '<div class="c-time">' + esc(timeText(e)) + '</div>' +
      '<div class="c-body">' + title + meta + note + '</div>' +
    '</div>';
  }

  function applyNote(el, text) {
    el.textContent = '';
    var ui = win.SiteUI;
    if (ui && typeof ui.clamp === 'function') {
      try { ui.clamp(el, text, NOTE_LIMIT, NOTE_LINES); return; }
      catch (err) { /* 宿主 clamp 异常时降级，绝不连累整块渲染 */ }
    }
    el.textContent = text;   // 降级：纯文本
  }

  /* ───────────────────────── 主渲染器 ───────────────────────── */

  function calendar(items, mount, opts) {
    if (!mount || typeof mount.appendChild !== 'function') return;

    var o = opts || {};
    var data = normalize(items);
    var orphans = data.filter(function (e) { return !e.start; });
    var timed = data.filter(function (e) { return !!e.start; });
    var byDay = groupByDay(timed);

    var state = {
      mode: o.mode === 'agenda' ? 'agenda' : 'month',
      cursor: startOfMonth(new Date()),
      selKey: null
    };

    // 初始月份：离今天最近的一条事件所在月（优先未来最近的，没有就取最后一条过去事件）
    if (timed.length) {
      var now = Date.now();
      var chrono = timed.slice().sort(function (a, b) { return a.start - b.start; });
      var next = null;
      for (var i = 0; i < chrono.length; i++) {
        if (chrono[i].start.getTime() >= now) { next = chrono[i]; break; }
      }
      var anchor = next || chrono[chrono.length - 1];
      state.cursor = startOfMonth(anchor.start);
    }

    var root = null;
    var jobs = [];

    /* ---------- 工具条 ---------- */

    function monthToolbar() {
      return '<div class="c-toolbar">' +
        '<button type="button" class="c-btn" data-act="prev" aria-label="\u4E0A\u4E2A\u6708" title="\u4E0A\u4E2A\u6708">\u2039</button>' +
        '<span class="c-title">' +
          esc(state.cursor.getFullYear() + ' \u5E74 ' + (state.cursor.getMonth() + 1) + ' \u6708') +
        '</span>' +
        '<button type="button" class="c-btn" data-act="next" aria-label="\u4E0B\u4E2A\u6708" title="\u4E0B\u4E2A\u6708">\u203A</button>' +
        '<span class="c-spacer"></span>' +
        '<button type="button" class="c-btn" data-act="today">\u4ECA\u5929</button>' +
        '<button type="button" class="c-btn" data-act="view">\u65F6\u95F4\u8F74</button>' +
      '</div>';
    }

    function agendaToolbar() {
      return '<div class="c-toolbar">' +
        '<span class="c-title">\u65F6\u95F4\u8F74</span>' +
        '<span class="c-spacer"></span>' +
        '<button type="button" class="c-btn" data-act="view">\u6708\u5386</button>' +
      '</div>';
    }

    /* ---------- 月历 ---------- */

    function detailBlock(key) {
      var evs = byDay.get(key) || [];
      var d = parseLocal(key);
      var label = key + (d ? ' \u5468' + DOW_CN[d.getDay()] : '');
      var body = evs.length
        ? '<div>' + evs.map(function (e) { return fullRow(e, jobs); }).join('') + '</div>'
        : '';
      return '<div class="c-detail open">' +
        '<div class="c-dhead">' + esc(label) + ' \u00B7 ' +
          (evs.length ? evs.length + ' \u6761' : '\u65E0\u5B89\u6392') + '</div>' +
        body +
      '</div>';
    }

    function buildMonth() {
      var cur = state.cursor;
      var y = cur.getFullYear();
      var mo = cur.getMonth();
      var first = new Date(y, mo, 1);
      var offset = (first.getDay() + 6) % 7;                      // 周一 = 0
      var total = Math.ceil((offset + daysInMonth(y, mo)) / 7) * 7;
      var gridStart = new Date(y, mo, 1 - offset);
      var todayKey = keyOf(new Date());

      var html = [monthToolbar(), '<div class="c-grid">'];
      for (var h = 0; h < 7; h++) html.push('<div class="c-dow">' + DOW_HEAD[h] + '</div>');

      for (var i = 0; i < total; i++) {
        var d = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
        var k = keyOf(d);
        var out = d.getMonth() !== mo;
        var evs = byDay.get(k) || [];

        var cls = 'c-day';
        if (evs.length) cls += ' has-ev';
        if (out) cls += ' c-out';
        if (k === todayKey) cls += ' c-today';
        if (k === state.selKey) cls += ' c-sel';

        // 补位日期：同样显示日号与事件（跨年/跨月的条目在当月视图里仍然看得见），
        // 但不可交互（与 site.css 的 .c-day.c-out{cursor:default} 一致）。
        if (out) {
          html.push('<div class="' + cls + '" data-key="' + k + '" data-out="1">' +
            '<span class="c-daynum">' + d.getDate() + '</span>');
          if (evs.length) {
            html.push('<div class="c-events">' +
              evs.slice(0, 2).map(miniEvent).join('') +
              (evs.length > 2 ? '<div class="c-more">+' + (evs.length - 2) + '</div>' : '') +
            '</div>');
          }
          html.push('</div>');
          continue;
        }

        var names = evs.map(function (e) { return e.title; }).join('\u3001');
        html.push('<div class="' + cls + '" data-key="' + k + '" role="button" tabindex="0"' +
          ' aria-pressed="' + (k === state.selKey) + '"' +
          (k === todayKey ? ' aria-current="date"' : '') +
          ' aria-label="' + esc(k + (evs.length ? '\uFF0C' + evs.length + ' \u6761\u4E8B\u4EF6\uFF1A' + names : '\uFF0C\u65E0\u4E8B\u4EF6')) + '">' +
          '<span class="c-daynum">' + d.getDate() + '</span>');

        if (evs.length) {
          html.push('<div class="c-events">' +
            evs.slice(0, 2).map(miniEvent).join('') +
            (evs.length > 2 ? '<div class="c-more">+' + (evs.length - 2) + '</div>' : '') +
          '</div>');
        }
        html.push('</div>');
      }
      html.push('</div>');   // .c-grid

      if (state.selKey) html.push(detailBlock(state.selKey));

      if (orphans.length) {
        html.push('<div class="c-dhead c-orphan">\u53E6\u6709 ' + orphans.length +
          ' \u6761\u7F3A\u65F6\u95F4\uFF1A' +
          esc(orphans.map(function (e) { return e.title; }).join('\u3001')) + '</div>');
      }
      return html.join('');
    }

    /* ---------- 时间轴 ---------- */

    function buildAgenda() {
      var html = [agendaToolbar()];

      if (!timed.length && !orphans.length) {
        html.push('<div class="empty">\u8FD9\u91CC\u8FD8\u6CA1\u6709\u5185\u5BB9\u3002</div>');
        root.classList.add('is-empty');
        return html.join('');
      }

      html.push('<div class="c-agenda">');
      var keys = Array.from(byDay.keys()).sort().reverse();   // 日期倒序：未来的在上面

      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        var d = parseLocal(k);
        html.push('<div class="c-agroup">' +
          '<h3 class="c-gtitle">' + esc(k + (d ? ' \u5468' + DOW_CN[d.getDay()] : '')) + '</h3>' +
          byDay.get(k).map(function (e) { return fullRow(e, jobs); }).join('') +
        '</div>');
      }

      // 缺 start 的条目单独成组，不静默丢弃
      if (orphans.length) {
        html.push('<div class="c-agroup c-orphan">' +
          '<h3 class="c-gtitle">\u672A\u6807\u6CE8\u65F6\u95F4</h3>' +
          orphans.map(function (e) {
            return '<div class="c-row"><div class="c-time">\u2014</div>' +
              '<div class="c-body"><div class="c-etitle">' + esc(e.title) + '</div>' +
              (e.note ? '<div class="c-meta"><span>' + esc(e.note.slice(0, 40)) + '</span></div>' : '') +
              '</div></div>';
          }).join('') +
        '</div>');
      }

      html.push('</div>');   // .c-agenda
      return html.join('');
    }

    /* ---------- 挂载 ---------- */

    function render() {
      mount.innerHTML = '';
      jobs = [];
      root = document.createElement('div');
      root.className = 'view view-calendar';
      root.setAttribute('data-mode', state.mode);
      mount.appendChild(root);

      root.innerHTML = state.mode === 'agenda' ? buildAgenda() : buildMonth();

      if (jobs.length) {
        var nodes = root.querySelectorAll('[data-ni]');
        for (var i = 0; i < nodes.length; i++) {
          var idx = Number(nodes[i].getAttribute('data-ni'));
          applyNote(nodes[i], jobs[idx] || '');
        }
      }

      root.addEventListener('click', onClick);
      root.addEventListener('keydown', onKey);
    }

    /* ---------- 交互 ---------- */

    function shiftMonth(n) {
      state.cursor = new Date(state.cursor.getFullYear(), state.cursor.getMonth() + n, 1);
      state.selKey = null;
      render();
    }

    function setMode(next) {
      state.mode = next === 'agenda' ? 'agenda' : 'month';
      render();
      var cb = o.onToggle;
      if (typeof cb === 'function') {
        try { cb(state.mode); } catch (err) { /* 宿主回调异常不影响组件 */ }
      }
    }

    function pickDay(key) {
      state.selKey = state.selKey === key ? null : key;
      render();
    }

    function onClick(ev) {
      var t = ev.target;
      if (!t || !t.closest) return;

      var act = t.closest('[data-act]');
      if (act) {
        var a = act.getAttribute('data-act');
        if (a === 'prev') return shiftMonth(-1);
        if (a === 'next') return shiftMonth(1);
        if (a === 'today') {
          var n = new Date();
          state.cursor = startOfMonth(n);
          state.selKey = keyOf(n);
          return render();
        }
        if (a === 'view') return setMode(state.mode === 'month' ? 'agenda' : 'month');
        return;
      }

      var cell = t.closest('.c-day');
      if (cell && cell.getAttribute('data-out') !== '1') {
        var k = cell.getAttribute('data-key');
        if (k) pickDay(k);
      }
    }

    function onKey(ev) {
      if (ev.key !== 'Enter' && ev.key !== ' ' && ev.key !== 'Spacebar') return;
      var cell = ev.target && ev.target.closest ? ev.target.closest('.c-day') : null;
      if (!cell || cell.getAttribute('data-out') === '1') return;
      ev.preventDefault();
      var k = cell.getAttribute('data-key');
      if (k) pickDay(k);
    }

    render();
  }

  win.SiteRender.calendar = calendar;
})();
