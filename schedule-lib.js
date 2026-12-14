/* =============================================================================
   ВДГО Мастер — расписание слесарей и табельные номера
   -----------------------------------------------------------------------------
   Источник расписания — Google Документ (публичная ссылка). Страница сама
   забирает его HTML-экспорт (доступ по CORS открыт) и разбирает таблицы:
   под каждым слесарем — список адресов; красные адреса — «ГС».
   Если сети нет, используется встроенный снимок schedule-data.js.
   Здесь же — нормализация адресов, поиск по расписанию и данные сотрудников.
   ============================================================================= */
(function () {
  'use strict';

  var DOC_ID = '1binWOUH_vhknFT2r5w5nZiYrbZ6CYXZAyLFMqqVpKqQ';
  var LIVE_URL = 'https://docs.google.com/document/d/' + DOC_ID + '/export?format=html';
  var SNAPSHOT = window.VDGO_SCHEDULE_DATA || { date: '', columns: [], staff: [] };
  var CACHE_KEY = 'vdgo_schedule_cache_v2';
  var state = {
    date: '',
    columns: [],
    entries: [],
    red: [],
    staff: SNAPSHOT.staff || [],
    source: 'snapshot',
    loadedAt: 0
  };

  /* ------------------------------------------------------------ строки/адреса */
  function normSpace(value) {
    return String(value == null ? '' : value)
      .replace(/\u00a0/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function lowerRu(value) {
    return normSpace(value).toLowerCase().replace(/ё/g, 'е');
  }

  function canon(value) {
    return lowerRu(value)
      .replace(/[.,;:()"'«»]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function canonStreet(value) {
    return canon(value).replace(/^(ул|улица|пер|переулок|пр|проспект|б-р|бульвар|ш|шоссе)\s+/, '');
  }

  function parseHousePart(rest) {
    var m = String(rest).match(/^(.+?)-([^-]+)$/);
    if (m) return { house: m[1], apartment: m[2] };
    return { house: String(rest), apartment: '' };
  }

  function isContinuation(text) {
    return /^\d+[а-яё]?(?:[\/\-]\d+[а-яё]?)*$/i.test(text);
  }

  /* «вершинина 12-18тариф 11-17» в документе — две склеенные строки.
     Разрезаем только после номера с дефисом/дробью, чтобы не ломать
     улицы вроде «62армии 15». */
  function splitMerged(text) {
    var parts = [];
    var rest = text;
    for (var guard = 0; guard < 4; guard++) {
      var m = rest.match(/^(.+?\d+(?:[-\/]\d+)+)([а-яё]{3,}\s+\d.*)$/i);
      if (!m) break;
      parts.push(m[1].trim());
      rest = m[2].trim();
    }
    parts.push(rest);
    return parts;
  }

  /* ------------------------------------------------------------- сотрудники */
  function buildSlaverMap(staff) {
    var map = {};
    (staff || []).forEach(function (person) {
      if (!person || !person.slaver) return;
      var short = String(person.fio || '').trim().split(/\s+/)[0];
      if (!short) return;
      map[lowerRu(short)] = person;
    });
    return map;
  }

  function slaverForHeader(header, staff) {
    var key = lowerRu(header);
    var map = buildSlaverMap(staff);
    if (map[key]) return map[key];
    /* иногда в шапке фамилия с инициалами или лишним словом */
    var found = null;
    Object.keys(map).forEach(function (short) {
      if (!found && key.indexOf(short) === 0) found = map[short];
    });
    return found;
  }

  /* ------------------------------------------------------------- нормализация */
  function buildEntries(columns, staff) {
    var entries = [];
    var red = [];
    var warnings = [];
    var order = 0;
    var lastStreet = '';
    (columns || []).forEach(function (column) {
      var person = slaverForHeader(column.header, staff);
      var slaverShort = person ? String(person.fio).split(/\s+/)[0] : normSpace(column.header);
      if (!person) warnings.push('В табельных номерах не найден слесарь: ' + column.header);
      (column.items || []).forEach(function (item) {
        var raw = normSpace(item && item.text);
        if (!/\d/.test(raw)) return; /* «больничн», «болен чем то» — не адреса */
        splitMerged(raw).forEach(function (text) {
          var continuation = isContinuation(text);
          var street;
          var rest;
          if (continuation) {
            street = lastStreet;
            rest = text;
          } else {
            var tokens = text.split(' ');
            rest = tokens.pop();
            street = tokens.join(' ');
            lastStreet = street;
          }
          if (!street || !rest) return;
          var parsed = parseHousePart(rest);
          if (!parsed.house) return;
          var address = street + ' ' + parsed.house + (parsed.apartment ? '-' + parsed.apartment : '');
          var entry = {
            order: order++,
            slaverShort: slaverShort,
            slaverFull: person ? person.fio : slaverShort,
            position: person ? person.position : '',
            rank: person ? person.rank || '' : '',
            address: address,
            street: street,
            house: parsed.house,
            apartment: parsed.apartment,
            isPrivate: !parsed.apartment,
            red: !!(item && item.red),
            raw: raw
          };
          entries.push(entry);
          if (entry.red) red.push(entry);
        });
      });
    });
    return { entries: entries, red: red, warnings: warnings };
  }

  /* ------------------------------------------------------------- разбор HTML */
  /* Google при каждом экспорте переназначает имена классов (c4, c5, …),
     поэтому «красный» определяем по таблице стилей документа. */
  function redClassSet(doc) {
    var red = {};
    var styles = doc.querySelectorAll('style');
    for (var s = 0; s < styles.length; s++) {
      var css = styles[s].textContent || '';
      var rules = css.split('}');
      for (var r = 0; r < rules.length; r++) {
        var rule = rules[r];
        var brace = rule.indexOf('{');
        if (brace === -1) continue;
        var selector = rule.slice(0, brace);
        var body = rule.slice(brace + 1);
        if (!/color\s*:\s*(#ff0000|#f00|red|rgb\(255,\s*0,\s*0\))/i.test(body)) continue;
        var classes = selector.match(/\.c\d+/g) || [];
        for (var c = 0; c < classes.length; c++) {
          red[classes[c].slice(1)] = true;
        }
      }
    }
    return red;
  }

  function parseHtml(html) {
    var parser = new DOMParser();
    var doc = parser.parseFromString(html, 'text/html');
    var redClasses = redClassSet(doc);
    var date = '';
    var paragraphs = doc.querySelectorAll('p');
    for (var i = 0; i < paragraphs.length; i++) {
      var m = paragraphs[i].textContent.match(/\b(\d{2}\.\d{2}\.\d{4})\b/);
      if (m) {
        date = m[1];
        break;
      }
    }
    var columns = [];
    var tables = doc.querySelectorAll('table');
    for (var t = 0; t < tables.length; t++) {
      var rows = tables[t].querySelectorAll('tr');
      var headerRow = null;
      var bodyRow = null;
      for (var r = 0; r < rows.length; r++) {
        if (!headerRow) headerRow = rows[r];
        else {
          bodyRow = rows[r];
          break;
        }
      }
      if (!headerRow || !bodyRow) continue;
      var headers = [];
      for (var h = 0; h < headerRow.cells.length; h++) {
        headers.push(normSpace(headerRow.cells[h].textContent));
      }
      var bodyCells = bodyRow.cells;
      for (var ci = 0; ci < bodyCells.length; ci++) {
        var cell = bodyCells[ci];
        var items = [];
        var lis = cell.querySelectorAll('li');
        for (var li = 0; li < lis.length; li++) {
          var text = normSpace(lis[li].textContent);
          if (!text) continue;
          var red = false;
          var spans = lis[li].querySelectorAll('span');
          for (var s = 0; s < spans.length; s++) {
            var cls = String(spans[s].className || '');
            var style = String(spans[s].getAttribute('style') || '').replace(/\s+/g, '').toLowerCase();
            var classList = cls.split(/\s+/);
            for (var k = 0; k < classList.length; k++) {
              if (redClasses[classList[k]]) red = true;
            }
            if (style.indexOf('color:#ff0000') !== -1 || style.indexOf('color:red') !== -1) red = true;
          }
          items.push({ text: text, red: red });
        }
        if (!items.length) {
          var ps = cell.querySelectorAll('p');
          for (var p = 0; p < ps.length; p++) {
            var pt = normSpace(ps[p].textContent);
            if (pt && pt !== '-') items.push({ text: pt, red: false });
          }
        }
        columns.push({ header: headers[ci] || '', items: items });
      }
    }
    return { date: date, columns: columns };
  }

  /* ---------------------------------------------------------- состояние/загрузка */
  function applyData(columns, date, staff, source) {
    var built = buildEntries(columns, staff);
    state.columns = columns;
    state.date = date || state.date || '';
    state.staff = staff;
    state.entries = built.entries;
    state.red = built.red;
    state.warnings = built.warnings;
    state.source = source;
    state.loadedAt = Date.now();
  }

  function readCache() {
    try {
      var raw = localStorage.getItem(CACHE_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || !parsed.date || !parsed.columns || !parsed.columns.length) return null;
      return parsed;
    } catch (e) {
      return null;
    }
  }

  function writeCache(columns, date) {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({ date: date, columns: columns, savedAt: Date.now() }));
    } catch (e) {}
  }

  function applySnapshot() {
    applyData(SNAPSHOT.columns || [], SNAPSHOT.date || '', SNAPSHOT.staff || [], 'snapshot');
  }

  var loadPromise = null;
  function load(force) {
    if (loadPromise && !force) return loadPromise;
    loadPromise = fetch(LIVE_URL, { cache: 'no-store' })
      .then(function (response) {
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return response.text();
      })
      .then(function (html) {
        var parsed = parseHtml(html);
        if (!parsed.date || !parsed.columns.length) throw new Error('В документе не найдено расписание');
        applyData(parsed.columns, parsed.date, SNAPSHOT.staff || [], 'google');
        writeCache(parsed.columns, parsed.date);
        notify();
        return state;
      })
      .catch(function () {
        var cache = readCache();
        if (cache) applyData(cache.columns, cache.date, SNAPSHOT.staff || [], 'cache');
        else applySnapshot();
        notify();
        return state;
      });
    return loadPromise;
  }

  var listeners = [];
  function notify() {
    listeners.forEach(function (fn) {
      try {
        fn(state);
      } catch (e) {}
    });
    window.dispatchEvent(new CustomEvent('vdgo-schedule-ready', { detail: state }));
  }

  function onChange(fn) {
    listeners.push(fn);
  }

  function refresh() {
    loadPromise = null;
    return load(true);
  }

  /* ------------------------------------------------------------------- поиск */
  function prepareQuery(query) {
    return canon(query)
      .replace(/\b(ул|улица|д|дом|кв|квартира)\b\.?/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function findEntries(query) {
    var q = prepareQuery(query);
    if (!q) return [];
    var tokens = q.split(' ').filter(Boolean);
    var result = [];
    state.entries.forEach(function (entry) {
      var hay = canon(entry.street + ' ' + entry.house + (entry.apartment ? '-' + entry.apartment : ''));
      var hayPlain = canon(entry.street + ' ' + entry.house + ' ' + entry.apartment);
      var ok = tokens.every(function (token) {
        var t = token.replace(/[-/]/g, '');
        return hay.replace(/[-/]/g, '').indexOf(t) !== -1 || hayPlain.indexOf(token) !== -1;
      });
      if (ok) result.push(entry);
    });
    return result;
  }

  function entryKey(entry) {
    return canon(entry.street + ' ' + entry.house + (entry.apartment ? '-' + entry.apartment : ''));
  }

  function caseAddressKey(street, house, apartment) {
    return canon(canonStreet(street) + ' ' + canon(house) + (apartment ? '-' + canon(apartment) : ''));
  }

  function redEntryForCase(street, house, apartment) {
    var key = caseAddressKey(street, house, apartment);
    if (!key) return null;
    var found = null;
    state.red.forEach(function (entry) {
      if (!found && entryKey(entry) === key) found = entry;
    });
    return found;
  }

  function findRedByText(text) {
    var key = canon(text).replace(/^ул\s+/, '');
    var found = null;
    state.red.forEach(function (entry) {
      if (!found && entryKey(entry) === key) found = entry;
    });
    return found;
  }

  /* ------------------------------------------------------------- даты/формат */
  function parseDateDMY(text) {
    var m = String(text || '').match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
    if (!m) return null;
    return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  }

  function formatDateDMY(date) {
    return (
      String(date.getDate()).padStart(2, '0') +
      '.' +
      String(date.getMonth() + 1).padStart(2, '0') +
      '.' +
      date.getFullYear()
    );
  }

  function isWeekday(date) {
    var day = date.getDay();
    return day !== 0 && day !== 6;
  }

  function nextWeekday(date) {
    var d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    while (!isWeekday(d)) d.setDate(d.getDate() + 1);
    return d;
  }

  /* ------------------------------------------------------------- публичный API */
  function staffShort(full) {
    var parts = normSpace(full).split(' ');
    return parts[0] || '';
  }

  applySnapshot();

  window.VDGO_SCHEDULE = {
    state: state,
    load: load,
    refresh: refresh,
    onChange: onChange,
    find: findEntries,
    redForCase: redEntryForCase,
    redByText: findRedByText,
    canon: canon,
    canonStreet: canonStreet,
    caseAddressKey: caseAddressKey,
    entryKey: entryKey,
    parseDateDMY: parseDateDMY,
    formatDateDMY: formatDateDMY,
    isWeekday: isWeekday,
    nextWeekday: nextWeekday,
    parseHtml: parseHtml,
    staff: SNAPSHOT.staff || [],
    staffShort: staffShort
  };
})();
