/* 단무지 비서실 — 모바일 카드형 대시보드 + 픽셀 비서실 + 피클 분업·지시함
 * 공개 저장소에는 개인정보를 두지 않는다. 실제 데이터는 Apps Script 동기화 주소에서
 * PIN으로 받아오고, 없으면 이 브라우저(localStorage)에만 저장한다.
 */
(function () {
  'use strict';

  /* ─────────────────────────── 상수 ─────────────────────────── */
  const W = 320, H = 192;
  const STORE_KEY = 'pickle-office-v1';
  const CFG_KEY = 'pickle-office-cfg-v1';

  const SECTIONS = [
    { key: 'store', label: '매장 운영', icon: '🏬', badge: 'b-store', sub: '당근 · 리뷰 · 인센티브' },
    { key: 'whisky', label: '위스키 · 대마도', icon: '🥃', badge: 'b-whisky', sub: '직구 · 경매 · 스레드' },
    { key: 'life', label: '일정 · 생활', icon: '📅', badge: 'b-life', sub: '예약 · 진료 · 알림' },
    { key: 'break', label: '기타 · 휴식', icon: '☕', badge: 'b-break', sub: '메모 · 기타' }
  ];

  const ZONE_MAP = {
    store: 'store',
    whisky: 'whisky',
    life: 'life',
    board: 'life',
    break: 'break'
  };

  const ZONES = {
    brk: { x: 12, y: 24, w: 94, h: 68, spot: { x: 84, y: 78 }, tab: 'life' },
    board: { x: 112, y: 24, w: 96, h: 68, spot: { x: 158, y: 82 }, tab: 'all' },
    whisky: { x: 214, y: 24, w: 94, h: 68, spot: { x: 244, y: 80 }, tab: 'whisky' },
    store: { x: 12, y: 98, w: 140, h: 86, spot: { x: 86, y: 148 }, tab: 'store' },
    life: { x: 158, y: 98, w: 150, h: 86, spot: { x: 230, y: 150 }, tab: 'life' }
  };

  const DEFAULT_MEMBERS = [
    { id: 'owner', name: '람사장', role: 'owner', color: '#7fb3ff', shape: 'mgr', zone: 'store', statusText: '매장 확인 중' },
    { id: 'danmuji', name: '단무지', role: 'ai', color: '#facc15', shape: 'ㄷ', zone: 'board', statusText: '챙기는 중' }
  ];

  const DEMO_TASKS = [
    { id: 'd1', title: '당근 새소식 반응 체크 (미남점·HDN)', zone: 'store', status: 'active', due: '오늘', note: '12월 광고용 새소식 12/1 10:00 예약됨', assignee: '단무지' },
    { id: 'd2', title: '명촌점 당근 경쟁력 브리핑', zone: 'store', status: 'active', due: '매일 14:00', note: '덕엽 피클 보고 요약', assignee: '덕엽' },
    { id: 'd3', title: 'Buyee 로컬 발리 10년 창고 도착 대기', zone: 'whisky', status: 'pending', due: '12/13 픽업', note: '창고 도착 시 대마도 배송 신청', assignee: '단무지' },
    { id: 'd4', title: '미라이 마운자로 약제비 결제', zone: 'life', status: 'active', due: '12/6 마감', note: '미도리하우스 배송 변경 완료', assignee: '단무지' }
  ];

  const state = {
    tasks: [],
    requests: [],
    members: [],
    tab: 'all',
    search: '',
    expandedId: null,
    cfg: { url: '', pin: '' },
    remote: false,
    online: null,
    demo: false,
    reqTarget: '',
    sending: false
  };

  const $ = (id) => document.getElementById(id);

  /* ─────────────────────────── 날짜 / 포맷 ─────────────────────────── */
  function updateHeaderDate() {
    const now = new Date();
    const daysKor = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];
    const daysEng = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
    const m = now.getMonth() + 1;
    const d = now.getDate();
    $('topDatePill').textContent = m + '월 ' + d + '일 ' + daysKor[now.getDay()];
    $('heroDayLabel').textContent = daysEng[now.getDay()] + ' · ' + m + ' / ' + d;
  }

  function normZone(z) {
    return ZONE_MAP[z] || 'life';
  }

  function sectionOf(z) {
    const k = normZone(z);
    return SECTIONS.find((s) => s.key === k) || SECTIONS[2];
  }

  function statusLabel(st) {
    if (st === 'done') return '완료';
    if (st === 'pending') return '대기';
    return '진행 중';
  }

  function shortTime(s) {
    if (!s) return '';
    const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
    if (m) return m[2] + '/' + m[3] + ' ' + m[4] + ':' + m[5];
    return String(s).slice(0, 16);
  }

  /* ─────────────────────────── 저장소 / API ─────────────────────────── */
  function loadLocal() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return null;
      const obj = JSON.parse(raw);
      return obj && Array.isArray(obj.tasks) ? obj : null;
    } catch (e) { return null; }
  }

  function saveLocal() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        tasks: state.tasks,
        requests: state.requests,
        members: state.members,
        updated: Date.now()
      }));
    } catch (e) {}
  }

  function loadCfg() {
    try {
      const raw = localStorage.getItem(CFG_KEY);
      if (!raw) return;
      const c = JSON.parse(raw);
      if (c && typeof c.url === 'string') {
        state.cfg.url = c.url;
        state.cfg.pin = String(c.pin || '');
      }
    } catch (e) {}
  }

  function saveCfg() {
    try { localStorage.setItem(CFG_KEY, JSON.stringify(state.cfg)); } catch (e) {}
  }

  function readHashSync() {
    const m = location.hash.match(/sync=([A-Za-z0-9_\-+/=]+)/);
    if (!m) return false;
    try {
      let b = m[1].replace(/-/g, '+').replace(/_/g, '/');
      while (b.length % 4) b += '=';
      const o = JSON.parse(decodeURIComponent(escape(atob(b))));
      if (o && o.u && o.p) {
        state.cfg = { url: String(o.u), pin: String(o.p) };
        saveCfg();
        history.replaceState(null, '', location.pathname + location.search);
        return true;
      }
    } catch (e) {}
    return false;
  }

  const hasRemote = () => !!(state.cfg.url && state.cfg.pin);

  async function remoteList() {
    const u = new URL(state.cfg.url);
    u.searchParams.set('pin', state.cfg.pin);
    u.searchParams.set('action', 'list');
    u.searchParams.set('t', String(Date.now()));
    const res = await fetch(u.toString(), { method: 'GET', cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    if (!data || data.ok !== true) throw new Error((data && data.error) || '연결 실패');
    return data;
  }

  async function remoteSend(payload) {
    const res = await fetch(state.cfg.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ pin: state.cfg.pin }, payload))
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    if (!data || data.ok !== true) throw new Error((data && data.error) || '저장 실패');
    return data;
  }

  function applySnapshot(data) {
    state.tasks = Array.isArray(data.tasks) ? data.tasks : [];
    state.requests = Array.isArray(data.requests) ? data.requests : [];
    state.members = Array.isArray(data.members) && data.members.length ? data.members : DEFAULT_MEMBERS.slice();
    state.demo = false;
    state.remote = true;
    saveLocal();
    syncActors();
  }

  function setSync(online, text) {
    state.online = online;
    const pill = $('syncBtn');
    pill.className = 'sync-pill ' + (online === true ? 'on' : (online === false ? 'off' : ''));
    $('syncText').textContent = text;
    $('footRight').textContent = online === true ? '시트 동기화 중' : (state.demo ? '미리보기' : '로컬 저장');
  }

  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { el.hidden = true; }, 2200);
  }

  function memberList() {
    return state.members.length ? state.members : DEFAULT_MEMBERS;
  }

  function firstAi() {
    return memberList().find((m) => m.role === 'ai') || memberList()[0];
  }

  /* ─────────────────────────── 요약 & 렌더링 ─────────────────────────── */
  function renderSummaryAndTabs() {
    const activeTasks = state.tasks.filter((t) => t.status !== 'done');
    const cStore = activeTasks.filter((t) => normZone(t.zone) === 'store').length;
    const cWhisky = activeTasks.filter((t) => normZone(t.zone) === 'whisky').length;
    const cLife = activeTasks.filter((t) => normZone(t.zone) === 'life').length;
    const cOpenReq = state.requests.filter((r) => r.status !== 'done').length;

    $('sumStore').textContent = cStore;
    $('sumWhisky').textContent = cWhisky;
    $('sumLife').textContent = cLife;
    $('sumInbox').textContent = cOpenReq;
    $('sumInboxSub').textContent = '멤버 ' + memberList().length + '명 협업';

    $('cntAll').textContent = state.tasks.length;
    $('cntStore').textContent = state.tasks.filter((t) => normZone(t.zone) === 'store').length;
    $('cntWhisky').textContent = state.tasks.filter((t) => normZone(t.zone) === 'whisky').length;
    $('cntLife').textContent = state.tasks.filter((t) => normZone(t.zone) === 'life').length;
    $('cntInbox').textContent = cOpenReq;

    $('heroSub').textContent = '매장 운영 ' + cStore + '건, 위스키·대마도 ' + cWhisky + '건, 일정·생활 ' + cLife + '건을 한눈에 모았어요.';

    // 빠른 일정 칩 2개
    const chipsEl = $('heroChips');
    chipsEl.textContent = '';
    const dueItems = activeTasks.filter((t) => t.due).slice(0, 2);
    dueItems.forEach((t) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hero-chip';
      const sec = sectionOf(t.zone);
      btn.textContent = sec.icon + ' ' + t.due + ' · ' + t.title;
      btn.addEventListener('click', () => {
        switchTab(sec.key);
        state.expandedId = t.id;
        renderTasks();
      });
      chipsEl.appendChild(btn);
    });

    // 요약 카드 active 표시
    document.querySelectorAll('.sum-card').forEach((c) => {
      c.classList.toggle('active', c.dataset.tab === state.tab);
    });
    // 세그먼트 탭 active 표시
    document.querySelectorAll('.seg-tab').forEach((b) => {
      b.classList.toggle('sel', b.dataset.tab === state.tab);
    });

    const isInbox = state.tab === 'inbox';
    $('paneTasks').hidden = isInbox;
    $('toolbar').hidden = isInbox;
    if (isInbox) $('addForm').hidden = true;
    $('paneInbox').hidden = !isInbox;
  }

  function renderTasks() {
    const wrap = $('paneTasks');
    wrap.textContent = '';
    if (state.tab === 'inbox') return;

    const q = state.search.trim().toLowerCase();
    const filtered = state.tasks.filter((t) => {
      if (state.tab !== 'all' && normZone(t.zone) !== state.tab) return false;
      if (!q) return true;
      return (t.title + ' ' + (t.note || '') + ' ' + (t.due || '') + ' ' + (t.assignee || '')).toLowerCase().includes(q);
    });

    const targetSections = state.tab === 'all'
      ? SECTIONS
      : SECTIONS.filter((s) => s.key === state.tab);

    let renderedAny = false;

    targetSections.forEach((sec) => {
      const items = filtered.filter((t) => normZone(t.zone) === sec.key);
      if (state.tab === 'all' && items.length === 0) return;

      renderedAny = true;
      const card = document.createElement('div');
      card.className = 'sec-card';

      const head = document.createElement('div');
      head.className = 'sec-head';
      const activeCnt = items.filter((t) => t.status !== 'done').length;
      head.innerHTML = '<div class="sec-title"><span>' + sec.icon + '</span><b>' + sec.label + '</b></div>' +
        '<span class="sec-count">진행 ' + activeCnt + ' / 전체 ' + items.length + '</span>';
      card.appendChild(head);

      if (items.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-msg';
        empty.textContent = '이 영역에 등록된 할 일이 없어요.';
        card.appendChild(empty);
      } else {
        // 완료 항목은 아래로 정렬
        const sorted = items.slice().sort((a, b) => (a.status === 'done') - (b.status === 'done'));
        sorted.forEach((t) => card.appendChild(buildTaskRow(t, sec)));
      }
      wrap.appendChild(card);
    });

    if (!renderedAny) {
      const card = document.createElement('div');
      card.className = 'sec-card';
      card.innerHTML = '<div class="empty-msg">조건에 맞는 할 일이 없어요.</div>';
      wrap.appendChild(card);
    }
  }

  function buildTaskRow(t, sec) {
    const row = document.createElement('div');
    row.className = 'task-row' + (t.status === 'done' ? ' done' : '');

    const main = document.createElement('div');
    main.className = 'task-main';

    const chk = document.createElement('button');
    chk.type = 'button';
    chk.className = 'chk' + (t.status === 'done' ? ' done' : '');
    chk.textContent = t.status === 'done' ? '✓' : '';
    chk.setAttribute('aria-label', '완료 전환');
    chk.addEventListener('click', () => toggleDone(t));

    const body = document.createElement('div');
    body.className = 'task-body';

    const title = document.createElement('div');
    title.className = 'task-title';
    title.textContent = t.title;
    body.appendChild(title);

    const meta = document.createElement('div');
    meta.className = 'task-meta';

    const bSec = document.createElement('span');
    bSec.className = 'badge ' + sec.badge;
    bSec.textContent = sec.label;
    meta.appendChild(bSec);

    if (t.due) {
      const bDue = document.createElement('span');
      bDue.className = 'badge b-due';
      bDue.textContent = t.due;
      meta.appendChild(bDue);
    }

    const bAsg = document.createElement('span');
    bAsg.className = 'badge b-assignee';
    bAsg.textContent = t.assignee ? '@' + t.assignee : '@미지정';
    meta.appendChild(bAsg);

    const bSt = document.createElement('span');
    bSt.className = 'badge ' + (t.status === 'done' ? 'b-done' : (t.status === 'pending' ? 'b-pending' : 'b-active'));
    bSt.textContent = statusLabel(t.status);
    meta.appendChild(bSt);

    body.appendChild(meta);

    const exp = document.createElement('button');
    exp.type = 'button';
    exp.className = 'exp-btn';
    const isOpen = state.expandedId === t.id;
    exp.textContent = isOpen ? '⌃' : '⌄';
    exp.addEventListener('click', () => {
      state.expandedId = isOpen ? null : t.id;
      renderTasks();
    });

    main.appendChild(chk);
    main.appendChild(body);
    main.appendChild(exp);
    row.appendChild(main);

    if (isOpen) {
      const detail = document.createElement('div');
      detail.className = 'task-detail';

      const noteInput = document.createElement('input');
      noteInput.className = 'note-edit';
      noteInput.type = 'text';
      noteInput.placeholder = '메모를 적어 두세요';
      noteInput.value = t.note || '';
      noteInput.addEventListener('change', () => {
        t.note = noteInput.value.trim();
        saveLocal();
        if (state.remote) pushRemote({ action: 'update', task: t }, '메모를 저장했어요');
      });
      detail.appendChild(noteInput);

      // 영역 변경
      const zoneRow = document.createElement('div');
      zoneRow.className = 'detail-actions';
      SECTIONS.forEach((s) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'mini-btn' + (normZone(t.zone) === s.key ? ' sel' : '');
        b.textContent = s.icon + ' ' + s.label;
        b.addEventListener('click', () => {
          t.zone = s.key;
          saveLocal();
          render();
          if (state.remote) pushRemote({ action: 'update', task: t }, s.label + '으로 옮겼어요');
        });
        zoneRow.appendChild(b);
      });
      detail.appendChild(zoneRow);

      // 담당자 & 상태 & 삭제
      const actRow = document.createElement('div');
      actRow.className = 'detail-actions';
      memberList().forEach((m) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'mini-btn' + (t.assignee === m.name ? ' sel' : '');
        b.textContent = '@' + m.name;
        b.addEventListener('click', () => {
          t.assignee = t.assignee === m.name ? '' : m.name;
          saveLocal();
          render();
          if (state.remote) pushRemote({ action: 'update', task: t });
        });
        actRow.appendChild(b);
      });

      const pendBtn = document.createElement('button');
      pendBtn.type = 'button';
      pendBtn.className = 'mini-btn' + (t.status === 'pending' ? ' sel' : '');
      pendBtn.textContent = t.status === 'pending' ? '진행으로' : '대기로';
      pendBtn.addEventListener('click', () => {
        t.status = t.status === 'pending' ? 'active' : 'pending';
        saveLocal();
        render();
        if (state.remote) pushRemote({ action: 'update', task: t });
      });
      actRow.appendChild(pendBtn);

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'mini-btn danger';
      delBtn.textContent = '삭제';
      delBtn.addEventListener('click', () => removeTask(t));
      actRow.appendChild(delBtn);

      detail.appendChild(actRow);
      row.appendChild(detail);
    }

    return row;
  }

  /* ─────────────────────────── 피클 분업 · 지시함 ─────────────────────────── */
  function renderInbox() {
    const mWrap = $('inboxMembers');
    mWrap.textContent = '';
    memberList().forEach((m) => {
      const chip = document.createElement('span');
      chip.className = 'm-chip';
      const dot = document.createElement('i');
      dot.style.background = m.color || '#facc15';
      const nm = document.createElement('span');
      nm.textContent = m.name;
      const st = document.createElement('small');
      st.textContent = m.role === 'owner' ? '주인' : (m.statusText || '대기 중');
      chip.appendChild(dot);
      chip.appendChild(nm);
      chip.appendChild(st);
      mWrap.appendChild(chip);
    });

    // 받을 사람 선택 칩
    const tRow = $('targetRow');
    tRow.textContent = '';
    const targets = memberList().filter((m) => m.role !== 'owner').map((m) => m.name);
    if (!targets.length) targets.push('단무지');
    targets.push('전체');
    if (!state.reqTarget || targets.indexOf(state.reqTarget) === -1) {
      state.reqTarget = targets[0];
    }
    targets.forEach((name) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'target-chip' + (state.reqTarget === name ? ' sel' : '');
      b.textContent = name === '전체' ? '전체 피클' : '@' + name;
      b.addEventListener('click', () => {
        state.reqTarget = name;
        renderInbox();
      });
      tRow.appendChild(b);
    });

    // 지시 목록
    const list = $('reqList');
    list.textContent = '';
    const reqs = state.requests.slice().reverse();
    $('reqEmpty').hidden = reqs.length > 0;

    reqs.forEach((r) => {
      const item = document.createElement('div');
      item.className = 'req-item';

      const top = document.createElement('div');
      top.className = 'req-top';
      const who = document.createElement('span');
      who.textContent = (r.sender || '람사장') + ' → @' + (r.target || '단무지');
      const right = document.createElement('span');
      const stLabel = r.status === 'done' ? '완료' : (r.status === 'in_progress' ? '진행 중' : '대기');
      right.textContent = stLabel + (r.createdAt ? ' · ' + shortTime(r.createdAt) : '');
      top.appendChild(who);
      top.appendChild(right);
      item.appendChild(top);

      const msg = document.createElement('div');
      msg.className = 'req-msg';
      msg.textContent = r.message;
      item.appendChild(msg);

      if (r.reply) {
        const rep = document.createElement('div');
        rep.className = 'req-reply';
        rep.textContent = '↳ ' + r.reply;
        item.appendChild(rep);
      }

      const btns = document.createElement('div');
      btns.className = 'req-btns';
      const doneBtn = document.createElement('button');
      doneBtn.type = 'button';
      doneBtn.className = 'mini-btn';
      doneBtn.textContent = r.status === 'done' ? '다시 열기' : '완료 처리';
      doneBtn.addEventListener('click', () => toggleReq(r));
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'mini-btn danger';
      delBtn.textContent = '삭제';
      delBtn.addEventListener('click', () => removeReq(r));
      btns.appendChild(doneBtn);
      btns.appendChild(delBtn);
      item.appendChild(btns);

      list.appendChild(item);
    });
  }

  function renderMembersModal() {
    const ul = $('memberList');
    ul.textContent = '';
    memberList().forEach((m) => {
      const li = document.createElement('li');
      const dot = document.createElement('span');
      dot.className = 'dot';
      dot.style.background = m.color || '#facc15';
      const nm = document.createElement('span');
      nm.textContent = m.name;
      const role = document.createElement('span');
      role.className = 'role';
      role.textContent = m.role === 'owner' ? '주인' : 'AI 피클';
      li.appendChild(dot);
      li.appendChild(nm);
      li.appendChild(role);
      ul.appendChild(li);
    });
    $('memberCount').textContent = memberList().length + '명';
    $('inviteNote').value = inviteNote();
  }

  function fillAssigneeOptions() {
    const sel = $('newAssignee');
    const prev = sel.value;
    sel.textContent = '';
    const none = document.createElement('option');
    none.value = '';
    none.textContent = '담당 없음';
    sel.appendChild(none);
    memberList().forEach((m) => {
      const o = document.createElement('option');
      o.value = m.name;
      o.textContent = '@' + m.name;
      sel.appendChild(o);
    });
    const ai = firstAi();
    sel.value = (prev && memberList().some((m) => m.name === prev)) ? prev : (ai ? ai.name : '');
  }

  function render() {
    renderSummaryAndTabs();
    renderTasks();
    renderInbox();
    renderMembersModal();
    fillAssigneeOptions();
  }

  /* ─────────────────────────── 액션 ─────────────────────────── */
  function uid() { return Math.random().toString(36).slice(2, 10); }

  async function pushRemote(payload, okText) {
    if (!hasRemote()) {
      saveLocal();
      if (okText) toast(okText + ' · 이 기기 저장');
      return;
    }
    try {
      const data = await remoteSend(payload);
      applySnapshot(data);
      setSync(true, '동기화됨');
      render();
      if (okText) toast(okText);
    } catch (e) {
      setSync(false, '오프라인');
      toast('서버에 저장하지 못했어요. 이 기기에만 남겨 뒀습니다.');
    }
  }

  function toggleDone(t) {
    t.status = t.status === 'done' ? 'active' : 'done';
    saveLocal();
    render();
    if (state.remote) pushRemote({ action: 'toggle', id: t.id, task: t });
    const a = aiActor();
    if (a) bubbleSay(a, t.status === 'done' ? '하나 끝! 🎉' : '다시 진행할게요');
  }

  function removeTask(t) {
    state.tasks = state.tasks.filter((x) => x.id !== t.id);
    saveLocal();
    render();
    if (state.remote) pushRemote({ action: 'delete', id: t.id }, '삭제했어요');
  }

  function addTask(title, zone, due, note, assignee) {
    const t = { id: uid(), title, zone, status: 'active', due: due || '', note: note || '', assignee: assignee || '' };
    state.tasks.unshift(t);
    saveLocal();
    render();
    if (state.remote) pushRemote({ action: 'add', task: t }, '할 일을 추가했어요');
    else toast('할 일을 추가했어요');
  }

  async function sendRequest() {
    if (state.sending) return;
    const input = $('reqInput');
    const msg = input.value.trim();
    if (!msg) return;
    state.sending = true;
    const owner = memberList().find((m) => m.role === 'owner');
    const req = {
      id: 'r_' + uid(),
      sender: owner ? owner.name : '람사장',
      target: state.reqTarget || '단무지',
      message: msg,
      status: 'pending',
      reply: '',
      createdAt: new Date().toISOString()
    };
    state.requests.push(req);
    input.value = '';
    saveLocal();
    render();
    try {
      if (state.remote) {
        await pushRemote({ action: 'req_add', request: req }, '@' + req.target + '에게 보냈어요');
      } else {
        toast('지시를 적었어요');
      }
    } finally {
      state.sending = false;
    }
  }

  function toggleReq(r) {
    r.status = r.status === 'done' ? 'pending' : 'done';
    saveLocal();
    render();
    if (state.remote) pushRemote({ action: 'req_update', request: { id: r.id, status: r.status } });
  }

  function removeReq(r) {
    state.requests = state.requests.filter((x) => x.id !== r.id);
    saveLocal();
    render();
    if (state.remote) pushRemote({ action: 'req_delete', id: r.id }, '지시를 지웠어요');
  }

  function switchTab(tab) {
    state.tab = tab;
    render();
  }

  /* ─────────────────────────── 초대 문구 ─────────────────────────── */
  function syncLink() {
    if (!hasRemote()) return '';
    const json = JSON.stringify({ u: state.cfg.url, p: state.cfg.pin });
    const b64 = btoa(unescape(encodeURIComponent(json))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return location.origin + location.pathname + '#sync=' + b64;
  }

  function inviteNote() {
    const link = syncLink();
    if (!link) return '동기화를 먼저 연결하면 초대 문구가 만들어집니다.';
    return '단무지 비서실에 초대해요!\n' + link + '\n이 링크를 열면 같은 비서실에 합류합니다.';
  }

  async function copyInvite() {
    const text = $('inviteNote').value;
    try {
      await navigator.clipboard.writeText(text);
      toast('초대 문구를 복사했어요');
    } catch (e) {
      const ta = $('inviteNote');
      ta.removeAttribute('readonly');
      ta.select();
      try { document.execCommand('copy'); toast('초대 문구를 복사했어요'); }
      catch (e2) { toast('문구를 길게 눌러 복사해 주세요'); }
      ta.setAttribute('readonly', 'readonly');
    }
  }

  /* ─────────────────────────── 픽셀 비서실 (밝은 톤) ─────────────────────────── */
  const canvas = $('office');
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  const actors = {};
  const bubbles = [];

  function mid(m) { return String(m.id || m.name); }
  function aiActor() {
    const ai = firstAi();
    return ai ? actors[mid(ai)] : null;
  }

  function syncActors() {
    const list = memberList();
    const keep = {};
    list.forEach((m, idx) => {
      const k = mid(m);
      keep[k] = true;
      const z = ZONES[m.zone] || ZONES.board;
      if (!actors[k]) {
        actors[k] = {
          id: k,
          member: m,
          x: z.spot.x + (idx % 3 - 1) * 14,
          y: z.spot.y,
          tx: z.spot.x,
          ty: z.spot.y,
          dir: 1,
          step: 0,
          wait: 60 + idx * 45
        };
      } else {
        actors[k].member = m;
      }
    });
    Object.keys(actors).forEach((k) => { if (!keep[k]) delete actors[k]; });
  }

  function bubbleSay(actor, text) {
    bubbles.push({ actor, text, ttl: 160 });
    if (bubbles.length > 3) bubbles.shift();
  }

  function rect(x, y, w, h, c) { ctx.fillStyle = c; ctx.fillRect(x | 0, y | 0, w | 0, h | 0); }

  function drawRoom() {
    // 따뜻한 크림 벽 & 우드 바닥
    rect(0, 0, W, H, '#f5efe2');
    rect(0, 0, W, 24, '#e9dfc9');
    rect(0, 22, W, 2, '#d5c7aa');

    // 존 바닥 타일
    // 좌상 휴식/창가
    rect(12, 24, 94, 68, '#f9f5eb');
    // 우상 현황판
    rect(112, 24, 96, 68, '#f3efe4');
    // 좌하 매장 데스크
    rect(12, 98, 140, 86, '#efe7d6');
    // 우하 위스키/일상 라운지
    rect(158, 98, 150, 86, '#f6efe0');

    // 창문 (좌상단)
    rect(24, 6, 42, 16, '#bfe3ff');
    rect(44, 6, 2, 16, '#fff');
    rect(24, 13, 42, 2, '#fff');

    // 현황판 보드 (상단 중앙)
    rect(124, 8, 72, 26, '#ffffff');
    ctx.strokeStyle = '#cbd5e1';
    ctx.strokeRect(124.5, 8.5, 71, 25);
    rect(130, 14, 24, 4, '#93c5fd');
    rect(130, 21, 34, 4, '#fcd34d');
    rect(168, 14, 20, 12, '#6ee7b7');

    // 위스키 선반 (우상단)
    rect(224, 10, 72, 6, '#b48252');
    rect(232, 4, 5, 6, '#d97706');
    rect(242, 3, 5, 7, '#b45309');
    rect(252, 5, 5, 5, '#059669');
    rect(266, 4, 5, 6, '#f59e0b');

    // 매장 데스크 (좌하단)
    rect(28, 118, 56, 22, '#d8b48a');
    rect(28, 140, 56, 5, '#b0895c');
    rect(42, 108, 22, 14, '#1e293b');
    rect(44, 110, 18, 10, '#60a5fa');

    // 소파 & 러그 (우하단)
    rect(182, 146, 90, 32, '#e2d9f3');
    rect(200, 118, 56, 20, '#e07a5f');
    rect(200, 136, 56, 5, '#c85a3f');

    // 화분
    rect(284, 152, 12, 12, '#c87d55');
    rect(282, 142, 16, 12, '#4ade80');

    // 존 라벨
    ctx.font = 'bold 8px sans-serif';
    ctx.fillStyle = '#64748b';
    ctx.fillText('☕ 휴식', 18, 86);
    ctx.fillText('📋 현황판', 118, 86);
    ctx.fillText('🥃 라운지', 220, 86);
    ctx.fillText('🏬 매장 데스크', 18, 178);
    ctx.fillText('📅 일정·생활', 166, 178);
  }

  function drawActor(a) {
    const x = Math.round(a.x);
    const y = Math.round(a.y);
    const bob = a.step % 12 < 6 ? 0 : -1;
    const m = a.member;

    // 그림자
    rect(x - 6, y + 6, 12, 3, 'rgba(0,0,0,0.12)');

    if (m.shape === 'ㄷ') {
      // 단무지 노란 ㄷ
      rect(x - 6, y - 10 + bob, 12, 3, '#facc15');
      rect(x - 6, y - 10 + bob, 3, 14, '#facc15');
      rect(x - 6, y + 1 + bob, 12, 3, '#facc15');
      rect(x - 2, y - 6 + bob, 2, 2, '#1e293b');
      rect(x + 3, y - 6 + bob, 2, 2, '#1e293b');
    } else if (m.role === 'owner') {
      // 람사장 (단발 + 크림 니트 + 플리츠 스커트)
      rect(x - 5, y - 13 + bob, 10, 6, '#5c3a21'); // 머리
      rect(x - 4, y - 10 + bob, 8, 5, '#fde2c8'); // 얼굴
      rect(x - 3, y - 8 + bob, 1, 2, '#1e293b');
      rect(x + 2, y - 8 + bob, 1, 2, '#1e293b');
      rect(x - 5, y - 5 + bob, 10, 6, '#fffbeb'); // 니트
      rect(x - 5, y + 1 + bob, 10, 5, '#64748b'); // 스커트
    } else {
      // 다른 피클 멤버 (둥근 젤리형)
      rect(x - 6, y - 10 + bob, 12, 13, m.color || '#34d399');
      rect(x - 4, y - 12 + bob, 8, 3, m.color || '#34d399');
      rect(x - 3, y - 6 + bob, 2, 2, '#1e293b');
      rect(x + 2, y - 6 + bob, 2, 2, '#1e293b');
    }

    // 이름표
    ctx.font = 'bold 8px sans-serif';
    const nw = ctx.measureText(m.name).width;
    rect(x - nw / 2 - 3, y - 22 + bob, nw + 6, 9, 'rgba(255,255,255,0.88)');
    ctx.fillStyle = '#1e293b';
    ctx.fillText(m.name, x - nw / 2, y - 15 + bob);
  }

  function drawBubbles() {
    bubbles.forEach((b) => {
      const x = Math.round(b.actor.x);
      const y = Math.round(b.actor.y) - 28;
      ctx.font = '10px sans-serif';
      const w = ctx.measureText(b.text).width + 12;
      const bx = Math.max(4, Math.min(W - w - 4, x - w / 2));
      rect(bx, y - 12, w, 15, '#181c28');
      ctx.fillStyle = '#fff';
      ctx.fillText(b.text, bx + 6, y - 1);
    });
  }

  function tick() {
    Object.values(actors).forEach((a) => {
      const dx = a.tx - a.x;
      const dy = a.ty - a.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 1.5) {
        a.x += (dx / dist) * 0.55;
        a.y += (dy / dist) * 0.55;
        a.step++;
      } else {
        a.wait--;
        if (a.wait <= 0) {
          const keys = Object.keys(ZONES);
          const z = ZONES[keys[(Math.random() * keys.length) | 0]];
          a.tx = z.spot.x + (Math.random() * 26 - 13);
          a.ty = z.spot.y + (Math.random() * 14 - 7);
          a.wait = 90 + ((Math.random() * 120) | 0);
        }
      }
    });

    for (let i = bubbles.length - 1; i >= 0; i--) {
      bubbles[i].ttl--;
      if (bubbles[i].ttl <= 0) bubbles.splice(i, 1);
    }

    drawRoom();
    Object.values(actors).sort((a, b) => a.y - b.y).forEach(drawActor);
    drawBubbles();
    requestAnimationFrame(tick);
  }

  canvas.addEventListener('click', (ev) => {
    const r = canvas.getBoundingClientRect();
    const cx = ((ev.clientX - r.left) / r.width) * W;
    const cy = ((ev.clientY - r.top) / r.height) * H;
    const hit = Object.values(actors).find((a) => Math.hypot(a.x - cx, a.y - cy) < 18);
    if (hit) {
      const m = hit.member;
      bubbleSay(hit, m.role === 'owner' ? '오늘도 화이팅!' : (m.statusText || '열심히 챙기고 있어요!'));
      return;
    }
    const z = Object.values(ZONES).find((zn) => cx >= zn.x && cx <= zn.x + zn.w && cy >= zn.y && cy <= zn.y + zn.h);
    if (z && z.tab) switchTab(z.tab);
  });

  /* ─────────────────────────── 초기화 & 이벤트 ─────────────────────────── */
  async function refresh(quiet) {
    if (!hasRemote()) return false;
    try {
      const data = await remoteList();
      applySnapshot(data);
      setSync(true, '동기화됨');
      render();
      return true;
    } catch (e) {
      setSync(false, '오프라인');
      if (!quiet) toast('동기화 확인에 실패했어요');
      return false;
    }
  }

  function initUI() {
    updateHeaderDate();

    document.querySelectorAll('.sum-card').forEach((c) => {
      c.addEventListener('click', () => switchTab(c.dataset.tab));
    });
    document.querySelectorAll('.seg-tab').forEach((b) => {
      b.addEventListener('click', () => switchTab(b.dataset.tab));
    });

    $('searchInput').addEventListener('input', (e) => {
      state.search = e.target.value;
      renderTasks();
    });

    $('addToggleBtn').addEventListener('click', () => {
      const form = $('addForm');
      form.hidden = !form.hidden;
      if (!form.hidden) {
        if (state.tab !== 'all' && state.tab !== 'inbox') $('newZone').value = state.tab;
        $('newTitle').focus();
      }
    });
    $('addCancelBtn').addEventListener('click', () => { $('addForm').hidden = true; });

    $('addForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const title = $('newTitle').value.trim();
      if (!title) return;
      addTask(title, $('newZone').value, $('newDue').value.trim(), $('newNote').value.trim(), $('newAssignee').value);
      $('newTitle').value = '';
      $('newDue').value = '';
      $('newNote').value = '';
      $('addForm').hidden = true;
    });

    $('reqForm').addEventListener('submit', (e) => {
      e.preventDefault();
      sendRequest();
    });

    $('reqRefresh').addEventListener('click', async () => {
      if (!hasRemote()) { toast('동기화를 먼저 연결해 주세요'); return; }
      await refresh(true);
      toast('새로고침했어요');
    });

    const openSettings = () => {
      $('cfgUrl').value = state.cfg.url;
      $('cfgPin').value = state.cfg.pin;
      $('cfgMsg').hidden = true;
      renderMembersModal();
      $('settingsModal').hidden = false;
    };

    $('settingsBtn').addEventListener('click', openSettings);
    $('syncBtn').addEventListener('click', openSettings);
    $('openInviteBtn').addEventListener('click', openSettings);
    $('cfgClose').addEventListener('click', () => { $('settingsModal').hidden = true; });
    $('settingsModal').addEventListener('click', (e) => {
      if (e.target === $('settingsModal')) $('settingsModal').hidden = true;
    });
    $('copyInvite').addEventListener('click', copyInvite);

    $('cfgSave').addEventListener('click', async () => {
      const url = $('cfgUrl').value.trim();
      const pin = $('cfgPin').value.trim();
      const msg = $('cfgMsg');
      if (!url || !pin) {
        msg.textContent = '주소와 PIN을 모두 입력해 주세요.';
        msg.hidden = false;
        return;
      }
      state.cfg = { url, pin };
      saveCfg();
      msg.textContent = '연결 확인 중…';
      msg.hidden = false;
      const ok = await refresh(true);
      if (ok) {
        $('settingsModal').hidden = true;
        toast('구글 시트에 연결했어요');
      } else {
        msg.textContent = '연결하지 못했어요. 주소와 PIN을 다시 확인해 주세요.';
      }
    });

    $('cfgDisconnect').addEventListener('click', () => {
      state.cfg = { url: '', pin: '' };
      state.remote = false;
      saveCfg();
      setSync(null, '로컬');
      $('settingsModal').hidden = true;
      toast('연결을 해제했어요');
    });
  }

  async function start() {
    loadCfg();
    const fromHash = readHashSync();
    const local = loadLocal();

    if (local) {
      state.tasks = local.tasks || [];
      state.requests = local.requests || [];
      state.members = (local.members && local.members.length) ? local.members : DEFAULT_MEMBERS.slice();
    } else {
      state.tasks = DEMO_TASKS.slice();
      state.members = DEFAULT_MEMBERS.slice();
      state.demo = true;
    }

    syncActors();
    initUI();
    render();
    requestAnimationFrame(tick);

    if (hasRemote()) {
      setSync(null, '확인 중');
      const ok = await refresh(true);
      if (ok && fromHash) toast('비서실에 연결했어요');
      setInterval(() => { if (!document.hidden && hasRemote()) refresh(true); }, 30000);
    } else {
      setSync(null, state.demo ? '미리보기' : '로컬');
    }
  }

  start();
})();
