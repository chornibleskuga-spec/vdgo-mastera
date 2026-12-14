/* =============================================================================
   ВДГО Мастер — «Журнал выдачи проектов»
   -----------------------------------------------------------------------------
   Формирует журнал по расписанию слесарей из Google Документа:
     • страница 1 шаблона не меняется;
     • на странице 2 таблица заполняется по адресам из расписания;
     • № по порядку, дата ТО из расписания, дата выдачи — та же (только будни),
       наличие проекта «Да», мастер — как в шаблоне, ФИО и должность слесаря —
       из табельных номеров, примечание пустое.
   ============================================================================= */
(function () {
  'use strict';

  var TEMPLATE = './assets/templates/project-journal.docx';
  var SOURCE_URL = 'https://docs.google.com/document/d/1binWOUH_vhknFT2r5w5nZiYrbZ6CYXZAyLFMqqVpKqQ/edit';
  var screen = null;
  var els = {};
  var busy = false;

  function S() {
    return window.VDGO_SCHEDULE || null;
  }

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        if (key === 'className') node.className = attrs[key];
        else if (key === 'text') node.textContent = attrs[key];
        else if (key === 'html') node.innerHTML = attrs[key];
        else if (key.indexOf('on') === 0) node.addEventListener(key.slice(2), attrs[key]);
        else node.setAttribute(key, attrs[key]);
      });
    }
    (children || []).forEach(function (child) {
      if (child) node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    });
    return node;
  }

  function iconJournal() {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3.2" y="1.8" width="9.6" height="12.4" rx="2"/><path d="M5.6 5.2h4.8M5.6 8h4.8M5.6 10.8h3.2"/></svg>';
  }

  function iconDownload() {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2.2v7.2"/><path d="m4.8 6.6 3.2 3.2 3.2-3.2"/><path d="M2.6 13.4h10.8"/></svg>';
  }

  function iconRefresh() {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><path d="M13.2 8a5.2 5.2 0 1 1-1.5-3.7"/><path d="M13.4 2.4v2.8h-2.8"/></svg>';
  }

  function ensureScreen() {
    if (screen && document.body.contains(screen)) return screen;
    screen = document.createElement('div');
    screen.className = 'vdgo-jr';
    screen.hidden = true;
    screen.innerHTML = [
      '<div class="vdgo-jr-head">',
      '  <div class="vdgo-jr-head-main"><span class="vdgo-jr-icon">' + iconJournal() + '</span>',
      '    <div><div class="vdgo-jr-title">Журнал выдачи проектов</div>',
      '    <div class="vdgo-jr-sub" data-role="sub">Заполняется по расписанию слесарей</div></div></div>',
      '</div>',
      '<div class="vdgo-jr-body">',
      '  <div class="vdgo-jr-stats">',
      '    <div class="vdgo-jr-stat"><div class="vdgo-jr-stat-value" data-role="stat-addresses">—</div><div class="vdgo-jr-stat-label">адресов частного сектора</div></div>',
      '    <div class="vdgo-jr-stat"><div class="vdgo-jr-stat-value" data-role="stat-slavers">—</div><div class="vdgo-jr-stat-label">слесарей</div></div>',
      '    <div class="vdgo-jr-stat vdgo-jr-stat--accent"><div class="vdgo-jr-stat-value" data-role="stat-red">—</div><div class="vdgo-jr-stat-label">из них с пометкой ГС</div></div>',
      '    <div class="vdgo-jr-stat"><div class="vdgo-jr-stat-value" data-role="stat-date">—</div><div class="vdgo-jr-stat-label">дата ТО</div></div>',
      '  </div>',
      '  <div class="vdgo-jr-card">',
      '    <div class="vdgo-jr-bar">',
      '      <button type="button" class="vdgo-jr-btn vdgo-jr-btn--primary" data-role="download">' + iconDownload() + 'Скачать журнал (.docx)</button>',
      '      <button type="button" class="vdgo-jr-btn" data-role="refresh">' + iconRefresh() + 'Обновить расписание</button>',
      '      <span class="vdgo-jr-status" data-role="status"></span>',
      '    </div>',
      '    <div class="vdgo-jr-warn" data-role="warn" hidden></div>',
      '    <div class="vdgo-jr-scope" data-role="scope"></div>',
      '    <div class="vdgo-jr-table-wrap"><table class="vdgo-jr-table"><thead><tr>',
      '      <th>№</th><th>Слесарь</th><th>Адрес</th><th>Дата ТО</th><th>Дата выдачи</th><th>Наличие проекта</th><th>Проект получен и ознакомлен</th>',
      '    </tr></thead><tbody data-role="rows"></tbody></table></div>',
      '    <div class="vdgo-jr-src" data-role="source"></div>',
      '  </div>',
      '</div>'
    ].join('');
    document.body.appendChild(screen);

    els = {
      sub: screen.querySelector('[data-role="sub"]'),
      statAddresses: screen.querySelector('[data-role="stat-addresses"]'),
      statSlavers: screen.querySelector('[data-role="stat-slavers"]'),
      statRed: screen.querySelector('[data-role="stat-red"]'),
      statDate: screen.querySelector('[data-role="stat-date"]'),
      rows: screen.querySelector('[data-role="rows"]'),
      status: screen.querySelector('[data-role="status"]'),
      warn: screen.querySelector('[data-role="warn"]'),
      scope: screen.querySelector('[data-role="scope"]'),
      source: screen.querySelector('[data-role="source"]'),
      download: screen.querySelector('[data-role="download"]'),
      refresh: screen.querySelector('[data-role="refresh"]')
    };

    els.download.addEventListener('click', downloadJournal);
    els.refresh.addEventListener('click', function () {
      if (!S()) return;
      setStatus('Обновляю расписание из Google Документа…');
      S().refresh().then(function (state) {
        render();
        setStatus(state.source === 'google' ? 'Расписание обновлено' : 'Google недоступен — используется сохранённое расписание', state.source === 'google' ? 'ok' : '');
      }).catch(function (error) {
        setStatus('Не удалось обновить: ' + (error && error.message ? error.message : error), 'err');
      });
    });
    return screen;
  }

  function setStatus(text, tone) {
    if (!els.status) return;
    els.status.textContent = text || '';
    if (tone) els.status.setAttribute('data-tone', tone);
    else els.status.removeAttribute('data-tone');
  }

  function scheduleDateInfo() {
    var lib = S();
    var state = lib ? lib.state : { date: '', entries: [], red: [], source: 'snapshot', warnings: [] };
    var toDate = lib ? lib.parseDateDMY(state.date) : null;
    var issueDate = toDate;
    var adjusted = false;
    if (toDate && lib && !lib.isWeekday(toDate)) {
      issueDate = lib.nextWeekday(toDate);
      adjusted = true;
    }
    return {
      state: state,
      dateTO: state.date || '',
      dateIssue: issueDate && lib ? lib.formatDateDMY(issueDate) : state.date || '',
      weekend: adjusted,
      issueDateObject: issueDate
    };
  }

  /* В журнал попадают только адреса частного сектора: улица + дом или
     улица + дом/дробь, без дефиса. Адреса с дефисом — квартирные. */
  function journalEntries(state) {
    return (state.entries || []).filter(function (entry) {
      return entry.isPrivate;
    });
  }

  function render() {
    if (!screen) return;
    var lib = S();
    if (!lib) return;
    var info = scheduleDateInfo();
    var state = info.state;
    var allEntries = state.entries || [];
    var entries = journalEntries(state);
    var slavers = {};
    entries.forEach(function (entry) {
      slavers[entry.slaverFull] = true;
    });

    els.statAddresses.textContent = entries.length ? String(entries.length) : '0';
    els.statSlavers.textContent = entries.length ? String(Object.keys(slavers).length) : '0';
    els.statRed.textContent = entries.length ? String(entries.filter(function (entry) { return entry.red; }).length) : '0';
    els.statDate.textContent = info.dateTO || '—';
    els.sub.textContent = info.dateTO
      ? 'Расписание на ' + info.dateTO + ' · ' + entries.length + ' адресов частного сектора'
      : 'Заполняется по расписанию слесарей';

    els.warn.hidden = true;
    var warnings = [];
    if (info.weekend) {
      warnings.push(
        'Дата ТО ' + info.dateTO + ' приходится на выходной; дата выдачи перенесена на ближайший будний день — ' + info.dateIssue + '.'
      );
    }
    (state.warnings || []).forEach(function (w) {
      warnings.push(w);
    });
    if (warnings.length) {
      els.warn.hidden = false;
      els.warn.textContent = warnings.join(' ');
    }

    els.scope.textContent =
      'В журнал попадают только адреса частного сектора (улица дом или улица дом/дробь, без «-»). ' +
      'Квартирных адресов в расписании: ' +
      (allEntries.length - entries.length) +
      ' — они в журнал не входят.';

    els.rows.textContent = '';
    if (!entries.length) {
      var tr = el('tr', {}, [el('td', { colspan: '7', className: 'vdgo-jr-empty', text: 'В расписании нет адресов частного сектора' })]);
      els.rows.appendChild(tr);
    } else {
      entries.forEach(function (entry, index) {
        var addressCell = el('td', {}, [
          document.createTextNode(journalAddress(entry)),
          entry.red ? el('span', { className: 'vdgo-jr-gs', text: 'ГС' }) : null,
          el('span', { className: 'vdgo-jr-mobile-slaver', text: entry.slaverFull })
        ]);
        var slaverCell = el('td', { className: 'slaver' }, [
          el('div', { text: entry.slaverFull }),
          el('div', { className: 'vdgo-jr-status', text: journalRole(entry) })
        ]);
        els.rows.appendChild(
          el('tr', {}, [
            el('td', { className: 'num', text: String(index + 1) }),
            slaverCell,
            addressCell,
            el('td', { className: 'date', text: info.dateTO || '' }),
            el('td', { className: 'date', text: info.dateIssue || '' }),
            el('td', { text: 'Да' }),
            el('td', { text: journalSlaver(entry) })
          ])
        );
      });
    }

    var srcLabel =
      state.source === 'google'
        ? 'Источник: Google Документ (загружено ' + new Date(state.loadedAt).toLocaleTimeString('ru-RU') + ')'
        : state.source === 'cache'
          ? 'Google недоступен — используется сохранённое расписание'
          : 'Google недоступен — используется встроенный снимок расписания';
    els.source.innerHTML = '';
    els.source.appendChild(document.createTextNode(srcLabel + ' · '));
    var link = document.createElement('a');
    link.href = SOURCE_URL;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = 'открыть документ';
    els.source.appendChild(link);
  }

  function lowerFirst(text) {
    var value = String(text || '');
    return value ? value.charAt(0).toLowerCase() + value.slice(1) : value;
  }

  /* В журнале адрес пишется официально: «ул. Менделеева д. 53». */
  function capitalizeWord(word) {
    var out = String(word || '').replace(/(^|[-\/])([а-яё])/g, function (m, prefix, ch) {
      return prefix + ch.toUpperCase();
    });
    if (/^\d+[а-яё]/.test(out)) {
      out = out.replace(/^(\d+)([а-яё])/, function (m, digits, ch) {
        return digits + ch.toUpperCase();
      });
    }
    return out;
  }

  function capitalizeStreet(street) {
    return String(street || '')
      .split(' ')
      .map(capitalizeWord)
      .join(' ');
  }

  function journalAddress(entry) {
    return 'ул. ' + capitalizeStreet(entry.street) + ' д. ' + entry.house;
  }

  /* Для журнала: «сл-рь ЭРГО 4р.» */
  function rankShort(rank) {
    var m = String(rank || '').match(/\d+/);
    return m ? m[0] + 'р.' : '';
  }

  function journalRole(entry) {
    var rank = rankShort(entry.rank);
    return 'сл-рь ЭРГО' + (rank ? ' ' + rank : '');
  }

  function journalSlaver(entry) {
    return entry.slaverFull + ', ' + journalRole(entry);
  }

  function escapeXml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[ch];
    });
  }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      if (document.querySelector('script[data-src="' + src + '"]')) {
        resolve();
        return;
      }
      var script = document.createElement('script');
      script.src = src;
      script.async = true;
      script.setAttribute('data-src', src);
      script.onload = resolve;
      script.onerror = function () {
        reject(new Error('Не удалось загрузить ' + src));
      };
      document.head.appendChild(script);
    });
  }

  function ensureZip() {
    if (window.JSZip) return Promise.resolve();
    return loadScript('./vendor/jszip.min.js');
  }

  var RUN_RPR =
    '<w:rPr><w:rFonts w:ascii="Times New Roman" w:eastAsia="Times New Roman" w:hAnsi="Times New Roman"/><w:color w:val="000000"/><w:sz w:val="20"/><w:szCs w:val="24"/><w:lang w:eastAsia="ru-RU"/></w:rPr>';

  /* Заменяет текст в ячейке, сохраняя её границы и ширину. */
  function setCellText(tcXml, text) {
    var pMatch = tcXml.match(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/);
    if (!pMatch) return tcXml;
    var pOpen = pMatch[0].match(/^<w:p(?:\s[^>]*)?>/)[0];
    var pPrMatch = pMatch[0].match(/<w:pPr(?:\s[^>]*)?>[\s\S]*?<\/w:pPr>/);
    var pPr = pPrMatch ? pPrMatch[0].replace(/<w:sz w:val="28"\s*\/>/g, '<w:sz w:val="20"/>') : '';
    var run = text ? '<w:r>' + RUN_RPR + '<w:t xml:space="preserve">' + escapeXml(text) + '</w:t></w:r>' : '';
    return tcXml.replace(pMatch[0], pOpen + pPr + run + '</w:p>');
  }

  function fillRow(rowXml, values) {
    var index = 0;
    return rowXml.replace(/<w:tc(?:\s[^>]*)?>[\s\S]*?<\/w:tc>/g, function (tc) {
      var i = index++;
      if (values[i] == null) return tc;
      return setCellText(tc, values[i]);
    });
  }

  function buildDocumentXml(documentXml, entries, dateTO, dateIssue) {
    var tableMatch = documentXml.match(/<w:tbl(?:\s[^>]*)?>[\s\S]*?<\/w:tbl>/);
    if (!tableMatch) throw new Error('В шаблоне журнала не найдена таблица');
    var tableXml = tableMatch[0];
    var rows = tableXml.match(/<w:tr(?:\s[^>]*)?>[\s\S]*?<\/w:tr>/g);
    if (!rows || rows.length < 4) throw new Error('В шаблоне журнала не найдены строки таблицы');
    var templateRow = rows[3];
    var firstRowIndex = tableXml.indexOf(rows[0]);
    var prefix = tableXml.slice(0, firstRowIndex);
    var header = rows.slice(0, 3).join('');
    var body = entries
      .map(function (entry, index) {
        var slaverText = journalSlaver(entry);
        return fillRow(templateRow, {
          0: String(index + 1),
          1: journalAddress(entry),
          2: dateTO,
          3: 'Да',
          5: dateIssue,
          6: slaverText
        });
      })
      .join('');
    var newTable = prefix + header + body + '</w:tbl>';
    return documentXml.replace(tableXml, newTable);
  }

  function downloadJournal() {
    if (busy) return;
    var lib = S();
    if (!lib) return;
    var info = scheduleDateInfo();
    var entries = journalEntries(info.state);
    if (!entries.length) {
      setStatus('В расписании нет адресов частного сектора', 'err');
      return;
    }
    busy = true;
    els.download.disabled = true;
    setStatus('Собираю журнал…');
    ensureZip()
      .then(function () {
        return fetch(TEMPLATE).then(function (response) {
          if (!response.ok) throw new Error('Не удалось загрузить шаблон журнала');
          return response.arrayBuffer();
        });
      })
      .then(function (buffer) {
        return JSZip.loadAsync(buffer);
      })
      .then(function (zip) {
        return zip.file('word/document.xml').async('string').then(function (xml) {
          var updated = buildDocumentXml(xml, entries, info.dateTO, info.dateIssue);
          zip.file('word/document.xml', updated);
          return zip.generateAsync({
            type: 'blob',
            mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          });
        });
      })
      .then(function (blob) {
        var name = 'Журнал выдачи проектов — ' + info.dateTO + '.docx';
        var url = URL.createObjectURL(blob);
        var link = document.createElement('a');
        link.href = url;
        link.download = name;
        document.body.appendChild(link);
        link.click();
        setTimeout(function () {
          URL.revokeObjectURL(url);
          link.remove();
        }, 2000);
        setStatus('Журнал готов: ' + entries.length + ' строк (частный сектор)', 'ok');
      })
      .catch(function (error) {
        setStatus('Ошибка: ' + (error && error.message ? error.message : error), 'err');
      })
      .then(function () {
        busy = false;
        els.download.disabled = false;
      });
  }

  function positionScreen() {
    if (!screen || screen.hidden) return;
    var nav = document.querySelector('#root > div > div.h-9');
    var bar = document.querySelector('.vdgo-titlebar');
    var left = 0;
    var top = 0;
    if (nav && getComputedStyle(nav).display !== 'none') left = nav.getBoundingClientRect().width;
    if (bar && getComputedStyle(bar).display !== 'none') top = bar.getBoundingClientRect().height;
    screen.style.left = left + 'px';
    screen.style.top = top + 'px';
  }

  function showScreen() {
    ensureScreen();
    screen.hidden = false;
    positionScreen();
    render();
    setStatus('');
    if (S()) {
      S().load().then(function () {
        if (screen && !screen.hidden) render();
      });
    }
  }

  function hideScreen() {
    if (screen) screen.hidden = true;
  }

  var isJournalLabel = function (text) {
    return String(text || '').trim().indexOf('Журнал выдачи проектов') === 0;
  };

  document.addEventListener(
    'click',
    function (event) {
      var button = event.target && event.target.closest ? event.target.closest('button') : null;
      if (!button) return;
      var text = String(button.textContent || '').trim();
      if (isJournalLabel(text)) {
        showScreen();
        return;
      }
      if (button.closest && button.closest('#root > div > div.h-9')) hideScreen();
    },
    true
  );

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && screen && !screen.hidden) hideScreen();
  });
  window.addEventListener('resize', positionScreen);
  setInterval(positionScreen, 1500);

  if (window.VDGO_SCHEDULE) {
    window.VDGO_SCHEDULE.onChange(function () {
      if (screen && !screen.hidden) render();
    });
    window.VDGO_SCHEDULE.load();
  }

  window.__vdgoJournal = {
    show: showScreen,
    hide: hideScreen,
    render: render,
    buildDocumentXml: buildDocumentXml
  };
})();
