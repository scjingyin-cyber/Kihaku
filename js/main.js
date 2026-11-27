/* =========================================================
 *  页面逻辑：翻页 / 联系方式 / 手柄开始 / 滚筒 / 列表
 * ========================================================= */
(function () {
  'use strict';
  const PE = window.ParticleEngine;
  const cfg = window.SITE_CONFIG || {};
  const projects = window.PROJECTS || [];
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  if (!PE.init($('#gl'))) {
    document.body.insertAdjacentHTML('beforeend', '<div class="nogl">你的浏览器不支持 WebGL，粒子效果无法显示。</div>');
  }

  /* ---------- 文本 ---------- */
  const setText = (sel, val) => { const el = $(sel); if (el) el.textContent = val; };
  setText('#brand-name', cfg.artistName || 'Kihaku_Shizuko');
  setText('#hero-title', cfg.artistName || 'Kihaku_Shizuko');
  setText('#hero-tagline', cfg.tagline || '');
  setText('#brand-sub', cfg.tagline || '');

  /* ---------- 形状 ---------- */
  const S = {
    qq: PE.shapes.penguin(13500),
    m: PE.shapes.letterM(13500),
    phone: PE.shapes.phone(13500),
    pad: PE.shapes.gamepad(18000),
    hero: null
  };
  const ICON_NAMES = { qq: 'QQ', m: 'MAIL', phone: 'PHONE' };
  PE.shapes.fromImage(cfg.heroImage, 24000)
    .then(p => { S.hero = p; if (mode === 'hero') apply(); })
    .catch(err => { console.warn('主页图片采样失败，改用文字：', err); S.hero = PE.shapes.text(cfg.artistName || 'Kihaku_Shizuko', 20000); if (mode === 'hero') apply(); });

  /* ---------- 状态 ---------- */
  let page = -1, mode = 'hero', started = false, listMode = false, cardIndex = 0;
  const iconOrder = ['qq', 'm', 'phone'];
  let iconIdx = 0, curIcon = 'qq', hoverIcon = null, cycleTimer = null;
  const pages = [$('#page-hero'), $('#page-contact'), $('#page-works')];

  const isWide = () => innerWidth / innerHeight > 1 && innerWidth > 760;

  /* 计算子元素在父卡片内的未变形局部坐标（世界单位） */
  function relBox(el, root, W, H, wpp) {
    if (!el) return null;
    let l = 0, t = 0, cur = el;
    while (cur && cur !== root) { l += cur.offsetLeft; t += cur.offsetTop; cur = cur.offsetParent; }
    const ew = el.offsetWidth, eh = el.offsetHeight;
    if (!ew || !eh) return null;
    return {
      x: (l + ew / 2 - W / 2) * wpp,
      y: -(t + eh / 2 - H / 2) * wpp,
      w: ew * wpp,
      h: eh * wpp
    };
  }

  function buildDrumShape(v) {
    const stEl = $('#drum-stage');
    const W = stEl.offsetWidth, H = stEl.offsetHeight;
    const w = W * v.wpp, h = H * v.wpp;
    const depth = Math.min(w, h) * 0.25;
    const R_w = R * v.wpp;
    const cards = [];
    for (let i = 0; i < drumCards.length; i++) {
      const dist = Math.abs(i - cardIndex);
      if (dist > 2) continue;
      const el = drumCards[i];
      const angleRad = (cardIndex - i) * STEP * Math.PI / 180;
      const bright = dist === 0 ? 1.0 : dist === 1 ? 0.56 : 0.24;
      const weight = dist === 0 ? 1.0 : dist === 1 ? 0.34 : 0.09;
      const mediaEl = el.querySelector('.card-media');
      const imgEl = el.querySelector('.card-media img');
      const mediaTarget = (imgEl && imgEl.complete && imgEl.naturalWidth && imgEl.offsetWidth) ? imgEl : mediaEl;
      const linkEl = el.querySelector('.card-link');
      const hasImg = !!(projects[i] && projects[i].image);
      cards.push({
        angleRad, w, h, depth, bright, weight,
        media: relBox(mediaTarget, el, W, H, v.wpp),
        mediaFilled: hasImg,
        link: relBox(linkEl, el, W, H, v.wpp)
      });
    }
    return {
      pts: PE.shapes.drum(cards, R_w, 30000),
      ox: (stEl.offsetLeft + W / 2 - innerWidth / 2) * v.wpp,
      oy: -(stEl.offsetTop + H / 2 - innerHeight / 2) * v.wpp
    };
  }

  function buildListShape(v) {
    const ls = $('#list-stage');
    const stLeft = ls.offsetLeft, stTop = ls.offsetTop, scTop = ls.scrollTop;
    const stH = ls.clientHeight;
    const items = [];
    const backBtn = $('#list-back'), headEl = ls.querySelector('.list-head');
    if (backBtn && headEl && backBtn.offsetWidth) {
      let bl = 0, bt = 0, cur = backBtn;
      while (cur && cur !== headEl) { bl += cur.offsetLeft; bt += cur.offsetTop; cur = cur.offsetParent; }
      const headVisTop = Math.max(0, headEl.offsetTop - scTop);
      const pxL = stLeft + headEl.offsetLeft + bl;
      const pxT = stTop + headVisTop + bt;
      const bw = backBtn.offsetWidth, bh = backBtn.offsetHeight;
      items.push({
        x: (pxL + bw / 2 - innerWidth / 2) * v.wpp,
        y: -(pxT + bh / 2 - innerHeight / 2) * v.wpp,
        w: bw * v.wpp, h: bh * v.wpp,
        depth: 0.14, bright: 0.95, weight: 0.22, isButton: true
      });
    }
    listCards.forEach((el, i) => {
      let rl = 0, rt = 0, cur = el;
      while (cur && cur !== ls) { rl += cur.offsetLeft; rt += cur.offsetTop; cur = cur.offsetParent; }
      const cw = el.offsetWidth, ch = el.offsetHeight;
      if (!cw || !ch) return;
      const pxL = stLeft + rl, pxT = stTop + rt - scTop;
      if (pxT + ch < stTop + 36 || pxT > stTop + stH + 20) return;
      const w = cw * v.wpp, h = ch * v.wpp;
      const lImg = el.querySelector('.card-media img');
      const lMedia = (lImg && lImg.complete && lImg.naturalWidth && lImg.offsetWidth) ? lImg : el.querySelector('.card-media');
      items.push({
        x: (pxL + cw / 2 - innerWidth / 2) * v.wpp,
        y: -(pxT + ch / 2 - innerHeight / 2) * v.wpp,
        w, h,
        depth: Math.min(w, h) * 0.22,
        bright: 0.92, weight: 1.0,
        media: relBox(lMedia, el, cw, ch, v.wpp),
        mediaFilled: !!(projects[i] && projects[i].image),
        link: relBox(el.querySelector('.card-link'), el, cw, ch, v.wpp)
      });
    });
    return PE.shapes.listScene(items, 30000);
  }

  /* 根据当前模式把粒子拼成对应形状 */
  function apply(keepOrder) {
    const v = PE.view, wide = isWide();
    switch (mode) {
      case 'hero': {
        const s = Math.min(v.halfH * 0.86, v.halfW * 0.82);
        PE.setShape(S.hero, { scale: s, ox: wide ? v.halfW * 0.14 : 0, oy: wide ? 0 : v.halfH * 0.08, tilt: 0.38, repel: 1, baseRotX: 0, baseRotY: 0 });
        break;
      }
      case 'contact': {
        const s = wide ? Math.min(v.halfH * 0.52, v.halfW * 0.3) : Math.min(v.halfH * 0.3, v.halfW * 0.55);
        PE.setShape(S[curIcon], { scale: s, ox: wide ? -v.halfW * 0.42 : 0, oy: wide ? 0 : v.halfH * 0.42, tilt: 0.35, repel: 1, baseRotX: 0, baseRotY: 0 });
        break;
      }
      case 'pad': {
        const s = Math.min(v.halfH * 0.88, v.halfW * 0.85);
        PE.setShape(S.pad, { scale: s, ox: 0, oy: v.halfH * 0.12, tilt: 0.35, repel: 1, baseRotX: 0, baseRotY: 0 });
        break;
      }
      case 'card': {
        const d = buildDrumShape(v);
        PE.setShape(d.pts, { scale: 1, ox: d.ox, oy: d.oy, tilt: 0.24, repel: 0.55, baseRotY: -0.15, baseRotX: 0.065, keepOrder: !!keepOrder });
        break;
      }
      case 'list':
        PE.setShape(buildListShape(v), { scale: 1, ox: 0, oy: 0, tilt: 0.05, repel: 0.5, baseRotX: 0, baseRotY: 0, keepOrder: !!keepOrder });
        break;
    }
  }

  /* ---------- 翻页 ---------- */
  const dots = $('#dots');
  if (dots) {
    ['HOME', 'CONTACT', 'WORKS'].forEach((name, i) => {
      const b = document.createElement('button');
      b.innerHTML = `<span>${name}</span>`;
      b.onclick = () => setPage(i);
      dots.appendChild(b);
    });
  }

  function setPage(n) {
    n = Math.max(0, Math.min(2, n));
    if (n === page) return;
    page = n;
    pages.forEach((el, i) => el.classList.toggle('active', i === n));
    if (dots) [...dots.children].forEach((d, i) => d.classList.toggle('on', i === n));
    document.body.dataset.page = n;
    if (n === 0) mode = 'hero';
    else if (n === 1) mode = 'contact';
    else mode = started ? (listMode ? 'list' : 'card') : 'pad';
    n === 1 ? startCycle() : stopCycle();
    apply();
  }

  let lockUntil = 0;
  function navigate(dir) {
    const now = performance.now();
    if (now < lockUntil) return;
    if (page === 2 && listMode) return;
    if (page === 2 && started) {
      const ni = cardIndex + dir;
      if (ni >= 0 && ni < projects.length) { setCard(ni); lockUntil = now + 520; return; }
      if (dir > 0) { PE.pulse(0.02); lockUntil = now + 400; return; }
    }
    const np = page + dir;
    if (np < 0 || np > 2) return;
    setPage(np);
    lockUntil = now + 1000;
  }

  window.addEventListener('wheel', e => {
    if (page === 2 && listMode) return;          // 列表模式：原生滚动
    e.preventDefault();
    if (Math.abs(e.deltaY) < 4) return;
    navigate(e.deltaY > 0 ? 1 : -1);
  }, { passive: false });

  window.addEventListener('keydown', e => {
    if (['ArrowDown', 'PageDown'].includes(e.key)) navigate(1);
    else if (['ArrowUp', 'PageUp'].includes(e.key)) navigate(-1);
    else if ((e.key === 'Enter' || e.key === ' ') && page === 2 && !started) start();
    else if (e.key === 'Escape' && listMode) exitList();
  });

  /* ---------- 指针 ---------- */
  function pointer(x, y) { PE.setPointer(x / innerWidth * 2 - 1, -(y / innerHeight * 2 - 1)); }
  window.addEventListener('mousemove', e => pointer(e.clientX, e.clientY));
  document.addEventListener('mouseleave', () => PE.pointerLeave());
  let ty0 = null;
  window.addEventListener('touchstart', e => { ty0 = e.touches[0].clientY; pointer(e.touches[0].clientX, ty0); }, { passive: true });
  window.addEventListener('touchmove', e => pointer(e.touches[0].clientX, e.touches[0].clientY), { passive: true });
  window.addEventListener('touchend', e => {
    PE.pointerLeave();
    if (ty0 == null || listMode) return;
    const dy = ty0 - e.changedTouches[0].clientY;
    if (Math.abs(dy) > 50) navigate(dy > 0 ? 1 : -1);
    ty0 = null;
  });

  /* ---------- 联系方式 ---------- */
  const list = $('#contact-list');
  (cfg.contacts || []).forEach(c => {
    const li = document.createElement('li');
    li.className = 'contact-item';
    li.innerHTML = `<span class="ci-label">${esc(c.label)}</span>
      <a class="ci-value" href="${esc(c.href || '#')}">${esc(c.value)}</a>
      <button class="ci-copy" type="button">COPY</button>`;
    li.addEventListener('mouseenter', () => { if (c.shape && S[c.shape]) { hoverIcon = c.shape; showIcon(c.shape); } });
    li.addEventListener('mouseleave', () => { hoverIcon = null; });
    li.querySelector('.ci-copy').addEventListener('click', () => copy(c.value));
    list.appendChild(li);
  });

  function showIcon(k) {
    if (k === curIcon) return;
    curIcon = k; iconIdx = iconOrder.indexOf(k);
    const n = $('#shape-name');
    if (n) {
      n.classList.remove('flash'); void n.offsetWidth; n.classList.add('flash');
      n.textContent = ICON_NAMES[k];
    }
    if (mode === 'contact') apply();
  }
  function startCycle() {
    stopCycle();
    cycleTimer = setInterval(() => { if (!hoverIcon) showIcon(iconOrder[(iconIdx + 1) % iconOrder.length]); }, 3200);
  }
  function stopCycle() { clearInterval(cycleTimer); cycleTimer = null; }

  function copy(text) {
    const done = () => toast('已复制：' + text);
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, fallback);
    else fallback();
    function fallback() {
      const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select();
      try { document.execCommand('copy'); done(); } catch (e) { toast(text); }
      t.remove();
    }
  }
  let toastT;
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 1800);
  }

  /* ---------- 开始：手柄 → 四散 → 卡片 ---------- */
  $('#start-screen').addEventListener('click', start);
  function start() {
    if (started) return;
    started = true;
    document.body.classList.add('started');
    PE.explode();
    setTimeout(() => { if (page === 2 && !listMode) { mode = 'card'; apply(); } }, 750);
  }

  /* ---------- 滚筒 ---------- */
  const STEP = 36;          // 每张卡在滚筒上相隔的角度
  const stage = $('#drum-stage'), drumTilt = $('#drum-tilt'), drum = $('#drum'), listEl = $('#list');
  let R = 600, drumCards = [], listCards = [], clickT = null;

  PE.onFrame(r => {
    if (drumTilt && page === 2 && started && !listMode) {
      drumTilt.style.transform = `rotateY(${r.y}rad) rotateX(${-r.x}rad)`;
    }
  });

  function cardHTML(p, i) {
    if (p.comingSoon) {
      return `<div class="card-soon"><span>${esc(p.name || '尽情期待')}</span></div>`;
    }
    const img = p.image
      ? `<img src="${esc(p.image)}" alt="${esc(p.name)}" draggable="false">`
      : `<div class="img-slot"><span>IMAGE SLOT</span><small>在 js/data.js 中填写 image</small></div>`;
    const link = p.link
      ? `<a class="card-link" href="${esc(p.link)}" target="_blank" rel="noopener">${esc(p.linkText || '前往查看')} ↗</a>`
      : `<span class="card-link disabled">链接待填写 ↗</span>`;
    return `<div class="card-info">
        <div class="card-no">No.${String(i + 1).padStart(2, '0')}</div>
        <h3 class="card-name">${esc(p.name || '未命名作品')}</h3>
        ${link}
        <p class="card-desc">${esc(p.desc || '游戏介绍待填写。')}</p>
      </div>
      <div class="card-media">${img}</div>`;
  }

  function buildCards() {
    projects.forEach((p, i) => {
      const d = document.createElement('article');
      d.className = 'card drum-card' + (p.comingSoon ? ' card-is-soon' : '');
      d.innerHTML = cardHTML(p, i);
      d.addEventListener('click', e => {
        if (i === cardIndex) return;
        e.preventDefault();
        clearTimeout(clickT); clickT = setTimeout(() => setCard(i), 260);
      });
      drum.appendChild(d); drumCards.push(d);

      const l = document.createElement('article');
      l.className = 'card list-card' + (p.comingSoon ? ' card-is-soon' : '');
      l.innerHTML = cardHTML(p, i);
      l.style.setProperty('--d', (i * 0.06) + 's');
      l.addEventListener('click', e => { if (e.target.closest('a')) return; exitList(i); });
      listEl.appendChild(l); listCards.push(l);

      [d, l].forEach(cardEl => {
        const im = cardEl.querySelector('.card-media img');
        if (im) im.addEventListener('load', () => { if (mode === 'card' || mode === 'list') apply(true); });
      });
    });
    if (!projects.length) drum.innerHTML = '<div class="empty">在 js/data.js 的 PROJECTS 里添加作品</div>';
  }

  function layoutDrum() {
    const H = stage.offsetHeight || stage.getBoundingClientRect().height;
    const focalPx = innerHeight / (2 * Math.tan(22.5 * Math.PI / 180));
    stage.style.perspective = focalPx + 'px';
    R = H / 2 / Math.tan(STEP / 2 * Math.PI / 180) + 38;
    drumCards.forEach((el, i) => { el.style.transform = `rotateX(${-i * STEP}deg) translateZ(${R}px)`; });
    updateDrum();
  }

  function updateDrum() {
    drum.style.transform = `translateZ(${-R}px) rotateX(${cardIndex * STEP}deg)`;
    drumCards.forEach((el, i) => {
      const d = Math.abs(i - cardIndex);
      el.classList.toggle('front', d === 0);
      el.classList.toggle('side', d > 0);
      el.style.opacity = d === 0 ? 1 : d === 1 ? 0.6 : d === 2 ? 0.25 : 0;
      el.style.visibility = d > 2 ? 'hidden' : 'visible';
    });
    const counter = $('#drum-counter');
    if (counter) {
      counter.innerHTML = projects.length
        ? `<b>${String(cardIndex + 1).padStart(2, '0')}</b> / ${String(projects.length).padStart(2, '0')}` : '';
    }
  }

  function setCard(i) {
    if (i === cardIndex) return;
    cardIndex = i;
    updateDrum();
    PE.pulse(0.02);
    if (mode === 'card') apply(true);     // 粒子平滑流动重组到新滚筒位置
  }

  /* 双击滚筒侧面 → 展开列表 */
  stage.addEventListener('dblclick', e => {
    clearTimeout(clickT);
    const front = e.target.closest('.drum-card.front');
    if (front) return;
    enterList();
  });

  function enterList() {
    if (listMode) return;
    listMode = true;
    document.body.classList.add('list-mode');
    $('#list-stage').scrollTop = 0;
    PE.explode();
    mode = 'list'; apply();
  }
  function exitList(i) {
    if (!listMode) return;
    listMode = false;
    document.body.classList.remove('list-mode');
    if (typeof i === 'number') { cardIndex = i; updateDrum(); }
    mode = 'card';
    setTimeout(apply, 60);
  }
  $('#list-back').addEventListener('click', () => exitList());
  $('#list-stage').addEventListener('dblclick', e => { if (!e.target.closest('.card')) exitList(); });
  let lsScrollT;
  $('#list-stage').addEventListener('scroll', () => {
    if (!listMode) return;
    clearTimeout(lsScrollT);
    lsScrollT = setTimeout(() => { if (mode === 'list') apply(true); }, 30);
  }, { passive: true });

  /* ---------- 启动 ---------- */
  buildCards();
  layoutDrum();
  setPage(0);

  let rzT;
  window.addEventListener('resize', () => {
    clearTimeout(rzT);
    rzT = setTimeout(() => { PE.resize(); layoutDrum(); apply(); }, 150);
  });
})();
