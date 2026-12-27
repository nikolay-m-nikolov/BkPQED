(() => {
  const body = document.body;
  const documentEl = document.getElementById('document');
  if (!documentEl) return;

  const nodes = [...document.querySelectorAll('.doc-node')];
  const links = [...document.querySelectorAll('.full-document-toc a[href^="#"]')];
  const modeButtons = [...document.querySelectorAll('[data-mode]')];
  const viewStatus = document.getElementById('view-status');
  const outlineBulkControls = document.getElementById('outline-bulk-controls');
  const collapseAllButton = document.querySelector('[data-action="collapse-all"]');
  const expandAllButton = document.querySelector('[data-action="expand-all"]');
  const currentSectionNumber = document.getElementById('current-section-number');
  const contextSectionLine = document.getElementById('context-section-line');
  const stickyControls = document.getElementById('sticky-controls');
  const readingCard = document.querySelector('.reading-card');
  const contentsDrawer = document.getElementById('contents-drawer');
  const contentsToggle = document.querySelector('[data-action="toggle-contents"]');
  const contentsClose = document.querySelector('[data-action="close-contents"]');
  const drawerLinks = [...document.querySelectorAll('.drawer-toc a[href^="#"]')];
  const pagePosition = document.getElementById('page-position');
  const prevButton = document.querySelector('[data-action="previous"]');
  const nextButton = document.querySelector('[data-action="next"]');
  const versionId = body.dataset.versionId || 'current';
  const modeKey = `bkpqed-reading-mode-${versionId}`;
  const openKey = `bkpqed-open-nodes-${versionId}`;
  const internalBackStack = [];
  const internalForwardStack = [];

  function decodeFragment(value) {
    try { return decodeURIComponent(String(value || '').replace(/^#/, '')); }
    catch (_) { return String(value || '').replace(/^#/, ''); }
  }

  function preferredScrollBehavior() {
    return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
  }

  function updateStickyControlsHeight() {
    if (!stickyControls) return;
    const height = Math.ceil(stickyControls.getBoundingClientRect().height);
    document.documentElement.style.setProperty('--sticky-controls-height', `${height}px`);
  }

  function setContentsOpen(open, {restoreFocus = true} = {}) {
    const willOpen = Boolean(open);
    body.classList.toggle('contents-open', willOpen);
    contentsToggle?.setAttribute('aria-expanded', String(willOpen));
    contentsDrawer?.setAttribute('aria-hidden', String(!willOpen));
    if (willOpen) {
      closeMenus();
      window.BkPQEDMath?.prioritize(contentsDrawer);
      requestAnimationFrame(() => contentsClose?.focus({preventScroll: true}));
    } else if (restoreFocus) {
      contentsToggle?.focus({preventScroll: true});
    }
  }

  function readValue(key) { try { return localStorage.getItem(key); } catch (_) { return null; } }
  function writeValue(key, value) { try { localStorage.setItem(key, value); } catch (_) {} }

  let mode = readValue(modeKey) || body.dataset.defaultView || 'full';
  let currentId = '';
  let activeFrame = 0;

  function ancestorsOf(node) {
    const result = [];
    let parent = node.parentElement?.closest('.doc-node');
    while (parent) { result.unshift(parent); parent = parent.parentElement?.closest('.doc-node'); }
    return result;
  }

  function nodeType(node) {
    if (!node) return 'документ';
    if (!(node.dataset.number || '').trim()) return 'неномериран раздел';
    const level = Number.parseInt(node.dataset.level || '1', 10);
    if (level === 1) return 'раздел';
    if (level === 2) return 'подраздел';
    if (level === 3) return 'подподраздел';
    return Number.isFinite(level) ? `ниво ${level}` : 'раздел';
  }

  function updateViewStatus() {
    if (!viewStatus) return;
    const label = mode === 'full' ? 'пълен текст' : 'по точки';
    viewStatus.textContent = `Изглед: ${label}`;
    viewStatus.title = `Изглед: ${label}`;
  }

  let suppressToggle = false;
  function readOpenNodes() {
    let stored = [];
    try { stored = JSON.parse(readValue(openKey) || '[]'); } catch (_) { stored = []; }
    return new Set(Array.isArray(stored) ? stored : []);
  }
  let outlineOpenIds = readOpenNodes();

  function persistOutlineOpenNodes() {
    writeValue(openKey, JSON.stringify([...outlineOpenIds]));
  }

  function captureOutlineOpenNodes() {
    outlineOpenIds = new Set(nodes.filter(node => node.open).map(node => node.id));
    persistOutlineOpenNodes();
  }

  function applyOpenState(kind) {
    suppressToggle = true;
    nodes.forEach(node => {
      const shouldOpen = kind === 'full' ? true : outlineOpenIds.has(node.id);
      if (node.open !== shouldOpen) node.open = shouldOpen;
    });
    suppressToggle = false;
  }

  function updateBulkControls() {
    if (!outlineBulkControls) return;
    const isOutline = mode === 'outline';
    outlineBulkControls.hidden = !isOutline;
    if (!isOutline) return;
    const openCount = nodes.reduce((count, node) => count + Number(node.open), 0);
    if (collapseAllButton) collapseAllButton.disabled = openCount === 0;
    if (expandAllButton) expandAllButton.disabled = openCount === nodes.length;
  }

  function updateAllExpandedState() {
    documentEl.classList.remove('all-expanded');
    readingCard?.classList.toggle('show-full-intro', mode === 'full');
    updateBulkControls();
  }

  function setAllOutlineNodes(open) {
    if (mode !== 'outline') return;
    suppressToggle = true;
    nodes.forEach(node => {
      const shouldOpen = Boolean(open);
      if (node.open !== shouldOpen) node.open = shouldOpen;
    });
    suppressToggle = false;
    outlineOpenIds = new Set(open ? nodes.map(node => node.id) : []);
    persistOutlineOpenNodes();
    updateAllExpandedState();
    scheduleActiveFromScroll();
    window.dispatchEvent(new CustomEvent('bkpqed-layout-changed', {detail: {reason: 'bulk-outline'}}));
  }

  function setMode(newMode) {
    const nextMode = newMode === 'outline' ? 'outline' : 'full';
    if (mode === 'outline' && nextMode !== 'outline') captureOutlineOpenNodes();
    mode = nextMode;
    writeValue(modeKey, mode);
    applyOpenState(mode);
    documentEl.classList.toggle('full-mode', mode === 'full');
    documentEl.classList.toggle('outline-mode', mode === 'outline');
    modeButtons.forEach(button => {
      const active = button.dataset.mode === mode;
      button.classList.toggle('is-current', active);
      button.setAttribute('aria-pressed', String(active));
    });
    nodes.forEach(node => {
      const summary = node.querySelector(':scope > .doc-summary');
      if (summary) summary.tabIndex = mode === 'full' ? -1 : 0;
    });
    updateViewStatus();
    updateAllExpandedState();
    scheduleActiveFromScroll();
    updateStickyControlsHeight();
    window.dispatchEvent(new CustomEvent('bkpqed-layout-changed', {detail: {reason: 'mode'}}));
  }


  function updateActive(node) {
    currentId = node?.id || '';
    const ownNumber = node?.dataset?.number?.trim() || '';
    const numberedAncestor = node ? [...ancestorsOf(node)].reverse().find(item => item.dataset.number?.trim()) : null;
    const displayedNumber = ownNumber || numberedAncestor?.dataset.number?.trim() || '—';
    if (currentSectionNumber) currentSectionNumber.textContent = displayedNumber;
    updateViewStatus(node);
    if (contextSectionLine) {
      const title = node?.dataset?.title?.trim() || 'начало';
      contextSectionLine.title = `Пертурбативна КЕД: § ${displayedNumber} — ${title}`;
    }
    drawerLinks.forEach(link => {
      const id = decodeURIComponent(link.getAttribute('href').replace(/^#/, ''));
      const active = Boolean(currentId) && id === currentId;
      link.classList.toggle('is-active', active);
      if (active) link.setAttribute('aria-current', 'location'); else link.removeAttribute('aria-current');
    });
    if (pagePosition) {
      const index = nodes.indexOf(node);
      pagePosition.textContent = node ? `${index + 1} / ${nodes.length}` : '';
      if (prevButton) prevButton.disabled = index <= 0;
      if (nextButton) nextButton.disabled = index < 0 || index >= nodes.length - 1;
    }
  }

  function findActiveNodeFromScroll() {
    const threshold = (stickyControls?.getBoundingClientRect().bottom || 0) + 56;
    let candidate = nodes[0] || null;
    for (const node of nodes) {
      const summary = node.querySelector(':scope > .doc-summary');
      if (!summary || summary.getClientRects().length === 0) continue;
      if (summary.getBoundingClientRect().top <= threshold) candidate = node;
      else break;
    }
    if (candidate && candidate.id !== currentId) updateActive(candidate);
  }

  function scheduleActiveFromScroll() {
    if (activeFrame) return;
    activeFrame = requestAnimationFrame(() => {
      activeFrame = 0;
      findActiveNodeFromScroll();
    });
  }

  function openNode(target, {push = true, scroll = true} = {}) {
    if (!target) return;
    const destination = target;
    const node = target.classList?.contains('doc-node') ? target : target.closest?.('.doc-node');
    if (!node) {
      if (push && target.id) {
        internalBackStack.push(decodeFragment(location.hash) || 'top');
        internalForwardStack.length = 0;
        history.pushState({bkpqed: true, id: target.id}, '', `#${encodeURIComponent(target.id)}`);
      }
      if (scroll) target.scrollIntoView({behavior: preferredScrollBehavior(), block: 'center'});
      return;
    }
    ancestorsOf(node).forEach(parent => { parent.open = true; });
    node.open = true;
    if (mode === 'outline') {
      ancestorsOf(node).forEach(parent => outlineOpenIds.add(parent.id));
      outlineOpenIds.add(node.id);
      persistOutlineOpenNodes();
    }
    updateAllExpandedState();
    window.BkPQEDMath?.prioritize(destination);
    updateActive(node);
    const destinationId = destination.id || node.id;
    if (push) {
      internalBackStack.push(decodeFragment(location.hash) || 'top');
      internalForwardStack.length = 0;
      history.pushState({bkpqed: true, id: destinationId}, '', `#${encodeURIComponent(destinationId)}`);
    }
    if (scroll) destination.scrollIntoView({behavior: preferredScrollBehavior(), block: destination === node ? 'start' : 'center'});
  }

  function resolveHash({scroll = true} = {}) {
    const id = decodeFragment(location.hash);
    if (!id || id === 'top') { updateActive(nodes[0] || null); return; }
    const target = document.getElementById(id);
    if (target) openNode(target, {push: false, scroll});
  }

  function closeMenus(exception = null) {
    document.querySelectorAll('[data-menu-toggle]').forEach(button => {
      const id = button.dataset.menuToggle;
      const menu = document.getElementById(id);
      if (!menu || id === exception) return;
      menu.hidden = true;
      button.setAttribute('aria-expanded', 'false');
    });
  }

  function toggleMenu(button) {
    setContentsOpen(false, {restoreFocus: false});
    const id = button.dataset.menuToggle;
    const menu = document.getElementById(id);
    if (!menu) return;
    const willOpen = menu.hidden;
    closeMenus(id);
    menu.hidden = !willOpen;
    button.setAttribute('aria-expanded', String(willOpen));
  }

  updateStickyControlsHeight();
  history.replaceState({bkpqed: true, id: decodeFragment(location.hash) || 'top'}, '', location.href);
  setMode(mode);
  if (location.hash) resolveHash({scroll: false});
  else updateActive(nodes[0] || null);
  scheduleActiveFromScroll();

  nodes.forEach(node => node.addEventListener('toggle', () => {
    if (suppressToggle) return;
    if (mode === 'outline') {
      if (node.open) outlineOpenIds.add(node.id); else outlineOpenIds.delete(node.id);
      persistOutlineOpenNodes();
    }
    updateAllExpandedState();
    scheduleActiveFromScroll();
    window.dispatchEvent(new CustomEvent('bkpqed-layout-changed', {detail: {reason: 'node-toggle'}}));
  }));

  document.addEventListener('click', event => {
    const summary = event.target.closest('.doc-summary');
    const summaryInteractive = event.target.closest('a, button, input, select, textarea, [role="button"]');
    if (mode === 'full' && summary && !summaryInteractive) {
      event.preventDefault();
      return;
    }
    const menuToggle = event.target.closest('[data-menu-toggle]');
    if (menuToggle) { event.preventDefault(); toggleMenu(menuToggle); return; }

    const action = event.target.closest('[data-action]');
    if (action) {
      if (action.dataset.action === 'toggle-contents') {
        setContentsOpen(!body.classList.contains('contents-open'), {restoreFocus: false});
        return;
      }
      if (action.dataset.action === 'close-contents') {
        setContentsOpen(false);
        return;
      }
      if (action.dataset.action === 'toggle-archive-list') {
        const list = document.getElementById('archive-version-list');
        const expanded = action.getAttribute('aria-expanded') === 'true';
        if (list) list.hidden = expanded;
        action.setAttribute('aria-expanded', String(!expanded));
      }
      if (action.dataset.action === 'back') {
        if (internalBackStack.length) {
          internalForwardStack.push(decodeFragment(location.hash) || 'top');
          internalBackStack.pop();
          history.back();
        } else {
          history.replaceState({bkpqed: true, id: 'top'}, '', '#top');
          document.getElementById('top')?.scrollIntoView({behavior: preferredScrollBehavior(), block: 'start'});
          updateActive(nodes[0] || null);
        }
        return;
      }
      if (action.dataset.action === 'forward') {
        if (internalForwardStack.length) {
          internalBackStack.push(decodeFragment(location.hash) || 'top');
          internalForwardStack.pop();
          history.forward();
        }
        return;
      }
      if (action.dataset.action === 'top') {
        document.getElementById('top')?.scrollIntoView({behavior: preferredScrollBehavior(), block: 'start'});
        updateActive(nodes[0] || null);
        return;
      }
      if (action.dataset.action === 'collapse-all') {
        setAllOutlineNodes(false);
        return;
      }
      if (action.dataset.action === 'expand-all') {
        setAllOutlineNodes(true);
        return;
      }
      if (action.dataset.action === 'previous' || action.dataset.action === 'next') {
        let index = nodes.findIndex(node => node.id === currentId);
        if (index < 0) index = 0;
        index += action.dataset.action === 'previous' ? -1 : 1;
        if (nodes[index]) openNode(nodes[index]);
      }
    }

    const modeButton = event.target.closest('[data-mode]');
    if (modeButton) { setMode(modeButton.dataset.mode); closeMenus(); setContentsOpen(false, {restoreFocus: false}); }

    const internal = event.target.closest('a[href^="#"]');
    if (internal && internal.getAttribute('href') !== '#top') {
      const id = decodeFragment(internal.getAttribute('href'));
      const target = document.getElementById(id);
      if (target) {
        event.preventDefault();
        const fromDrawer = Boolean(internal.closest('.contents-drawer'));
        openNode(target);
        closeMenus();
        if (fromDrawer) setContentsOpen(false, {restoreFocus: false});
      }
    }

    if (!event.target.closest('.dropdown-cell')) closeMenus();
  });

  window.addEventListener('popstate', () => resolveHash({scroll: true}));
  window.addEventListener('hashchange', () => resolveHash({scroll: true}));
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      closeMenus();
      if (body.classList.contains('contents-open')) setContentsOpen(false);
    }
    if (event.altKey && event.key === 'ArrowLeft' && prevButton) { event.preventDefault(); prevButton.click(); }
    if (event.altKey && event.key === 'ArrowRight' && nextButton) { event.preventDefault(); nextButton.click(); }
  });

  window.addEventListener('resize', updateStickyControlsHeight);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', updateStickyControlsHeight);

  window.addEventListener('scroll', scheduleActiveFromScroll, {passive: true});
  window.addEventListener('resize', scheduleActiveFromScroll, {passive: true});
  window.addEventListener('bkpqed-formulas-ready', () => {
    if (location.hash && location.hash !== '#top') resolveHash({scroll: true});
  }, {once: true});
})();

/* Fit long publication titles after fonts, zoom and orientation changes. */
(() => {
  const titles = [...document.querySelectorAll('[data-fit-title]')];
  if (!titles.length) return;
  let probe;
  function getProbe() {
    if (probe) return probe;
    probe = document.createElement('span');
    probe.setAttribute('aria-hidden', 'true');
    Object.assign(probe.style, {position: 'fixed', insetInlineStart: '-10000px', insetBlockStart: '-10000px', visibility: 'hidden', whiteSpace: 'nowrap', pointerEvents: 'none', contain: 'layout style paint'});
    document.body.appendChild(probe);
    return probe;
  }
  function numericLineHeight(style, fontSize) { const parsed = Number.parseFloat(style.lineHeight); return Number.isFinite(parsed) ? parsed : fontSize * 1.12; }
  function fitTitle(title) {
    title.style.removeProperty('--fit-title-size');
    title.dataset.fitState = 'natural';
    const available = title.clientWidth;
    if (!available) return;
    let style = getComputedStyle(title);
    const naturalSize = Number.parseFloat(style.fontSize);
    const preferredMinimum = Number.parseFloat(title.dataset.fitMin || '16');
    const hardMinimum = Number.parseFloat(title.dataset.fitHardMin || '12');
    const maximumLines = Number.parseInt(title.dataset.fitLines || '4', 10);
    if (!Number.isFinite(naturalSize) || !Number.isFinite(preferredMinimum) || !Number.isFinite(hardMinimum)) return;
    const p = getProbe();
    for (const prop of ['fontFamily', 'fontStyle', 'fontVariant', 'fontWeight', 'fontStretch', 'letterSpacing', 'textTransform']) p.style[prop] = style[prop];
    p.style.fontSize = `${naturalSize}px`;
    let longestWord = 0;
    for (const word of title.textContent.trim().split(/\s+/).filter(Boolean)) { p.textContent = word; longestWord = Math.max(longestWord, p.getBoundingClientRect().width); }
    const exactWordFit = longestWord > 0 ? naturalSize * (available / longestWord) * 0.965 : naturalSize;
    let fitted = longestWord > available
      ? Math.max(hardMinimum, Math.min(naturalSize, exactWordFit))
      : naturalSize;
    if (fitted < preferredMinimum && exactWordFit >= preferredMinimum) fitted = preferredMinimum;
    title.style.setProperty('--fit-title-size', `${fitted.toFixed(2)}px`);
    style = getComputedStyle(title);
    let lineHeight = numericLineHeight(style, fitted);
    let guard = 0;
    while (title.scrollHeight > lineHeight * maximumLines + 1 && fitted > hardMinimum && guard < 80) {
      fitted = Math.max(hardMinimum, fitted - 0.35);
      title.style.setProperty('--fit-title-size', `${fitted.toFixed(2)}px`);
      style = getComputedStyle(title);
      lineHeight = numericLineHeight(style, fitted);
      guard += 1;
    }
    /* Final width guard: never allow a single unbroken title word outside its box. */
    p.style.fontSize = `${fitted}px`;
    let fittedLongestWord = 0;
    for (const word of title.textContent.trim().split(/\s+/).filter(Boolean)) { p.textContent = word; fittedLongestWord = Math.max(fittedLongestWord, p.getBoundingClientRect().width); }
    if (fittedLongestWord > available + 0.5 && fitted > hardMinimum) {
      fitted = Math.max(hardMinimum, fitted * (available / fittedLongestWord) * 0.96);
      title.style.setProperty('--fit-title-size', `${fitted.toFixed(2)}px`);
    }
    if (fitted < naturalSize - 0.25) title.dataset.fitState = 'reduced';
  }
  let frame = 0;
  function fitAll() { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => titles.forEach(fitTitle)); }
  const observer = 'ResizeObserver' in window ? new ResizeObserver(fitAll) : null;
  titles.forEach(title => observer?.observe(title.closest('.title-card') || title));
  window.addEventListener('resize', fitAll, {passive: true});
  window.addEventListener('orientationchange', fitAll, {passive: true});
  document.fonts?.ready.then(fitAll).catch(() => {});
  fitAll();
})();

/* Progressive MathJax rendering and the same formula controls, without blocking first paint. */
(() => {
  const DISPLAY_SELECTOR = 'math[display="block"]';
  const BUILD_TOKEN = document.querySelector('meta[name="site-build"]')?.content?.trim() || 'current';
  const mathJaxUrl = new URL('assets/mathjax/mml-svg.js', document.baseURI);
  mathJaxUrl.searchParams.set('v', BUILD_TOKEN);

  const records = [];
  const activeRecords = new Set();
  const recordByShell = new WeakMap();
  const recordByElement = new WeakMap();
  const queuedMath = new WeakSet();
  const completedMath = new WeakSet();
  const pending = [];
  const pendingSet = new Set();
  let processScheduled = false;
  let processing = false;
  let mathLoadPromise = null;
  let refreshFrame = 0;
  let announcedReady = false;

  const resizeObserver = 'ResizeObserver' in window
    ? new ResizeObserver(entries => {
        const touched = new Set();
        entries.forEach(entry => {
          const record = recordByElement.get(entry.target);
          if (record) touched.add(record);
        });
        scheduleRefresh(touched);
      })
    : null;

  function makeButton(label, direction) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'formula-scroll-button';
    button.dataset.formulaDirection = String(direction);
    button.setAttribute('aria-label', direction < 0 ? 'Премести формулата наляво' : 'Премести формулата надясно');
    button.textContent = label;
    return button;
  }

  function ensureControls(record) {
    if (record.controls) return;
    const controls = document.createElement('div');
    controls.className = 'formula-controls';
    controls.hidden = true;
    const left = makeButton('←', -1);
    const range = document.createElement('input');
    range.type = 'range';
    range.className = 'formula-range';
    range.min = '0';
    range.max = '0';
    range.step = '1';
    range.value = '0';
    range.setAttribute('aria-label', 'Хоризонтално положение на формулата');
    const right = makeButton('→', 1);
    controls.append(left, range, right);
    record.shell.appendChild(controls);
    record.controls = controls;
    record.range = range;
    activeRecords.add(record);
    resizeObserver?.observe(record.viewport);
    resizeObserver?.observe(record.content);

    range.addEventListener('input', () => { record.viewport.scrollLeft = Number(range.value); });
    controls.addEventListener('click', event => {
      const button = event.target.closest('[data-formula-direction]');
      if (!button) return;
      const direction = Number(button.dataset.formulaDirection || 0);
      record.viewport.scrollBy({
        left: direction * Math.max(90, record.viewport.clientWidth * 0.72),
        behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
      });
    });
  }

  function createShell(formula) {
    const existingShell = formula.closest('.formula-shell');
    if (existingShell) return recordByShell.get(existingShell) || null;

    const shell = document.createElement('div');
    shell.className = 'formula-shell';
    const viewport = document.createElement('div');
    viewport.className = 'formula-viewport';
    viewport.tabIndex = -1;
    const content = document.createElement('div');
    content.className = 'formula-content';
    content.appendChild(formula);
    viewport.appendChild(content);
    shell.appendChild(viewport);

    const record = {shell, viewport, content, controls: null, range: null};
    records.push(record);
    recordByShell.set(shell, record);
    recordByElement.set(viewport, record);
    recordByElement.set(content, record);
    viewport.addEventListener('scroll', () => {
      if (!record.range) return;
      const maximum = Math.max(0, viewport.scrollWidth - viewport.clientWidth);
      if (maximum > 1) record.range.value = String(Math.min(maximum, Math.max(0, viewport.scrollLeft)));
    }, {passive: true});

    viewport.addEventListener('keydown', event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      viewport.scrollBy({
        left: (event.key === 'ArrowLeft' ? -1 : 1) * Math.max(60, viewport.clientWidth * 0.35),
        behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
      });
    });

    let drag = null;
    viewport.addEventListener('pointerdown', event => {
      if (event.pointerType === 'touch' || viewport.scrollWidth <= viewport.clientWidth + 1) return;
      drag = {id: event.pointerId, x: event.clientX, left: viewport.scrollLeft};
      shell.classList.add('is-dragging');
      viewport.setPointerCapture?.(event.pointerId);
    });
    viewport.addEventListener('pointermove', event => {
      if (drag && drag.id === event.pointerId) viewport.scrollLeft = drag.left - (event.clientX - drag.x);
    });
    const endDrag = event => {
      if (!drag || (event && drag.id !== event.pointerId)) return;
      drag = null;
      shell.classList.remove('is-dragging');
    };
    viewport.addEventListener('pointerup', endDrag);
    viewport.addEventListener('pointercancel', endDrag);
    return record;
  }

  function removeEmptyParagraphs(cell) {
    [...cell.querySelectorAll(':scope > p')].forEach(p => {
      if (!p.textContent.trim() && !p.querySelector('img, svg, math, mjx-container')) p.remove();
    });
  }

  function wrapTableFormula(table) {
    const row = table.rows?.[0];
    const cell = row?.cells?.[0];
    if (!cell) return null;
    const existing = cell.querySelector(':scope > .formula-shell');
    if (existing) return recordByShell.get(existing) || null;
    const formula = cell.querySelector(DISPLAY_SELECTOR);
    if (!formula) return null;
    removeEmptyParagraphs(cell);
    formula.remove();
    const record = createShell(formula);
    if (!record) return null;
    cell.classList.add('formula-cell');
    cell.appendChild(record.shell);
    table.classList.add('formula-table');
    return record;
  }

  function wrapStandaloneFormula(formula) {
    const existingShell = formula.closest('.formula-shell');
    if (existingShell) return recordByShell.get(existingShell) || null;
    if (formula.closest('table.equation, table.equation-star')) {
      return wrapTableFormula(formula.closest('table.equation, table.equation-star'));
    }
    const parent = formula.parentElement;
    if (!parent) return null;
    const nextSibling = formula.nextSibling;
    const replaceEmptyParagraph = parent.tagName === 'P' && !parent.textContent.trim();
    const record = createShell(formula);
    if (!record) return null;
    if (replaceEmptyParagraph) parent.replaceWith(record.shell);
    else parent.insertBefore(record.shell, nextSibling);
    return record;
  }

  function wrapAllDisplayFormulas() {
    document.querySelectorAll('table.equation, table.equation-star').forEach(wrapTableFormula);
    document.querySelectorAll(DISPLAY_SELECTOR).forEach(wrapStandaloneFormula);
    document.documentElement.classList.add('formula-enhanced');
  }

  function updateRecord(record) {
    if (!record.shell.isConnected || !record.shell.getClientRects().length) return;
    ensureControls(record);
    const maximum = Math.max(0, Math.ceil(record.viewport.scrollWidth - record.viewport.clientWidth));
    const overflowing = maximum > 2;
    record.shell.classList.toggle('is-overflowing', overflowing);
    record.controls.hidden = !overflowing;
    record.viewport.tabIndex = overflowing ? 0 : -1;
    if (overflowing) {
      record.viewport.setAttribute('role', 'region');
      record.viewport.setAttribute('aria-label', 'Широка математическа формула. Плъзнете хоризонтално.');
    } else {
      record.viewport.removeAttribute('role');
      record.viewport.removeAttribute('aria-label');
      record.viewport.scrollLeft = 0;
    }
    record.range.max = String(maximum);
    record.range.value = overflowing
      ? String(Math.min(maximum, Math.max(0, record.viewport.scrollLeft)))
      : '0';
  }

  function scheduleRefresh(selection = null) {
    cancelAnimationFrame(refreshFrame);
    refreshFrame = requestAnimationFrame(() => {
      const source = selection?.size ? selection : activeRecords;
      source.forEach(updateRecord);
    });
  }

  function minimalTypesetContainer(math) {
    if (math.matches(DISPLAY_SELECTOR)) {
      const record = recordByShell.get(math.closest('.formula-shell')) || wrapStandaloneFormula(math);
      return record?.content || math.parentElement;
    }
    return math.parentElement;
  }

  function markContainerMath(container) {
    if (!container) return;
    container.querySelectorAll('math').forEach(math => {
      completedMath.add(math);
      pendingSet.delete(math);
      mathObserver?.unobserve(math);
    });
  }

  function loadMathJax() {
    if (window.MathJax?.typesetPromise && window.MathJax?.startup?.promise) {
      return Promise.resolve(window.MathJax.startup.promise).then(() => window.MathJax);
    }
    if (mathLoadPromise) return mathLoadPromise;

    mathLoadPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = mathJaxUrl.href;
      script.async = true;
      script.dataset.bkpqedMathjax = 'true';
      script.onload = () => {
        const ready = window.MathJax?.startup?.promise;
        Promise.resolve(ready).then(() => resolve(window.MathJax), reject);
      };
      script.onerror = () => reject(new Error('MathJax could not be loaded'));
      document.head.appendChild(script);
    });
    return mathLoadPromise;
  }

  function scheduleProcess(highPriority = false) {
    if (processScheduled || processing || !pending.length) return;
    processScheduled = true;
    const run = () => {
      processScheduled = false;
      processQueue();
    };
    if (highPriority) queueMicrotask(run);
    else if ('requestIdleCallback' in window) requestIdleCallback(run, {timeout: 180});
    else setTimeout(run, 16);
  }

  async function processQueue() {
    if (processing || !pending.length) return;
    processing = true;
    try {
      const batch = pending.splice(0, 20);
      const containers = [];
      const seen = new Set();
      for (const item of batch) {
        const math = item.math;
        pendingSet.delete(math);
        if (!math?.isConnected || completedMath.has(math) || math.closest('mjx-assistive-mml')) continue;
        const container = minimalTypesetContainer(math);
        if (!container || seen.has(container)) continue;
        seen.add(container);
        containers.push(container);
      }
      if (!containers.length) return;

      const mathJax = await loadMathJax();
      await mathJax.typesetPromise(containers);
      containers.forEach(markContainerMath);
      const touched = new Set();
      containers.forEach(container => {
        const shell = container.closest?.('.formula-shell');
        const record = shell ? recordByShell.get(shell) : null;
        if (record) touched.add(record);
      });
      scheduleRefresh(touched);

      if (!announcedReady) {
        announcedReady = true;
        window.dispatchEvent(new Event('bkpqed-formulas-ready'));
      }
    } catch (_) {
      // Native MathML remains usable if the optional MathJax enhancement fails.
    } finally {
      processing = false;
      if (pending.length) scheduleProcess(false);
    }
  }

  function queueMath(math, highPriority = false) {
    if (!math?.isConnected || completedMath.has(math) || queuedMath.has(math) || math.closest('mjx-assistive-mml')) return;
    queuedMath.add(math);
    pendingSet.add(math);
    if (highPriority) pending.unshift({math, highPriority: true});
    else pending.push({math, highPriority: false});
    if (math.matches(DISPLAY_SELECTOR)) {
      const record = recordByShell.get(math.closest('.formula-shell')) || wrapStandaloneFormula(math);
      if (record) {
        ensureControls(record);
        scheduleRefresh(new Set([record]));
      }
    }
    scheduleProcess(highPriority);
  }

  const mathObserver = 'IntersectionObserver' in window
    ? new IntersectionObserver(entries => {
        const ordered = entries
          .filter(entry => entry.isIntersecting && !(entry.target.closest('.contents-drawer') && !document.body.classList.contains('contents-open')))
          .sort((a, b) => Math.abs(a.boundingClientRect.top) - Math.abs(b.boundingClientRect.top));
        ordered.forEach((entry, index) => {
          mathObserver.unobserve(entry.target);
          const nearViewport = entry.boundingClientRect.top < window.innerHeight + 360;
          queueMath(entry.target, nearViewport || index < 6);
        });
      }, {rootMargin: '200px 0px 200px 0px', threshold: 0})
    : null;

  function observeMath() {
    const maths = [...document.querySelectorAll('math')].filter(math => !math.closest('mjx-assistive-mml'));
    if (mathObserver) maths.forEach(math => mathObserver.observe(math));
    else maths.forEach((math, index) => queueMath(math, index < 12));
  }

  function prioritize(target) {
    if (!target) return;
    const root = target.matches?.('math') ? target.parentElement : target;
    const maths = [];
    if (target.matches?.('math')) maths.push(target);
    root?.querySelectorAll?.('math')?.forEach(math => {
      if (maths.length < 36 && !math.closest('mjx-assistive-mml')) maths.push(math);
    });
    if (!maths.length) {
      const node = target.closest?.('.doc-node');
      node?.querySelectorAll?.('math')?.forEach(math => {
        if (maths.length < 36 && !math.closest('mjx-assistive-mml')) maths.push(math);
      });
    }
    maths.reverse().forEach(math => queueMath(math, true));
    scheduleRefresh();
  }

  function initialize() {
    const hashTarget = location.hash ? document.getElementById(decodeURIComponent(location.hash.slice(1))) : null;
    if (hashTarget) prioritize(hashTarget);

    const startProgressiveMath = () => {
      observeMath();
      if (/^https?:$/.test(location.protocol) && !document.querySelector('link[data-bkpqed-mathjax-prefetch]')) {
        const prefetch = document.createElement('link');
        prefetch.rel = 'prefetch';
        prefetch.as = 'script';
        prefetch.href = mathJaxUrl.href;
        prefetch.fetchPriority = 'low';
        prefetch.dataset.bkpqedMathjaxPrefetch = 'true';
        document.head.appendChild(prefetch);
      }
    };
    const scheduleProgressiveMath = () => {
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if ('requestIdleCallback' in window) requestIdleCallback(startProgressiveMath, {timeout: 350});
        else setTimeout(startProgressiveMath, 0);
      }));
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', scheduleProgressiveMath, {once: true});
    } else {
      scheduleProgressiveMath();
    }

    document.addEventListener('toggle', event => {
      if (event.target?.matches?.('details.doc-node')) {
        requestAnimationFrame(() => scheduleRefresh());
      }
    }, true);
    window.addEventListener('bkpqed-layout-changed', () => requestAnimationFrame(() => scheduleRefresh()));
    window.addEventListener('resize', () => scheduleRefresh(), {passive: true});
    window.addEventListener('orientationchange', () => scheduleRefresh(), {passive: true});
    document.fonts?.ready.then(() => scheduleRefresh()).catch(() => {});
  }

  window.BkPQEDMath = {prioritize, refresh: scheduleRefresh, load: loadMathJax};
  initialize();
})();
