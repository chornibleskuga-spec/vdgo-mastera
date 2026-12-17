/* =============================================================================
   ВДГО Мастер — быстрый поиск по расписанию в «Работе» и пометка «ГС»
   -----------------------------------------------------------------------------
   • Кнопка «Поиск по расписанию» в разделе «Работа»: по адресу или фамилии
     показывает, у какого слесаря адрес и есть ли у него пометка ГС.
   • У красных адресов из расписания в кейсах появляется значок «ГС»;
     по нажатию — выбор «Выполнен» / «Не выполнен» (хранится в браузере).
   ============================================================================= */
(function () {
  'use strict';

  var STATUS_KEY = 'vdgo_gs_status_v1';
  var GOOGLE_DOC_URL = 'https://docs.google.com/document/d/1binWOUH_vhknFT2r5w5nZiYrbZ6CYXZAyLFMqqVpKqQ/edit';
  var fab = null;
  var backdrop = null;
  var panel = null;
  var searchInput = null;
  var resultsBox = null;
  var subBox = null;
  var hintBox = null;
  var fillBox = null;
  var fillText = null;
  var fillBtn = null;
  var fillNote = '';
  var importing = false;
  var popover = null;
  var modalOpen = false;
  var scheduled = false;
  var caseBanner = null;
  var caseBannerText = null;
  var caseBannerBtn = null;
  var topSearch = null;
  var topSearchInput = null;
  var topResults = null;
  var topQuery = '';
  var topLastSig = '';
  var autoCreatePending = false;
  var caseAutoKey = '';

  /* Соответствие фамилий из расписания работникам кейса (как в приложении). */
  var APP_WORKER_IDS = {
    'Анисимов': 'w01',
    'Бастеев': 'w02',
    'Белоусов': 'w04',
    'Белолипецкий': 'w05',
    'Бочкарев': 'w03',
    'Ершов': 'w06',
    'Китаев': 'w07',
    'Клопов': 'w08',
    'Кувакин': 'w09',
    'Липчанский': 'w10',
    'Лукьяненко': 'w11',
    'Нерозников': 'w12',
    'Овчинников': 'w19',
    'Романенко': 'w13',
    'Севастьянов': 'w14',
    'Соловьев': 'w15',
    'Тюрин': 'w16',
    'Усов': 'w17',
    'Шибанов': 'w18',
    'Муленков': 'w20',
    'Липчанский Андрей': 'w21',
    'Пузикова': 'w22',
    'Широкова': 'w23',
    'Бондаренко': 'w24'
  };
  var APP_WORKER_NAMES = {};
  Object.keys(APP_WORKER_IDS).forEach(function (name) {
    APP_WORKER_NAMES[APP_WORKER_IDS[name]] = name;
  });

  /* Эти сотрудники не должны появляться в кейсах: мастера, техники и
     Бондаренко (он слесарь, но в кейсах не участвует). */
  var FORBIDDEN_CASE_WORKERS = ['Муленков', 'Широкова', 'Пузикова', 'Липчанский Андрей', 'Бондаренко'];

  function isForbiddenWorker(name) {
    return FORBIDDEN_CASE_WORKERS.indexOf(String(name || '').trim()) !== -1;
  }

  function S() {
    return window.VDGO_SCHEDULE || null;
  }

  function $(sel, root) {
    return (root || document).querySelector(sel);
  }

  function iconSearch() {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"><circle cx="7.2" cy="7.2" r="4.6"/><path d="m10.8 10.8 3 3"/></svg>';
  }

  function iconCopy() {
    return '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><rect x="5.2" y="5.2" width="8.2" height="8.2" rx="1.6"/><path d="M10.8 5.2V3.6c0-.8-.6-1.4-1.4-1.4H3.6c-.8 0-1.4.6-1.4 1.4v5.8c0 .8.6 1.4 1.4 1.4h1.6"/></svg>';
  }

  function isWorkView() {
    var nav = document.querySelector('#root > div > div.h-9');
    if (!nav) return false;
    var buttons = nav.querySelectorAll('button');
    for (var i = 0; i < buttons.length; i++) {
      var text = String(buttons[i].textContent || '').trim();
      if (text.indexOf('Работа') !== 0) continue;
      var style = buttons[i].getAttribute('style') || '';
      if (style.indexOf('sidebar-active-bg') !== -1) return true;
    }
    return false;
  }

  /* ------------------------------------------------------------- статусы ГС */
  function readStatuses() {
    try {
      var raw = localStorage.getItem(STATUS_KEY);
      var parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (e) {
      return {};
    }
  }

  function writeStatuses(map) {
    try {
      localStorage.setItem(STATUS_KEY, JSON.stringify(map));
    } catch (e) {}
  }

  function statusKey(entry) {
    var lib = S();
    var date = lib && lib.state.date ? lib.state.date : '';
    return date + '|' + (lib ? lib.entryKey(entry) : entry.address);
  }

  function getStatus(entry) {
    return readStatuses()[statusKey(entry)] || '';
  }

  function setStatus(entry, value) {
    var map = readStatuses();
    var key = statusKey(entry);
    if (value) map[key] = value;
    else delete map[key];
    writeStatuses(map);
  }

  function statusLabel(status) {
    if (status === 'done') return 'ГС ✓';
    if (status === 'no') return 'ГС ✕';
    return 'ГС';
  }

  function statusTitle(status) {
    if (status === 'done') return 'ГС: выполнен';
    if (status === 'no') return 'ГС: не выполнен';
    return 'ГС: нажмите, чтобы отметить';
  }

  function applyBadgeState(badge, entry) {
    var status = getStatus(entry);
    badge.textContent = statusLabel(status);
    badge.title = statusTitle(status);
    badge.setAttribute('aria-label', 'ГС — ' + entry.address + ': ' + statusTitle(status));
    badge.classList.toggle('vdgo-gs-badge--done', status === 'done');
    badge.classList.toggle('vdgo-gs-badge--no', status === 'no');
    badge.setAttribute('data-status', status);
  }

  function closePopover() {
    if (popover && popover.parentElement) popover.parentElement.removeChild(popover);
    popover = null;
  }

  function openPopover(anchor, entry) {
    closePopover();
    var lib = S();
    if (!lib) return;
    popover = document.createElement('div');
    popover.className = 'vdgo-gs-pop';
    popover.setAttribute('role', 'menu');
    popover.innerHTML =
      '<div class="vdgo-gs-pop-title">ГС · ' +
      escapeHtml(entry.address) +
      '</div>' +
      '<button type="button" data-gs="done">Выполнен</button>' +
      '<button type="button" data-gs="no">Не выполнен</button>';
    document.body.appendChild(popover);

    var current = getStatus(entry);
    popover.querySelectorAll('button').forEach(function (btn) {
      if (btn.getAttribute('data-gs') === current) btn.setAttribute('data-active', '1');
      btn.addEventListener('click', function (event) {
        event.preventDefault();
        event.stopPropagation();
        setStatus(entry, btn.getAttribute('data-gs'));
        refreshBadgesFor(entry);
        closePopover();
      });
    });

    var rect = anchor.getBoundingClientRect();
    var popRect = popover.getBoundingClientRect();
    var left = Math.min(window.innerWidth - popRect.width - 8, Math.max(8, rect.left));
    var top = rect.bottom + 6;
    if (top + popRect.height > window.innerHeight - 8) top = Math.max(8, rect.top - popRect.height - 6);
    popover.style.left = left + 'px';
    popover.style.top = top + 'px';
    popover.setAttribute('data-key', statusKey(entry));
  }

  function refreshBadgesFor(entry) {
    var key = statusKey(entry);
    document.querySelectorAll('.vdgo-gs-badge').forEach(function (badge) {
      if (badge.getAttribute('data-key') !== key) return;
      applyBadgeState(badge, entry);
    });
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  /* --------------------------------------------------------- значки ГС в кейсах */
  function hideForbiddenWorkers() {
    if (!isWorkView()) return;
    /* Карточки — по имени в заголовке; заодно снимаем ошибочную скрытость
       с карточек слесарей, если она осталась от перерисовки. */
    var cards = document.querySelectorAll('div.rounded-xl');
    for (var c = 0; c < cards.length; c++) {
      var card = cards[c];
      var header = card.querySelector('button span.truncate');
      if (!header) continue;
      var headerName = String(header.textContent || '').trim();
      if (isForbiddenWorker(headerName)) card.classList.add('vdgo-hidden-worker');
      else card.classList.remove('vdgo-hidden-worker');
    }
    /* Кнопки в нижней панели и варианты в окне «Передать адрес». */
    var spans = document.querySelectorAll('span');
    for (var i = 0; i < spans.length; i++) {
      var span = spans[i];
      var name = String(span.textContent || '').trim();
      if (!isForbiddenWorker(name)) continue;
      if (span.closest && span.closest('#root > div > div.h-9')) continue;
      var button = span.closest('button');
      if (button && !button.classList.contains('vdgo-hidden-worker')) {
        button.classList.add('vdgo-hidden-worker');
      }
    }
  }

  function decorateCases() {
    var lib = S();
    if (!lib) return;
    var spans = document.querySelectorAll('main span.truncate');
    for (var i = 0; i < spans.length; i++) {
      var span = spans[i];
      if (span.getAttribute('data-vdgo-gs-checked') === '1') continue;
      var text = String(span.textContent || '').trim();
      if (!text || text.length < 3) continue;
      var entry = lib.redByText(text);
      span.setAttribute('data-vdgo-gs-checked', '1');
      if (!entry) continue;
      var row = span.parentElement;
      if (!row) continue;
      if (row.querySelector(':scope > .vdgo-gs-badge')) continue;
      row.classList.add('vdgo-gs-row');
      var badge = document.createElement('button');
      badge.type = 'button';
      badge.className = 'vdgo-gs-badge';
      badge.setAttribute('data-key', statusKey(entry));
      badge.setAttribute('data-address', entry.address);
      applyBadgeState(badge, entry);
      badge.addEventListener('click', function (event) {
        event.preventDefault();
        event.stopPropagation();
        var currentEntry = lib.redByText(this.getAttribute('data-address'));
        if (currentEntry) openPopover(this, currentEntry);
      });
      row.insertBefore(badge, span.nextSibling);
    }
  }

  /* ------------------------------------------------------------------ модалка */
  function ensureUi() {
    if (fab) return;
    fab = document.createElement('button');
    fab.type = 'button';
    fab.className = 'vdgo-sq-fab';
    fab.hidden = true;
    fab.innerHTML = iconSearch() + '<span>Поиск по расписанию</span>';
    fab.addEventListener('click', openModal);
    document.body.appendChild(fab);

    backdrop = document.createElement('div');
    backdrop.className = 'vdgo-sq-backdrop';
    backdrop.hidden = true;
    backdrop.innerHTML = [
      '<div class="vdgo-sq-panel" role="dialog" aria-modal="true" aria-label="Поиск по расписанию">',
      '  <div class="vdgo-sq-head"><div><div class="vdgo-sq-title">Поиск по расписанию</div>',
      '    <div class="vdgo-sq-sub" data-role="sub"></div></div>',
      '    <button type="button" class="vdgo-sq-close" aria-label="Закрыть">×</button></div>',
      '  <label class="vdgo-sq-search">' + iconSearch() +
        '<input type="text" placeholder="Адрес или фамилия слесаря: веселая 31, серж ворон 57/35…" autocomplete="off" /></label>',
      '  <div class="vdgo-sq-fill" data-role="fillbox" hidden>',
      '    <div class="vdgo-sq-fill-text" data-role="filltext"></div>',
      '    <button type="button" class="vdgo-sq-fill-btn" data-role="fillbtn">Добавить все адреса в кейс</button>',
      '  </div>',
      '  <div class="vdgo-sq-hint" data-role="hint">Ищет по расписанию слесарей на дату из Google Документа. Можно ввести часть улицы, дом или фамилию.</div>',
      '  <div class="vdgo-sq-results" data-role="results"></div>',
      '</div>'
    ].join('');
    document.body.appendChild(backdrop);
    panel = backdrop.querySelector('.vdgo-sq-panel');
    searchInput = backdrop.querySelector('input');
    resultsBox = backdrop.querySelector('[data-role="results"]');
    subBox = backdrop.querySelector('[data-role="sub"]');
    hintBox = backdrop.querySelector('[data-role="hint"]');
    fillBox = backdrop.querySelector('[data-role="fillbox"]');
    fillText = backdrop.querySelector('[data-role="filltext"]');
    fillBtn = backdrop.querySelector('[data-role="fillbtn"]');
    fillBtn.addEventListener('click', startImport);

    backdrop.addEventListener('mousedown', function (event) {
      if (event.target === backdrop) closeModal();
    });
    backdrop.querySelector('.vdgo-sq-close').addEventListener('click', closeModal);
    searchInput.addEventListener('input', renderResults);
    document.addEventListener('mousedown', function (event) {
      if (!popover) return;
      if (popover.contains(event.target) || event.target.closest('.vdgo-gs-badge')) return;
      closePopover();
    });
  }

  function openModal() {
    var lib = S();
    if (!lib) return;
    ensureUi();
    modalOpen = true;
    backdrop.hidden = false;
    fab.hidden = true;
    searchInput.value = '';
    fillNote = '';
    renderResults();
    updateFillBox();
    setTimeout(function () {
      if (searchInput) searchInput.focus();
    }, 30);
  }

  function sleep(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

  function formatCaseDate(value) {
    var m = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? m[3] + '.' + m[2] + '.' + m[1] : String(value || '');
  }

  function readCases() {
    try {
      var parsed = JSON.parse(localStorage.getItem('vdgo_cases') || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }

  function activeCase() {
    var cases = readCases();
    for (var i = 0; i < cases.length; i++) {
      if (cases[i] && cases[i].status === 'active') return cases[i];
    }
    return null;
  }

  function existingSets(workCase) {
    var lib = S();
    var sets = {};
    if (!lib || !workCase) return sets;
    (workCase.assignments || []).forEach(function (assignment) {
      var name = APP_WORKER_NAMES[assignment.workerId];
      if (!name) return;
      sets[name] = sets[name] || {};
      (assignment.addresses || []).forEach(function (address) {
        sets[name][lib.caseAddressKey(address.street, address.house, address.apartment)] = true;
      });
    });
    return sets;
  }

  function missingInfo() {
    var lib = S();
    var workCase = activeCase();
    if (!lib || !workCase) return { workCase: null, total: 0, present: 0, missing: [] };
    var sets = existingSets(workCase);
    var entries = lib.state.entries || [];
    var present = 0;
    var missing = [];
    entries.forEach(function (entry) {
      var set = sets[entry.slaverShort] || {};
      if (set[lib.entryKey(entry)]) present++;
      else missing.push(entry);
    });
    return { workCase: workCase, total: entries.length, present: present, missing: missing };
  }

  function findWorkerControl(name) {
    var inputs = document.querySelectorAll('main input[placeholder="Улица Дом-Кв или Улица Дом"]');
    for (var i = 0; i < inputs.length; i++) {
      var card = inputs[i].closest('div.rounded-xl');
      if (!card) continue;
      var label = card.querySelector('button span.truncate');
      if (!label || String(label.textContent || '').trim() !== name) continue;
      var plus = inputs[i].parentElement ? inputs[i].parentElement.querySelector('button') : null;
      return { input: inputs[i], plus: plus };
    }
    return null;
  }

  function ensureTopSearch() {
    if (topSearch) return;
    topSearch = document.createElement('div');
    topSearch.className = 'vdgo-topsearch';
    var box = document.createElement('div');
    box.className = 'vdgo-topsearch-box';
    var icon = document.createElement('span');
    icon.className = 'vdgo-topsearch-icon';
    icon.innerHTML = iconSearch();
    topSearchInput = document.createElement('input');
    topSearchInput.type = 'text';
    topSearchInput.autocomplete = 'off';
    topSearchInput.placeholder = 'Поиск по расписанию: адрес или фамилия слесаря…';
    topSearchInput.value = topQuery;
    box.appendChild(icon);
    box.appendChild(topSearchInput);
    var link = document.createElement('a');
    link.className = 'vdgo-topsearch-link';
    link.href = GOOGLE_DOC_URL;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.title = 'Расписание в Google Документе';
    link.textContent = 'Google';
    box.appendChild(link);
    topResults = document.createElement('div');
    topResults.className = 'vdgo-topsearch-results';
    topResults.hidden = true;
    topSearch.appendChild(box);
    topSearch.appendChild(topResults);
    topSearchInput.addEventListener('input', function () {
      topQuery = topSearchInput.value;
      topLastSig = '';
      renderTopSearch(true);
    });
    topSearchInput.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') {
        topSearchInput.value = '';
        topQuery = '';
        topLastSig = '';
        renderTopSearch(true);
        topSearchInput.blur();
      }
    });
  }

  function updateTopSearch() {
    if (!isWorkView()) {
      if (topSearch && topSearch.parentElement) topSearch.parentElement.removeChild(topSearch);
      return;
    }
    var firstInput = document.querySelector('main input[placeholder="Улица Дом-Кв или Улица Дом"]');
    if (!firstInput) {
      if (topSearch && topSearch.parentElement) topSearch.parentElement.removeChild(topSearch);
      return;
    }
    ensureTopSearch();
    var card = firstInput.closest('div.rounded-xl');
    var grid = card ? card.closest('.grid') : null;
    if (!grid || !grid.parentElement) return;
    var container = grid.parentElement;
    if (topSearch.parentElement !== container || container.firstElementChild !== topSearch) {
      container.insertBefore(topSearch, container.firstChild);
    }
    renderTopSearch(false);
  }

  function renderTopSearch(force) {
    if (!topSearchInput || !topResults) return;
    var lib = S();
    if (!lib) return;
    var query = topSearchInput.value.trim();
    topQuery = topSearchInput.value;
    if (!query) {
      topLastSig = '';
      topResults.hidden = true;
      topResults.innerHTML = '';
      return;
    }
    var entries = matchEntries(query);
    var inCase = caseKeys();
    var sig = query + '|' + lib.state.date + '|' + entries.length + '|' + Object.keys(inCase).length;
    if (!force && sig === topLastSig) return;
    topLastSig = sig;
    topResults.hidden = false;
    topResults.innerHTML = '';
    if (!entries.length) {
      topResults.appendChild(el('div', { className: 'vdgo-sq-empty', text: 'Ничего не найдено. Проверьте улицу/дом или фамилию слесаря.' }));
      return;
    }
    topResults.appendChild(el('div', { className: 'vdgo-topsearch-count', text: 'Найдено: ' + entries.length + ' · нажмите на адрес, чтобы скопировать' }));
    entries.slice(0, 25).forEach(function (entry) {
      var row = el('div', { className: 'vdgo-sq-row' });
      row.appendChild(el('span', { className: 'vdgo-sq-num', text: String(entry.order + 1) }));
      var main = el('div', { className: 'vdgo-sq-main' });
      var addrLine = el('div', { className: 'vdgo-sq-address' });
      addrLine.appendChild(document.createTextNode(entry.address));
      if (entry.red) addrLine.appendChild(el('span', { className: 'vdgo-sq-mark', text: 'ГС' }));
      main.appendChild(addrLine);
      var meta = el('div', { className: 'vdgo-sq-meta' });
      meta.appendChild(el('span', { text: entry.slaverFull }));
      meta.appendChild(el('span', { text: entry.position }));
      meta.appendChild(el('span', { text: entry.isPrivate ? 'частный сектор' : 'квартира' }));
      main.appendChild(meta);
      row.appendChild(main);
      var extra = el('div', { className: 'vdgo-sq-extra' });
      if (inCase[lib.caseAddressKey(entry.street, entry.house, entry.apartment)]) {
        extra.appendChild(el('span', { className: 'vdgo-sq-pill vdgo-sq-pill--in', text: 'в кейсе' }));
      }
      row.appendChild(extra);
      row.addEventListener('click', function () {
        copyText(entry.address);
      });
      topResults.appendChild(row);
    });
  }

  function dateToISO(dmy) {
    var m = String(dmy || '').match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
    return m ? m[3] + '-' + m[2] + '-' + m[1] : '';
  }

  function casesForDate(iso) {
    return readCases().filter(function (item) {
      return item && item.date === iso;
    });
  }

  /* Кнопка «Создать» в разделе «Работа» больше не нужна: кейс на дату
     расписания создаётся автоматически. */
  function hideCreateUi() {
    if (!isWorkView()) return;
    var buttons = document.querySelectorAll('main button');
    for (var i = 0; i < buttons.length; i++) {
      if (String(buttons[i].textContent || '').trim() !== 'Создать') continue;
      var card = buttons[i].parentElement && buttons[i].parentElement.parentElement;
      if (card && !card.classList.contains('vdgo-hidden-create')) card.classList.add('vdgo-hidden-create');
    }
  }

  /* Если кейса на дату расписания ещё нет — создаём его штатной кнопкой
     приложения (она скрыта), затем автоматически добавляем все адреса.
     Если кейс на эту дату уже есть (в т. ч. сохранённый/закрытый) — не трогаем. */
  function autoEnsureCase() {
    if (!isWorkView() || importing || autoCreatePending) return;
    var lib = S();
    if (!lib || !lib.state.entries.length) return;
    var iso = dateToISO(lib.state.date);
    if (!iso) return;
    var workCase = activeCase();
    if (workCase) {
      if (workCase.date !== iso) return;
      if (caseAutoKey === workCase.date) return;
      var firstInput = document.querySelector('main input[placeholder="Улица Дом-Кв или Улица Дом"]');
      if (!firstInput) return;
      var info = missingInfo();
      if (info.missing.length) {
        caseAutoKey = workCase.date;
        fillNote = '';
        startImport();
      } else {
        caseAutoKey = workCase.date;
      }
      return;
    }
    /* активного кейса нет: создаём только если на эту дату кейса ещё нет */
    if (casesForDate(iso).length) return;
    var dateInput = document.querySelector('main input[type="date"]');
    var createBtn = null;
    var buttons = document.querySelectorAll('main button');
    for (var b = 0; b < buttons.length; b++) {
      if (String(buttons[b].textContent || '').trim() === 'Создать') {
        createBtn = buttons[b];
        break;
      }
    }
    if (!dateInput || !createBtn) return;
    autoCreatePending = true;
    setNativeInputValue(dateInput, iso);
    setTimeout(function () {
      try {
        createBtn.click();
      } catch (e) {}
      setTimeout(function () {
        autoCreatePending = false;
      }, 900);
    }, 40);
  }

  function updateCaseBanner() {
    if (!isWorkView()) {
      if (caseBanner && caseBanner.parentElement) caseBanner.parentElement.removeChild(caseBanner);
      caseBanner = null;
      return;
    }
    var info = missingInfo();
    var firstInput = document.querySelector('main input[placeholder="Улица Дом-Кв или Улица Дом"]');
    if (!info.workCase || !firstInput || (!info.missing.length && !importing)) {
      if (caseBanner && caseBanner.parentElement) caseBanner.parentElement.removeChild(caseBanner);
      caseBanner = null;
      return;
    }
    var grid = firstInput.closest('div.rounded-xl');
    grid = grid ? grid.closest('.grid') : null;
    if (!grid || !grid.parentElement) return;
    if (!caseBanner || !document.body.contains(caseBanner)) {
      caseBanner = document.createElement('div');
      caseBanner.className = 'vdgo-case-fill';
      caseBannerText = document.createElement('div');
      caseBannerText.className = 'vdgo-case-fill-text';
      caseBannerBtn = document.createElement('button');
      caseBannerBtn.type = 'button';
      caseBannerBtn.className = 'vdgo-case-fill-btn';
      caseBannerBtn.addEventListener('click', function () {
        if (importing) return;
        if (missingInfo().missing.length) startImport();
        else openModal();
      });
      caseBanner.appendChild(caseBannerText);
      caseBanner.appendChild(caseBannerBtn);
    }
    if (caseBanner.parentElement !== grid.parentElement || caseBanner.nextElementSibling !== grid) {
      grid.parentElement.insertBefore(caseBanner, grid);
    }
    var text =
      'Адреса из расписания на ' +
      (S() && S().state.date ? S().state.date : '') +
      ': в кейсе ' +
      info.present +
      ' из ' +
      info.total +
      (importing ? ' · добавляю…' : '');
    if (caseBannerText.textContent !== text) caseBannerText.textContent = text;
    var btnText = importing ? 'Добавляю адреса…' : 'Добавить все адреса (' + info.missing.length + ')';
    if (caseBannerBtn.textContent !== btnText) caseBannerBtn.textContent = btnText;
    caseBannerBtn.disabled = importing;
  }

  function updateFillBox() {
    if (!fillBox) return;
    var lib = S();
    if (!lib) return;
    var info = missingInfo();
    fillBox.hidden = false;
    if (!info.workCase) {
      fillText.textContent = 'Активный кейс не найден — откройте кейс в разделе «Работа», чтобы добавить адреса из расписания.';
      fillBtn.hidden = true;
      return;
    }
    fillBtn.hidden = false;
    var editable = !!document.querySelector('main input[placeholder="Улица Дом-Кв или Улица Дом"]');
    var text =
      (fillNote ? fillNote + ' · ' : '') +
      'Кейс от ' +
      formatCaseDate(info.workCase.date) +
      ': в нём ' +
      info.present +
      ' из ' +
      info.total +
      ' адресов расписания';
    if (!editable) text += ' · кейс не в режиме редактирования';
    fillText.textContent = text;
    if (importing) {
      fillBtn.textContent = 'Добавляю адреса…';
      fillBtn.disabled = true;
      return;
    }
    fillBtn.textContent = info.missing.length
      ? 'Добавить все адреса в кейс (' + info.missing.length + ')'
      : 'Все адреса уже в кейсе';
    fillBtn.disabled = !editable || !info.missing.length;
  }

  function setNativeInputValue(input, value) {
    var setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function startImport() {
    if (importing) return;
    var info = missingInfo();
    if (!info.workCase) {
      updateFillBox();
      return;
    }
    if (!info.missing.length) {
      updateFillBox();
      return;
    }
    importing = true;
    window.__vdgoCaseImporting = true;
    fillNote = '';
    fillBtn.disabled = true;
    updateCaseBanner();
    var total = info.missing.length;
    var added = 0;
    var failed = 0;

    var chain = Promise.resolve();
    info.missing.forEach(function (entry, index) {
      chain = chain.then(function () {
        fillText.textContent =
          'Добавляю адреса в кейс: ' +
          (index + 1) +
          ' из ' +
          total +
          ' · ' +
          entry.slaverShort +
          ' — ' +
          entry.address;
        var control = findWorkerControl(entry.slaverShort);
        if (!control || !control.input || !control.plus) {
          failed++;
          return sleep(20);
        }
        setNativeInputValue(control.input, entry.address);
        return sleep(35)
          .then(function () {
            control.plus.click();
          })
          .then(function () {
            added++;
            return sleep(55);
          });
      });
    });

    chain
      .then(function () {
        importing = false;
        window.__vdgoCaseImporting = false;
        fillNote = 'Добавлено ' + added + ' из ' + total + (failed ? ' (не найдено карточек: ' + failed + ')' : '');
        updateFillBox();
        updateCaseBanner();
        topLastSig = '';
        updateTopSearch();
        if (modalOpen) renderResults();
        try {
          window.dispatchEvent(new CustomEvent('vdgo-case-import-done'));
        } catch (e) {}
      })
      .catch(function (error) {
        importing = false;
        window.__vdgoCaseImporting = false;
        fillNote = 'Ошибка добавления: ' + (error && error.message ? error.message : error);
        updateFillBox();
        updateCaseBanner();
        try {
          window.dispatchEvent(new CustomEvent('vdgo-case-import-done'));
        } catch (e) {}
      });
  }

  function closeModal() {
    if (!backdrop) return;
    if (importing) return;
    modalOpen = false;
    backdrop.hidden = true;
    closePopover();
    updateFab();
  }

  function caseKeys() {
    try {
      var cases = JSON.parse(localStorage.getItem('vdgo_cases') || '[]');
      var lib = S();
      var set = {};
      if (!lib || !Array.isArray(cases)) return set;
      cases.forEach(function (workCase) {
        if (!workCase || workCase.status === 'closed') return;
        (workCase.assignments || []).forEach(function (assignment) {
          (assignment.addresses || []).forEach(function (address) {
            set[lib.caseAddressKey(address.street, address.house, address.apartment)] = true;
          });
        });
      });
      return set;
    } catch (e) {
      return {};
    }
  }

  function matchEntries(query) {
    var lib = S();
    if (!lib) return [];
    var q = String(query || '').trim();
    if (!q) {
      /* без запроса показываем адреса с пометкой ГС */
      return (lib.state.red || []).slice();
    }
    var qCanon = lib.canon(q);
    var result = lib.find(q).slice();
    var seen = {};
    result.forEach(function (entry) {
      seen[lib.entryKey(entry)] = true;
    });
    (lib.state.entries || []).forEach(function (entry) {
      if (seen[lib.entryKey(entry)]) return;
      var slaver = lib.canon(entry.slaverFull) + ' ' + lib.canon(entry.position);
      var short = lib.canon(entry.slaverShort);
      var tokens = qCanon.split(' ').filter(Boolean);
      var ok = tokens.length && tokens.every(function (token) {
        return slaver.indexOf(token) !== -1 || short.indexOf(token) !== -1;
      });
      if (ok) {
        result.push(entry);
        seen[lib.entryKey(entry)] = true;
      }
    });
    return result;
  }

  function renderResults() {
    var lib = S();
    if (!lib || !resultsBox) return;
    var state = lib.state;
    var query = searchInput ? searchInput.value : '';
    var entries = matchEntries(query);
    var inCase = caseKeys();
    subBox.textContent = state.date
      ? 'Расписание на ' + state.date + ' · ' + state.entries.length + ' адресов, ' + state.red.length + ' с пометкой ГС'
      : 'Расписание ещё не загружено';
    resultsBox.innerHTML = '';

    if (!state.entries.length) {
      resultsBox.appendChild(el('div', { className: 'vdgo-sq-empty', text: 'Расписание пусто — попробуйте обновить раздел «Журнал выдачи проектов».' }));
      return;
    }
    if (!query.trim()) {
      hintBox.textContent = 'Введите адрес или фамилию слесаря. Ниже — все адреса с пометкой ГС на ' + state.date + '.';
    } else {
      hintBox.textContent = 'Найдено: ' + entries.length + '. Нажмите на адрес, чтобы скопировать.';
    }
    if (!entries.length) {
      resultsBox.appendChild(el('div', { className: 'vdgo-sq-empty', text: 'Ничего не найдено. Проверьте улицу/дом или фамилию слесаря.' }));
      return;
    }

    entries.slice(0, 120).forEach(function (entry) {
      var key = lib.entryKey(entry);
      var row = el('div', { className: 'vdgo-sq-row' });
      row.appendChild(el('span', { className: 'vdgo-sq-num', text: String(entry.order + 1) }));

      var main = el('div', { className: 'vdgo-sq-main' });
      var addrLine = el('div', { className: 'vdgo-sq-address' });
      addrLine.appendChild(document.createTextNode(entry.address));
      if (entry.red) addrLine.appendChild(el('span', { className: 'vdgo-sq-mark', text: 'ГС' }));
      var status = entry.red ? getStatus(entry) : '';
      if (status) {
        addrLine.appendChild(
          el('span', { className: 'vdgo-sq-pill' + (status === 'done' ? ' vdgo-sq-pill--in' : ''), text: status === 'done' ? 'выполнен' : 'не выполнен' })
        );
      }
      main.appendChild(addrLine);
      var meta = el('div', { className: 'vdgo-sq-meta' });
      meta.appendChild(el('span', { text: entry.slaverFull }));
      meta.appendChild(el('span', { text: entry.position }));
      meta.appendChild(el('span', { text: entry.isPrivate ? 'частный сектор' : 'квартира' }));
      main.appendChild(meta);
      row.appendChild(main);

      var extra = el('div', { className: 'vdgo-sq-extra' });
      if (inCase[lib.caseAddressKey(entry.street, entry.house, entry.apartment)]) {
        extra.appendChild(el('span', { className: 'vdgo-sq-pill vdgo-sq-pill--in', text: 'в кейсе' }));
      }
      var copy = el('button', { type: 'button', className: 'vdgo-sq-copy', title: 'Скопировать адрес', html: iconCopy() });
      copy.addEventListener('click', function (event) {
        event.stopPropagation();
        copyText(entry.address);
        copy.title = 'Скопировано';
        setTimeout(function () {
          copy.title = 'Скопировать адрес';
        }, 1200);
      });
      extra.appendChild(copy);
      row.appendChild(extra);

      row.addEventListener('click', function () {
        copyText(entry.address);
      });
      resultsBox.appendChild(row);
    });
    updateFillBox();
  }

  function copyText(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).catch(function () {});
        return;
      }
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    } catch (e) {}
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (key) {
      if (key === 'text') node.textContent = attrs[key];
      else if (key === 'html') node.innerHTML = attrs[key];
      else if (key === 'className') node.className = attrs[key];
      else node.setAttribute(key, attrs[key]);
    });
    return node;
  }

  function updateFab() {
    if (!fab) ensureUi();
    /* Отдельная кнопка поиска больше не показывается: поиск — строка вверху кейса. */
    fab.hidden = true;
    if (modalOpen) closePopover();
  }

  /* --------------------------------------------------------------- наблюдение */
  function scheduleUpdate() {
    if (scheduled) return;
    scheduled = true;
    setTimeout(function () {
      scheduled = false;
      updateFab();
      decorateCases();
      hideForbiddenWorkers();
      updateTopSearch();
      hideCreateUi();
      updateCaseBanner();
      autoEnsureCase();
    }, 120);
  }

  function init() {
    ensureUi();
    var root = document.body;
    if (window.MutationObserver) {
      new MutationObserver(scheduleUpdate).observe(root, { childList: true, subtree: true });
    }
    document.addEventListener('click', function (event) {
      var button = event.target && event.target.closest ? event.target.closest('button') : null;
      if (button && button.closest && button.closest('#root > div > div.h-9')) scheduleUpdate();
    }, true);
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && modalOpen) closeModal();
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        if (isWorkView() && topSearchInput) {
          event.preventDefault();
          topSearchInput.focus();
          topSearchInput.select();
        }
      }
    });
    window.addEventListener('resize', function () {
      if (modalOpen) closePopover();
    });
    updateFab();
    decorateCases();
    hideForbiddenWorkers();
    updateTopSearch();
    hideCreateUi();
    if (S()) {
      S().onChange(function () {
        topLastSig = '';
        scheduleUpdate();
        if (modalOpen) renderResults();
      });
      S().load();
    }
    setInterval(scheduleUpdate, 1200);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  window.__vdgoScheduleUi = {
    openSearch: openModal,
    decorate: decorateCases,
    fillAll: startImport,
    updateTopSearch: updateTopSearch
  };
})();
