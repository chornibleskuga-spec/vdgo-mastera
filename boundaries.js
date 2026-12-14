/* =============================================================================
   ВДГО Мастер — «Раздел границ»
   -----------------------------------------------------------------------------
   Экран для работы по адресу: загружаем фото (спецификация, схема, план),
   приложение распознаёт оборудование и данные, затем собирает комплект:
     • АКТ раздела границ (.xlsx) по шаблону;
     • Справка об объёмах работ ТО (.xlsx) по шаблону ВП-4 / ПГ-4 / ГРПШ;
     • Схема газопровода (.svg) с подписями оборудования — открывается в Visio;
     • ZIP с папкой по адресу.
   Шаблоны — assets/templates/*.xlsx, сконвертированы из присланных .xls.
   Оборудование определяется локально (Tesseract.js, русский язык), без сервера.
   ============================================================================= */
(function () {
  'use strict';

  var TEMPLATES = {
    act: './assets/templates/act-template.xlsx',
    actClean: './assets/templates/act-template-clean.xlsx',
    vp4: './assets/templates/spravka-vp4.xlsx',
    pg4: './assets/templates/spravka-pg4.xlsx',
    grpsh: './assets/templates/spravka-grpsh.xlsx'
  };

  /* Образец акта из комплекта: в нём на обороте нарисованы «Летняя кухня» и
     «ж.д. 28/71а». Если загрузили именно его, нельзя тащить этот чертёж в акт
     по другому адресу — вместо него собираем схему по данным. */
  var SAMPLE_ACT = { owner: 'нуракаева', address: '28/71' };

  var CATALOG = [
    {
      key: 'grpsh',
      label: 'ГРПШ',
      hint: 'ГРПШ-FE-10',
      patterns: [/грПШ/i, /газорегуляторн/i, /регуляторн/i],
      work: 'Техническое обслуживание ГРПШ с номинальной способностью пропускной регулятора до 50 м3/час.',
      eq: 'Техническое обслуживание ГРПШ',
      unit: 'ГРПШ',
      tariffs: { grpsh: '7.2.9.' }
    },
    {
      key: 'plate',
      label: 'Плита газовая',
      hint: 'ПГ-4',
      patterns: [/плит[аыуеой]/i, /ПГ\s?-?\s?4/i, /четыр[её]хгорел/i],
      work: 'Техническое обслуживание плиты газовой (четырехгорелочной)',
      eq: 'Плита газовая',
      unit: 'шт.',
      tariffs: { pg4: '10.17.3' }
    },
    {
      key: 'panel',
      label: 'Варочная панель',
      hint: 'Варочная поверхность',
      patterns: [/варочн/i, /панел[ьи]/i],
      work: 'Техническое обслуживание варочной панели',
      eq: 'Варочная поверхность',
      unit: 'шт.',
      tariffs: { vp4: '10.18.' }
    },
    {
      key: 'boiler',
      label: 'Котёл',
      hint: 'Настенный котёл',
      patterns: [/кот[её]л/i, /АОГВ/i, /АГВ/i, /двухконтурн/i, /настенн[а-я]* кот/i, /теплопроизводительност/i],
      work: 'Котел с вентиляторной горелкой мощностью до 30 кВт (с бойлером и без бойлера)',
      eq: 'Котел газовый',
      unit: 'шт.',
      tariffs: { vp4: '10.10.', pg4: '10.5.' }
    },
    {
      key: 'vpg',
      label: 'Водонагреватель (ВПГ)',
      hint: 'ВПГ / колонка',
      patterns: [/впг/i, /водонагревател/i, /колонк[аи]/i, /проточн[а-я]* вод/i],
      work: 'Техническое обслуживание проточного водонагревателя',
      eq: 'Водонагреватель проточный',
      unit: 'шт.',
      tariffs: {}
    },
    {
      key: 'meter',
      label: 'Счётчик газа',
      hint: 'СГД-G4T',
      patterns: [/сч[её]тчик/i, /СГД/i, /G-?\s?4T/i, /ВК\s?G/i, /термокоррекц/i],
      work: 'Техническое обслуживание узла учета газа',
      eq: 'Счетчик газовый',
      unit: 'шт.',
      tariffs: {}
    },
    {
      key: 'pipeline',
      label: 'Газопровод',
      hint: 'Подводка / внутренний газопровод',
      patterns: [/газопровод/i, /труб[аы]/i, /подводк/i, /стояк/i],
      work: 'Техническое обслуживание газопровода',
      eq: 'Газопровод',
      unit: 'шт.',
      tariffs: { vp4: '10.23.', pg4: '10.24.' }
    }
  ];

  var CATALOG_BY_KEY = {};
  CATALOG.forEach(function (item) {
    CATALOG_BY_KEY[item.key] = item;
  });

  var YEAR = new Date().getFullYear();
  var DRAFT_KEY = 'vdgo_boundaries_draft';

  function defaultState() {
    return {
      address: '',
      owner: '',
      contract: '',
      date: new Date().toISOString().slice(0, 10),
      objectType: 'жилой дом',
      equipment: [],
      pipes: {
        overground: 'н.д. Д25',
        input: 'н.д. Д25',
        internal: 'н.д. Д25, Д20, Д15'
      },
      ocrText: '',
      detected: []
    };
  }

  function loadDraft() {
    try {
      var raw = localStorage.getItem(DRAFT_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      var base = defaultState();
      return Object.assign(base, parsed, { detected: [] });
    } catch (e) {
      return null;
    }
  }

  var state = loadDraft() || defaultState();
  var screen = null;
  var els = {};
  var photos = [];
  var sourceFiles = { vsd: null, xls: null, vsdxBuffer: null, actXlsxBuffer: null };
  var ocrWorker = null;
  var ocrBusy = false;
  var lastGenerated = null;

  /* ------------------------------------------------------------------ утилиты */
  function h(tag, attrs, children) {
    var el = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        if (key === 'className') el.className = attrs[key];
        else if (key === 'text') el.textContent = attrs[key];
        else if (key === 'html') el.innerHTML = attrs[key];
        else if (key.indexOf('on') === 0) el.addEventListener(key.slice(2), attrs[key]);
        else el.setAttribute(key, attrs[key]);
      });
    }
    (children || []).forEach(function (child) {
      if (child) el.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    });
    return el;
  }

  function saveDraft() {
    try {
      localStorage.setItem(
        DRAFT_KEY,
        JSON.stringify({
          address: state.address,
          owner: state.owner,
          contract: state.contract,
          date: state.date,
          objectType: state.objectType,
          equipment: state.equipment,
          pipes: state.pipes
        })
      );
    } catch (e) {}
  }

  function cleanName(value) {
    return String(value || '')
      .replace(/[\\/:*?"<>|]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function fileBase() {
    return cleanName(state.address) || 'Раздел границ';
  }

  function downloadBlob(blob, name) {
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
  }

  function setStatus(text, tone) {
    if (!els.status) return;
    els.status.textContent = text || '';
    if (tone) els.status.setAttribute('data-tone', tone);
    else els.status.removeAttribute('data-tone');
  }

  /* ------------------------------------------------------------------ каркас */
  function ensureScreen() {
    if (screen && document.body.contains(screen)) return screen;
    screen = document.createElement('div');
    screen.className = 'vdgo-bnd';
    screen.hidden = true;
    screen.innerHTML = [
      '<div class="vdgo-bnd-head">',
      '  <span class="vdgo-bnd-head-icon">' + iconMarkup('boundaries') + '</span>',
      '  <div><div class="vdgo-bnd-title">Раздел границ</div>',
      '  <div class="vdgo-bnd-sub">Фото участка → акт, справка ТО и схема газопровода</div></div>',
      '</div>',
      '<div class="vdgo-bnd-body"><div class="vdgo-bnd-cols">',
      '  <div>',
      '    <div class="vdgo-card">',
      '      <div class="vdgo-card-title">Исходные данные <span class="vdgo-card-hint">заполняются по фото или вручную</span></div>',
      '      <label class="vdgo-field"><span class="vdgo-label">Адрес <b>*</b></span><input class="vdgo-input" data-f="address" placeholder="ул. Зенитчиков 28/183" /></label>',
      '      <label class="vdgo-field"><span class="vdgo-label">ФИО владельца / абонента <b>*</b></span><input class="vdgo-input" data-f="owner" placeholder="Ниценко Д.Д." /></label>',
      '      <div class="vdgo-row2">',
      '        <label class="vdgo-field"><span class="vdgo-label">Договор №</span><input class="vdgo-input" data-f="contract" placeholder="—" /></label>',
      '        <label class="vdgo-field"><span class="vdgo-label">Дата акта</span><input class="vdgo-input" type="date" data-f="date" /></label>',
      '      </div>',
      '      <label class="vdgo-field"><span class="vdgo-label">Объект</span><select class="vdgo-select" data-f="objectType"><option>жилой дом</option><option>административное здание</option><option>производственный объект</option></select></label>',
      '    </div>',
      '    <div class="vdgo-card">',
      '      <div class="vdgo-card-title">Фотографии участка <span class="vdgo-card-hint">JPG/PNG, можно несколько</span></div>',
      '      <label class="vdgo-drop"><input type="file" accept="image/*" multiple data-role="photo-input" />',
      '        <span class="vdgo-drop-main">Перетащите фото или нажмите</span>',
      '        <span class="vdgo-drop-sub">спецификация, схема газопровода, план этажа</span>',
      '      </label>',
      '      <div class="vdgo-photos" data-role="photos"></div>',
      '      <div class="vdgo-ocr-row">',
      '        <button type="button" class="vdgo-btn" data-role="ocr">' + iconMarkup('scan') + 'Определить по фото</button>',
      '        <span class="vdgo-status" data-role="ocr-status"></span>',
      '      </div>',
      '      <div class="vdgo-chips" data-role="chips"></div>',
      '    </div>',
      '    <div class="vdgo-card">',
      '      <div class="vdgo-card-title">Файлы раздела <span class="vdgo-card-hint">Visio и Excel-акт</span></div>',
      '      <label class="vdgo-field"><span class="vdgo-label">Чертёж Visio (.vsd)</span><input class="vdgo-input" type="file" accept=".vsd" data-role="vsd-input" /></label>',
      '      <label class="vdgo-field"><span class="vdgo-label">Акт раздела границ (.xlsx — с чертежом; .xls — автоконвертация при запуске через start.bat)</span><input class="vdgo-input" type="file" accept=".xls,.xlsx" data-role="xls-input" /></label>',
      '      <div class="vdgo-status" data-role="files-status"></div>',
      '    </div>',
      '    <div class="vdgo-card">',
      '      <div class="vdgo-card-title">Газопроводы <span class="vdgo-card-hint">подписи в акте и на схеме</span></div>',
      '      <div class="vdgo-pipes">',
      '        <label class="vdgo-field"><span class="vdgo-label">Наружный надземный</span><input class="vdgo-input" data-pipe="overground" placeholder="с.д. Д32 L=8,0 м, н.д. Д25 L=0,4 м" /></label>',
      '        <label class="vdgo-field"><span class="vdgo-label">Вводный</span><input class="vdgo-input" data-pipe="input" placeholder="н.д. Д25, Д15" /></label>',
      '        <label class="vdgo-field"><span class="vdgo-label">Внутренний</span><input class="vdgo-input" data-pipe="internal" placeholder="н.д. Д25, Д20, Д15" /></label>',
      '      </div>',
      '    </div>',
      '  </div>',
      '  <div>',
      '    <div class="vdgo-card">',
      '      <div class="vdgo-card-title">Оборудование <span class="vdgo-card-hint">тип, модель, количество</span></div>',
      '      <div class="vdgo-eq-head"><span>Тип</span><span>Модель</span><span>Кол-во</span><span></span></div>',
      '      <div data-role="equipment"></div>',
      '      <button type="button" class="vdgo-btn vdgo-btn--ghost" data-role="add-eq">+ Добавить оборудование</button>',
      '    </div>',
      '    <div class="vdgo-card">',
      '      <div class="vdgo-card-title">Комплект документов</div>',
      '      <div class="vdgo-files" data-role="files"></div>',
      '      <div class="vdgo-bnd-actions">',
      '        <button type="button" class="vdgo-btn vdgo-btn--primary" data-role="generate">' + iconMarkup('download') + 'Сформировать комплект</button>',
      '        <button type="button" class="vdgo-btn" data-role="act-only">Только акт</button>',
      '        <button type="button" class="vdgo-btn" data-role="spravka-only">Только справка</button>',
      '        <button type="button" class="vdgo-btn" data-role="scheme-only">Только схема</button>',
      '        <span class="vdgo-status" data-role="status"></span>',
      '      </div>',
      '      <div class="vdgo-scheme-preview" data-role="preview" hidden></div>',
      '    </div>',
      '  </div>',
      '</div></div>'
    ].join('');
    document.body.appendChild(screen);

    els = {
      address: screen.querySelector('[data-f="address"]'),
      owner: screen.querySelector('[data-f="owner"]'),
      contract: screen.querySelector('[data-f="contract"]'),
      date: screen.querySelector('[data-f="date"]'),
      objectType: screen.querySelector('[data-f="objectType"]'),
      photos: screen.querySelector('[data-role="photos"]'),
      photoInput: screen.querySelector('[data-role="photo-input"]'),
      eqBox: screen.querySelector('[data-role="equipment"]'),
      chips: screen.querySelector('[data-role="chips"]'),
      files: screen.querySelector('[data-role="files"]'),
      status: screen.querySelector('[data-role="status"]'),
      ocrStatus: screen.querySelector('[data-role="ocr-status"]'),
      filesStatus: screen.querySelector('[data-role="files-status"]'),
      vsdInput: screen.querySelector('[data-role="vsd-input"]'),
      xlsInput: screen.querySelector('[data-role="xls-input"]'),
      preview: screen.querySelector('[data-role="preview"]')
    };

    bindForm();
    render();
    return screen;
  }

  function iconMarkup(name) {
    var icons = {
      boundaries:
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><path d="M1.8 13.6h12.4"/><path d="M3.4 13.6V6.2M12.6 13.6V6.2"/><path d="M2.6 6.2h10.8"/><path d="M4.6 9.2h6.8M4.6 11.4h6.8" stroke-dasharray="1 2"/><path d="M8 2v2.6"/></svg>',
      scan:
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.2 5.4V3.4c0-.7.5-1.2 1.2-1.2h2"/><path d="M10.6 2.2h2c.7 0 1.2.5 1.2 1.2v2"/><path d="M13.8 10.6v2c0 .7-.5 1.2-1.2 1.2h-2"/><path d="M5.4 13.8h-2c-.7 0-1.2-.5-1.2-1.2v-2"/><path d="M2.6 8h10.8"/></svg>',
      download:
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2.2v7.2"/><path d="m4.8 6.6 3.2 3.2 3.2-3.2"/><path d="M2.6 13.4h10.8"/></svg>',
      trash:
        '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.6 4.2h10.8"/><path d="M6 4.2V2.8h4v1.4"/><path d="M3.8 4.2l.7 9.2h7l.7-9.2"/><path d="M6.6 6.8v4.2M9.4 6.8v4.2"/></svg>'
    };
    return icons[name] || '';
  }

  function bindForm() {
    ['address', 'owner', 'contract', 'date', 'objectType'].forEach(function (key) {
      var el = els[key];
      if (!el) return;
      el.value = state[key] || '';
      el.addEventListener('input', function () {
        state[key] = el.value;
        saveDraft();
      });
    });

    screen.querySelectorAll('[data-pipe]').forEach(function (el) {
      var key = el.getAttribute('data-pipe');
      el.value = state.pipes[key] || '';
      el.addEventListener('input', function () {
        state.pipes[key] = el.value;
        saveDraft();
      });
    });

    els.photoInput.addEventListener('change', function (event) {
      addPhotos(event.target.files);
      event.target.value = '';
    });

    var drop = screen.querySelector('.vdgo-drop');
    ['dragenter', 'dragover'].forEach(function (name) {
      drop.addEventListener(name, function (event) {
        event.preventDefault();
        drop.setAttribute('data-over', '1');
      });
    });
    ['dragleave', 'drop'].forEach(function (name) {
      drop.addEventListener(name, function (event) {
        event.preventDefault();
        drop.removeAttribute('data-over');
      });
    });
    drop.addEventListener('drop', function (event) {
      if (event.dataTransfer && event.dataTransfer.files) addPhotos(event.dataTransfer.files);
    });

    screen.querySelector('[data-role="add-eq"]').addEventListener('click', function () {
      addEquipment({ type: 'plate', model: '', qty: 1 });
    });

    screen.querySelector('[data-role="ocr"]').addEventListener('click', runOcr);

    els.vsdInput.addEventListener('change', function (event) {
      var file = event.target.files && event.target.files[0];
      if (file) parseVsdFile(file);
      event.target.value = '';
    });
    els.xlsInput.addEventListener('change', function (event) {
      var file = event.target.files && event.target.files[0];
      if (file) parseXlsFile(file);
      event.target.value = '';
    });
    screen.querySelector('[data-role="generate"]').addEventListener('click', function () {
      ensureLibs().then(function () { generateAll(true); }).catch(showError);
    });
    screen.querySelector('[data-role="act-only"]').addEventListener('click', function () {
      ensureLibs().then(function () {
        return generateAct();
      }).then(function (buf) {
        downloadBlob(new Blob([buf], { type: 'application/octet-stream' }), fileBase() + ' — Акт раздела границ.xlsx');
      }).catch(showError);
    });
    screen.querySelector('[data-role="spravka-only"]').addEventListener('click', function () {
      ensureLibs().then(function () {
        return generateSpravkas();
      }).then(function (list) {
        if (list.length === 1) {
          downloadBlob(new Blob([list[0].buffer], { type: 'application/octet-stream' }), fileBase() + ' — ' + list[0].name);
          return;
        }
        return ensureLibs().then(function () {
          var zip = new JSZip();
          list.forEach(function (item) {
            zip.file(item.name, item.buffer);
          });
          return zip.generateAsync({ type: 'blob' }).then(function (blob) {
            downloadBlob(blob, fileBase() + ' — справки ТО.zip');
          });
        });
      }).catch(showError);
    });
    screen.querySelector('[data-role="scheme-only"]').addEventListener('click', function () {
      if (sourceFiles.vsdxBuffer) {
        downloadBlob(
          new Blob([sourceFiles.vsdxBuffer], { type: 'application/octet-stream' }),
          fileBase() + ' — Схема газопровода.vsdx'
        );
        return;
      }
      var svg = buildSchemeSvg();
      downloadBlob(new Blob([svg], { type: 'image/svg+xml' }), fileBase() + ' — Схема газопровода.svg');
    });
  }

  function showError(error) {
    setStatus('Ошибка: ' + (error && error.message ? error.message : error), 'err');
  }

  /* ---------------------------------------------------------------- фото/OCR */
  function addPhotos(fileList) {
    Array.prototype.forEach.call(fileList || [], function (file) {
      if (!/^image\//.test(file.type)) return;
      photos.push({ file: file, url: URL.createObjectURL(file) });
    });
    renderPhotos();
  }

  function renderPhotos() {
    if (!els.photos) return;
    els.photos.textContent = '';
    photos.forEach(function (photo, index) {
      var wrap = h('div', { className: 'vdgo-photo' }, [
        h('img', { src: photo.url, alt: '' }),
        h('button', {
          className: 'vdgo-photo-del',
          type: 'button',
          title: 'Удалить фото',
          text: '×',
          onclick: function () {
            URL.revokeObjectURL(photo.url);
            photos.splice(index, 1);
            renderPhotos();
          }
        })
      ]);
      els.photos.appendChild(wrap);
    });
  }

  /* ------------------------------------------------------- разбор Visio и Excel */
  function setFilesStatus(text, tone) {
    if (!els.filesStatus) return;
    els.filesStatus.textContent = text || '';
    if (tone) els.filesStatus.setAttribute('data-tone', tone);
    else els.filesStatus.removeAttribute('data-tone');
  }

  function detectEquipment(text) {
    var found = [];
    CATALOG.forEach(function (item) {
      for (var i = 0; i < item.patterns.length; i++) {
        if (item.patterns[i].test(text)) {
          found.push(item.key);
          break;
        }
      }
    });
    return found;
  }

  function applyParsed(parsed, sourceName) {
    if (parsed.owner && !state.owner) {
      state.owner = parsed.owner;
      els.owner.value = parsed.owner;
    }
    if (parsed.address && !state.address) {
      state.address = parsed.address;
      els.address.value = parsed.address;
    }
    if (parsed.pipes) {
      ['overground', 'input', 'internal'].forEach(function (key) {
        if (parsed.pipes[key]) {
          state.pipes[key] = parsed.pipes[key];
          var input = screen.querySelector('[data-pipe="' + key + '"]');
          if (input) input.value = parsed.pipes[key];
        }
      });
    }
    (parsed.equipment || []).forEach(function (key) {
      if (!state.equipment.some(function (item) { return item.type === key; })) {
        var item = CATALOG_BY_KEY[key];
        addEquipment({ type: key, model: item ? item.hint : '', qty: 1 }, true);
      }
    });
    saveDraft();
    renderChips({ equipment: parsed.equipment || [], owner: parsed.owner || state.owner, address: parsed.address || state.address });
    var parts = [];
    if (parsed.address) parts.push('адрес');
    if (parsed.owner) parts.push('ФИО');
    if ((parsed.equipment || []).length) parts.push('оборудование: ' + parsed.equipment.length);
    setFilesStatus(sourceName + ' — распознано' + (parts.length ? ' (' + parts.join(', ') + ')' : ''), 'ok');
  }

  function cellText(ws, address) {
    var cell = ws[address];
    return cell && cell.v != null ? String(cell.v).replace(/\s+/g, ' ').trim() : '';
  }

  function isZipBuffer(buffer) {
    var bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    return bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
  }

  function isSampleAct(owner, address) {
    var o = String(owner || '').toLowerCase();
    var a = String(address || '').toLowerCase();
    return o.indexOf(SAMPLE_ACT.owner) !== -1 || a.indexOf(SAMPLE_ACT.address) !== -1;
  }

  function findZipSlice(buffer) {    var bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    var starts = [];
    for (var i = 0; i < bytes.length - 4; i++) {
      if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x03 && bytes[i + 3] === 0x04) starts.push(i);
    }
    var index = 0;
    function tryNext() {
      if (index >= starts.length) return Promise.resolve(null);
      var start = starts[index++];
      var eocd = -1;
      for (var tail = start; tail < bytes.length - 4; tail++) {
        if (bytes[tail] === 0x50 && bytes[tail + 1] === 0x4b && bytes[tail + 2] === 0x05 && bytes[tail + 3] === 0x06) {
          eocd = tail;
          break;
        }
      }
      if (eocd === -1) return tryNext();
      var slice = bytes.slice(start, eocd + 22);
      return JSZip.loadAsync(slice).then(function (zip) {
        if (zip.file('visio/document.xml') || zip.file('visio/pages/pages.xml')) return slice;
        return tryNext();
      }).catch(function () {
        return tryNext();
      });
    }
    return tryNext();
  }

  /* Достаём из акта встроенный Visio-чертёж (OLE-объект с VSDX внутри) —
     именно он даёт «точь-в-точь как в файле». */
  function extractVsdx(buffer) {
    var bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    return JSZip.loadAsync(bytes).then(function (zip) {
      var embed = zip.file('xl/embeddings/oleObject1.bin');
      if (!embed) return null;
      return embed.async('uint8array').then(findZipSlice);
    }).catch(function () {
      return findZipSlice(bytes);
    }).then(function (inner) {
      if (inner) return new Uint8Array(inner);
      return findZipSlice(bytes);
    });
  }

  function extractVsdxFromXlsxBuffer(buffer) {
    return JSZip.loadAsync(buffer).then(function (zip) {
      var embed = null;
      zip.forEach(function (relativePath, entry) {
        if (!embed && /^xl\/embeddings\/.*\.bin$/.test(relativePath)) embed = entry;
      });
      if (!embed) return null;
      return embed.async('uint8array').then(findZipSlice);
    }).then(function (slice) {
      return slice ? new Uint8Array(slice) : null;
    }).catch(function () {
      return null;
    });
  }

  function convertXlsViaServer(buffer) {
    if (!/^https?:$/.test(location.protocol)) return Promise.resolve(null);
    return fetch('./api/xls-to-xlsx', {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: buffer
    })
      .then(function (response) {
        if (!response.ok) return null;
        var type = String(response.headers.get('content-type') || '');
        if (type.indexOf('spreadsheetml') === -1) return null;
        return response.arrayBuffer().then(function (xlsx) {
          return isZipBuffer(xlsx) ? xlsx : null;
        });
      })
      .catch(function () {
        return null;
      });
  }

  function parseXlsFile(file) {
    sourceFiles.xls = file;
    setFilesStatus('Читаю Excel: ' + file.name + '…');
    ensureLibs()
      .then(function () {
        return file.arrayBuffer();
      })
      .then(function (buffer) {
        var isXlsx = /\.xlsx$/i.test(file.name);
        sourceFiles.actXlsxBuffer = null;
        if (isXlsx) {
          sourceFiles.actXlsxBuffer = buffer;
          return extractVsdxFromXlsxBuffer(buffer).then(function (vsdx) {
            if (vsdx) sourceFiles.vsdxBuffer = vsdx;
            return { readBuffer: buffer, converted: false, exact: !!vsdx };
          });
        }
        /* .xls: пробуем локальный сервер — он конвертирует через Excel и
           сохраняет встроенный чертёж. Без сервера остаются только данные. */
        return convertXlsViaServer(buffer).then(function (xlsx) {
          if (xlsx) {
            sourceFiles.actXlsxBuffer = xlsx;
            return extractVsdxFromXlsxBuffer(xlsx).then(function (vsdx) {
              if (vsdx) sourceFiles.vsdxBuffer = vsdx;
              return { readBuffer: xlsx, converted: true, exact: !!vsdx };
            });
          }
          return extractVsdx(buffer).then(function (vsdx) {
            if (vsdx) sourceFiles.vsdxBuffer = vsdx;
            return { readBuffer: buffer, converted: false, exact: false };
          });
        });
      })
      .then(function (info) {
        var buffer = info.readBuffer;
        var wb = XLSX.read(new Uint8Array(buffer), { type: 'array' });
        var actSheet = null;
        wb.SheetNames.forEach(function (name) {
          if (actSheet) return;
          var ws = wb.Sheets[name];
          var probe = (cellText(ws, 'A11') + cellText(ws, 'A12')).toUpperCase();
          if (probe.indexOf('АКТ') !== -1 && probe.indexOf('ГРАНИЦ') !== -1) actSheet = ws;
        });
        if (!actSheet) {
          for (var i = 0; i < wb.SheetNames.length && !actSheet; i++) {
            var candidate = wb.Sheets[wb.SheetNames[i]];
            if (cellText(candidate, 'A15') && cellText(candidate, 'C15')) actSheet = candidate;
          }
        }
        if (!actSheet) throw new Error('в файле не найден лист акта');
        var parsed = {
          owner: cellText(actSheet, 'A15'),
          address: cellText(actSheet, 'C15'),
          equipment: detectEquipment(
            [cellText(actSheet, 'C44'), cellText(actSheet, 'D47'), cellText(actSheet, 'E26'), cellText(actSheet, 'E36')].join(' ')
          ),
          pipes: {
            overground: cellText(actSheet, 'E26'),
            input: cellText(actSheet, 'E36'),
            internal: cellText(actSheet, 'E40')
          }
        };
        applyParsed(parsed, 'Excel');
        if (isSampleAct(parsed.owner, parsed.address)) {
          /* Это образец из комплекта: его чертёж («Летняя кухня», 28/71а)
             к другому адресу не относится. */
          sourceFiles.actXlsxBuffer = null;
          sourceFiles.vsdxBuffer = null;
          setFilesStatus(
            'Загружен образец акта («Летняя кухня», 28/71а) — чертёж на обороте будет собран по вашим данным. Для точного чертежа загрузите акт по своему адресу',
            ''
          );
        } else if (sourceFiles.actXlsxBuffer && sourceFiles.vsdxBuffer) {
          setFilesStatus('Excel — распознано; встроенный чертёж Visio попадёт в акт и отдельным .vsdx', 'ok');
        } else if (sourceFiles.actXlsxBuffer) {
          setFilesStatus('Excel — распознано; акт будет с чертежом из загруженного файла', 'ok');
        } else {
          setFilesStatus(
            'Excel — распознано. Для чертежа в акте нужен .xlsx (или запуск через start.bat: .xls конвертируется автоматически)',
            ''
          );
        }
      })
      .catch(function (error) {
        setFilesStatus('Excel: ' + (error && error.message ? error.message : error), 'err');
      });
  }

  function extractUtf16Strings(buffer) {
    var bytes = new Uint8Array(buffer);
    var out = [];
    var allowed = /[А-Яа-яЁёA-Za-z0-9 .,:;№/()\-«»"'%]/;
    for (var offset = 0; offset < 2; offset++) {
      var run = '';
      for (var i = offset; i + 1 < bytes.length; i += 2) {
        var code = bytes[i] | (bytes[i + 1] << 8);
        var ch = String.fromCharCode(code);
        if (allowed.test(ch)) run += ch;
        else {
          if (run.replace(/\s+/g, '').length >= 4) out.push(run.trim());
          run = '';
        }
      }
      if (run.replace(/\s+/g, '').length >= 4) out.push(run.trim());
    }
    return out.join('\n');
  }

  function parseVsdFile(file) {
    sourceFiles.vsd = file;
    setFilesStatus('Читаю Visio: ' + file.name + '…');
    file.arrayBuffer().then(function (buffer) {
      var text = extractUtf16Strings(buffer);
      var flat = text.replace(/\s+/g, ' ');
      var owner = '';
      var ownerMatch = flat.match(/Представитель[^А-ЯЁ]{0,120}?([А-ЯЁ][а-яё\-]+\s+[А-ЯЁ]\.\s?[А-ЯЁ]\.)/);
      if (!ownerMatch) ownerMatch = flat.match(/([А-ЯЁ][а-яё\-]{2,}\s+[А-ЯЁ]\.\s?[А-ЯЁ]\.)/);
      if (ownerMatch) owner = ownerMatch[1];
      var address = '';
      var addrMatch = flat.match(/(?:ул\.?\s*[А-ЯЁ][а-яё\-]+[^А-ЯЁ]{0,30})|(?:ж\.?\s?д\.?\s*\d+[\/\-]\d+)/i);
      if (addrMatch) address = addrMatch[0].replace(/\s+/g, ' ').trim();
      applyParsed(
        {
          owner: owner,
          address: address,
          equipment: detectEquipment(flat)
        },
        'Visio'
      );
    }).catch(function (error) {
      setFilesStatus('Visio: ' + (error && error.message ? error.message : error), 'err');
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

  /* ExcelJS, JSZip и SheetJS весят несколько мегабайт — подключаем их только
     когда пользователь реально собирает документы или читает Excel. */
  var libsPromise = null;
  function ensureLibs() {
    if (libsPromise) return libsPromise;
    libsPromise = loadScript('./vendor/exceljs.min.js')
      .then(function () { return loadScript('./vendor/jszip.min.js'); })
      .then(function () { return loadScript('./vendor/xlsx.full.min.js'); })
      .catch(function (error) {
        libsPromise = null;
        throw error;
      });
    return libsPromise;
  }

  function getOcrWorker() {
    if (ocrWorker) return Promise.resolve(ocrWorker);
    return loadScript('./vendor/tesseract/tesseract.min.js').then(function () {
      return Tesseract.createWorker('rus', 1, {
        workerPath: './vendor/tesseract/worker.min.js',
        corePath: './vendor/tesseract/tesseract-core-simd-lstm.wasm.js',
        langPath: './vendor/tesseract',
        gzip: false,
        logger: function (m) {
          if (m.status && els.ocrStatus) {
            els.ocrStatus.textContent = m.status + (m.progress ? ' ' + Math.round(m.progress * 100) + '%' : '');
          }
        }
      });
    }).then(function (worker) {
      ocrWorker = worker;
      return worker;
    });
  }

  function prepareImage(file) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () {
        var max = 2200;
        var scale = Math.min(1, max / Math.max(img.width, img.height));
        var canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        var ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        try {
          var data = ctx.getImageData(0, 0, canvas.width, canvas.height);
          var pixels = data.data;
          for (var i = 0; i < pixels.length; i += 4) {
            var gray = 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
            gray = gray < 128 ? gray * 0.75 : 255 - (255 - gray) * 0.55;
            pixels[i] = pixels[i + 1] = pixels[i + 2] = gray;
          }
          ctx.putImageData(data, 0, 0);
        } catch (e) {}
        resolve(canvas);
      };
      img.onerror = function () {
        resolve(null);
      };
      img.src = URL.createObjectURL(file);
    });
  }

  function parseOcrText(text) {
    var flat = String(text || '').replace(/\s+/g, ' ');
    var found = [];

    CATALOG.forEach(function (item) {
      for (var i = 0; i < item.patterns.length; i++) {
        if (item.patterns[i].test(flat)) {
          found.push(item.key);
          break;
        }
      }
    });

    var owner = '';
    var ownerMatch = flat.match(/(?:Заказчик|Абонент|Плательщик|Платильщик|Ф\.?\s?И\.?\s?О\.?)\s*:?\s*([А-ЯЁ][а-яё\-]+(?:\s+[А-ЯЁ][а-яё\-]+){0,2}(?:\s+[А-ЯЁ]\.\s?[А-ЯЁ]\.)?)/i);
    if (ownerMatch) owner = ownerMatch[1].trim();
    if (!owner) {
      var initials = flat.match(/([А-ЯЁ][а-яё\-]{2,}\s+[А-ЯЁ]\.\s?[А-ЯЁ]\.)/);
      if (initials) owner = initials[1];
    }

    var address = '';
    var addrMatch = flat.match(/(?:Адрес|адрес)\s*:?\s*([^|]{5,70})/);
    if (addrMatch) {
      address = addrMatch[1]
        .replace(/(?:Потребитель|Абонент|Платильщик).*$/i, '')
        .replace(/[.;]+$/, '')
        .trim();
    }
    if (!address) {
      var street = flat.match(/ул\.?\s*[А-ЯЁ][а-яё\-]+[^,.;]{0,30}(?:д\.?\s*\d+[^\s,;]*)?/i);
      if (street) address = street[0].trim();
    }

    var diameters = [];
    var diamRe = /(?:Ду|Д|Ø|⌀)\s?(\d{2})/gi;
    var dm;
    while ((dm = diamRe.exec(flat)) !== null) {
      if (diameters.indexOf(dm[1]) === -1) diameters.push(dm[1]);
    }

    return { equipment: found, owner: owner, address: address, diameters: diameters, text: text };
  }

  function runOcr() {
    if (ocrBusy) return;
    if (!photos.length) {
      setOcrStatus('Сначала добавьте фото', 'err');
      return;
    }
    ocrBusy = true;
    var button = screen.querySelector('[data-role="ocr"]');
    button.disabled = true;
    setOcrStatus('Загружаю распознавание…');
    var allText = '';

    getOcrWorker()
      .then(function (worker) {
        var chain = Promise.resolve();
        photos.forEach(function (photo, index) {
          chain = chain.then(function () {
            setOcrStatus('Распознаю фото ' + (index + 1) + ' из ' + photos.length + '…');
            return prepareImage(photo.file).then(function (canvas) {
              if (!canvas) return null;
              return worker.recognize(canvas).then(function (result) {
                allText += '\n' + result.data.text;
              });
            });
          });
        });
        return chain;
      })
      .then(function () {
        state.ocrText = allText;
        var parsed = parseOcrText(allText);
        state.detected = parsed.equipment;
        if (!state.owner && parsed.owner) {
          state.owner = parsed.owner;
          els.owner.value = parsed.owner;
        }
        if (!state.address && parsed.address) {
          state.address = parsed.address;
          els.address.value = parsed.address;
        }
        if (parsed.diameters.length) {
          if (!state.pipes.internal) {
            state.pipes.internal = 'н.д. ' + parsed.diameters.map(function (d) { return 'Д' + d; }).join(', ');
            els['pipes'].value;
          }
        }
        parsed.equipment.forEach(function (key) {
          if (!state.equipment.some(function (item) { return item.type === key; })) {
            var item = CATALOG_BY_KEY[key];
            addEquipment({ type: key, model: item ? item.hint : '', qty: 1 }, true);
          }
        });
        saveDraft();
        renderChips(parsed);
        setOcrStatus('Готово: найдено оборудования — ' + parsed.equipment.length, parsed.equipment.length ? 'ok' : '');
      })
      .catch(function (error) {
        setOcrStatus(error.message || String(error), 'err');
      })
      .then(function () {
        ocrBusy = false;
        button.disabled = false;
      });
  }

  function setOcrStatus(text, tone) {
    if (!els.ocrStatus) return;
    els.ocrStatus.textContent = text || '';
    if (tone) els.ocrStatus.setAttribute('data-tone', tone);
    else els.ocrStatus.removeAttribute('data-tone');
  }

  function renderChips(parsed) {
    els.chips.textContent = '';
    if (!parsed) return;
    if (parsed.owner) {
      els.chips.appendChild(h('span', { className: 'vdgo-chip vdgo-chip--muted', text: 'ФИО: ' + parsed.owner }));
    }
    if (parsed.address) {
      els.chips.appendChild(h('span', { className: 'vdgo-chip vdgo-chip--muted', text: 'Адрес: ' + parsed.address }));
    }
    parsed.equipment.forEach(function (key) {
      var item = CATALOG_BY_KEY[key];
      if (!item) return;
      els.chips.appendChild(
        h('button', {
          type: 'button',
          className: 'vdgo-chip',
          text: '+ ' + item.label,
          title: 'Добавить в оборудование',
          onclick: function () {
            addEquipment({ type: key, model: item.hint, qty: 1 });
          }
        })
      );
    });
  }

  /* ---------------------------------------------------------------- оборудование */
  function renderEquipment() {
    if (!els.eqBox) return;
    els.eqBox.textContent = '';
    if (!state.equipment.length) {
      els.eqBox.appendChild(h('div', { className: 'vdgo-eq-empty', text: 'Оборудование не добавлено — загрузите фото и нажмите «Определить по фото» или добавьте вручную.' }));
      return;
    }
    state.equipment.forEach(function (item, index) {
      var select = h('select', { className: 'vdgo-select' });
      CATALOG.forEach(function (option) {
        var opt = document.createElement('option');
        opt.value = option.key;
        opt.textContent = option.label;
        if (option.key === item.type) opt.selected = true;
        select.appendChild(opt);
      });
      select.addEventListener('change', function () {
        item.type = select.value;
        var catalog = CATALOG_BY_KEY[item.type];
        if (catalog && !item.model) {
          item.model = catalog.hint;
          modelInput.value = item.model;
        }
        saveDraft();
      });

      var modelInput = h('input', {
        className: 'vdgo-input',
        value: item.model || '',
        placeholder: (CATALOG_BY_KEY[item.type] || {}).hint || 'модель'
      });
      modelInput.addEventListener('input', function () {
        item.model = modelInput.value;
        saveDraft();
      });

      var qtyInput = h('input', { className: 'vdgo-input', type: 'number', min: '1', value: item.qty || 1 });
      qtyInput.addEventListener('input', function () {
        item.qty = Math.max(1, parseInt(qtyInput.value, 10) || 1);
        saveDraft();
      });

      var remove = h('button', {
        className: 'vdgo-eq-del',
        type: 'button',
        title: 'Удалить',
        html: iconMarkup('trash'),
        onclick: function () {
          state.equipment.splice(index, 1);
          saveDraft();
          renderEquipment();
        }
      });

      els.eqBox.appendChild(h('div', { className: 'vdgo-eq-row' }, [
        select,
        modelInput,
        qtyInput,
        remove
      ]));
    });
  }

  function addEquipment(item, quiet) {
    var exists = state.equipment.some(function (row) {
      return row.type === item.type && (row.model || '') === (item.model || '');
    });
    if (exists) return;
    state.equipment.push({ type: item.type, model: item.model || '', qty: item.qty || 1 });
    saveDraft();
    renderEquipment();
    if (!quiet) setStatus('Добавлено: ' + ((CATALOG_BY_KEY[item.type] || {}).label || item.type));
  }

  function equipmentSummary() {
    return state.equipment
      .filter(function (item) {
        return item.type !== 'pipeline' && item.type !== 'meter';
      })
      .map(function (item) {
        var catalog = CATALOG_BY_KEY[item.type] || {};
        var model = cleanName(item.model || catalog.hint || '');
        return (model ? model + ' ' : (catalog.label || item.type) + ' ') + (item.qty || 1) + ' шт.';
      })
      .join(', ');
  }

  function meterModel() {
    var meter = state.equipment.filter(function (item) {
      return item.type === 'meter';
    })[0];
    return meter ? cleanName(meter.model || CATALOG_BY_KEY.meter.hint) : '';
  }

  function pipelineQty() {
    var pipeline = state.equipment.filter(function (item) {
      return item.type === 'pipeline';
    })[0];
    return pipeline ? pipeline.qty || 1 : 1;
  }

  /* ---------------------------------------------------------------- Excel */
  function loadWorkbook(url) {
    return fetch(url).then(function (response) {
      if (!response.ok) throw new Error('Не удалось загрузить шаблон: ' + url);
      return response.arrayBuffer();
    }).then(function (buffer) {
      var wb = new ExcelJS.Workbook();
      return wb.xlsx.load(buffer).then(function () {
        return wb;
      });
    });
  }

  function mainSheet(wb) {
    var sheets = wb.worksheets;
    for (var i = sheets.length - 1; i >= 0; i--) {
      if (sheets[i].dimensions && sheets[i].dimensions.model && sheets[i].dimensions.model.bottom >= 10) return sheets[i];
    }
    return sheets[sheets.length - 1];
  }

  function setCell(ws, address, value) {
    ws.getCell(address).value = value === undefined || value === null ? '' : value;
  }

  function escapeXml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[ch];
    });
  }

  /* Правка ячейки прямо в XML листа: так сохраняются встроенный Visio-чертёж,
     рисунок-превью, настройки печати и все стили шаблона. */
  function setCellXml(xml, ref, value) {
    var pattern = new RegExp('<c r="' + ref + '"(\\s[^>]*)?(?:/>|>[\\s\\S]*?</c>)');
    var match = xml.match(pattern);
    if (!match) return xml;
    var attrs = match[1] || '';
    var style = / s="(\d+)"/.exec(attrs);
    var styleAttr = style ? ' s="' + style[1] + '"' : '';
    var text = escapeXml(value == null ? '' : value);
    var replacement =
      '<c r="' + ref + '"' + styleAttr + ' t="inlineStr"><is><t xml:space="preserve">' + text + '</t></is></c>';
    return xml.replace(match[0], replacement);
  }

  function editActBuffer(baseBuffer) {
    return JSZip.loadAsync(baseBuffer).then(function (zip) {
      var candidates = Object.keys(zip.files)
        .filter(function (name) {
          return /^xl\/worksheets\/sheet\d+\.xml$/.test(name);
        })
        .sort();
      var chain = Promise.resolve(null);
      candidates.forEach(function (path) {
        chain = chain.then(function (found) {
          if (found) return found;
          return zip.file(path).async('string').then(function (xml) {
            /* Бланк акта узнаём по ячейкам: A15 (ФИО), C15 (адрес), D47
               (оборудование). Текст «АКТ» лежит в sharedStrings, поэтому
               искать его в XML листа бессмысленно. */
            if (xml.indexOf('r="A15"') === -1 || xml.indexOf('r="D47"') === -1) return null;
            return { path: path, xml: xml };
          });
        });
      });
      return chain.then(function (found) {
        if (!found) throw new Error('в акте не найден лист с бланком');
        var xml = found.xml;
        var owner = cleanName(state.owner);
        var address = cleanName(state.address);
        var hasGrpsh = state.equipment.some(function (item) {
          return item.type === 'grpsh';
        });
        xml = setCellXml(xml, 'A15', owner);
        xml = setCellXml(xml, 'C15', address);
        xml = setCellXml(xml, 'H4', owner);
        xml = setCellXml(xml, 'G20', owner);
        xml = setCellXml(xml, 'H34', owner);
        xml = setCellXml(xml, 'E26', state.pipes.overground || '');
        xml = setCellXml(xml, 'E36', state.pipes.input || '');
        xml = setCellXml(xml, 'E40', state.pipes.internal || '');
        xml = setCellXml(xml, 'C44', meterModel());
        xml = setCellXml(xml, 'D47', equipmentSummary());
        xml = setCellXml(xml, 'C30', hasGrpsh ? 'ГРПШ' : '');
        zip.file(found.path, xml);
        /* Цепочка вычислений шаблона ссылается на формулы H4/G20/H34, которые
           мы заменили значениями. Без неё Excel открывает акт без «repair». */
        zip.remove('xl/calcChain.xml');
        if (zip.file('xl/_rels/workbook.xml.rels')) {
          return zip.file('xl/_rels/workbook.xml.rels').async('string').then(function (rels) {
            zip.file('xl/_rels/workbook.xml.rels', rels.replace(/<Relationship[^>]*calcChain[^>]*\/>/g, ''));
            return zip.generateAsync({ type: 'arraybuffer' });
          });
        }
        return zip.generateAsync({ type: 'arraybuffer' });
      });
    });
  }

  function loadArrayBuffer(url) {
    return fetch(url).then(function (response) {
      if (!response.ok) throw new Error('Не удалось загрузить шаблон акта');
      return response.arrayBuffer();
    });
  }

  function rasterizeSvg(svg) {
    return new Promise(function (resolve, reject) {
      var blob = new Blob([svg], { type: 'image/svg+xml' });
      var url = URL.createObjectURL(blob);
      var img = new Image();
      img.onload = function () {
        var scale = 2;
        var canvas = document.createElement('canvas');
        canvas.width = 1200 * scale;
        canvas.height = 820 * scale;
        var ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL('image/png'));
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error('Не удалось отрисовать схему'));
      };
      img.src = url;
    });
  }

  function generateActFallback() {
    return loadWorkbook(TEMPLATES.actClean).then(function (wb) {
      var ws = mainSheet(wb);
      wb.worksheets.slice().forEach(function (sheet) {
        if (sheet.id !== ws.id) wb.removeWorksheet(sheet.id);
      });
      ws.name = 'Акт';
      var owner = cleanName(state.owner);
      var address = cleanName(state.address);
      var hasGrpsh = state.equipment.some(function (item) {
        return item.type === 'grpsh';
      });
      setCell(ws, 'A15', owner);
      setCell(ws, 'C15', address);
      setCell(ws, 'H4', owner);
      setCell(ws, 'G20', owner);
      setCell(ws, 'H34', owner);
      setCell(ws, 'E26', state.pipes.overground || '');
      setCell(ws, 'E36', state.pipes.input || '');
      setCell(ws, 'E40', state.pipes.internal || '');
      setCell(ws, 'C44', meterModel());
      setCell(ws, 'D47', equipmentSummary());
      setCell(ws, 'C30', hasGrpsh ? 'ГРПШ' : '');
      ws.pageSetup = {
        orientation: 'portrait',
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 1,
        printArea: 'A1:J58'
      };
      return rasterizeSvg(buildSchemeSvg()).then(function (png) {
        var scheme = wb.addWorksheet('Схема');
        var imageId = wb.addImage({ base64: png.split(',')[1], extension: 'png' });
        scheme.addImage(imageId, {
          tl: { col: 0.4, row: 0.4 },
          ext: { width: 1120, height: 765 }
        });
        scheme.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 1 };
        return wb.xlsx.writeBuffer();
      });
    });
  }

  function generateAct() {
    if (!sourceFiles.actXlsxBuffer) return generateActFallback();
    return JSZip.loadAsync(sourceFiles.actXlsxBuffer).then(editActBuffer).catch(function () {
      /* Загруженный акт оказался битым — собираем по чистому шаблону. */
      sourceFiles.actXlsxBuffer = null;
      return generateActFallback();
    });
  }

  function variantForEquipment() {
    var keys = state.equipment.map(function (item) {
      return item.type;
    });
    if (keys.indexOf('grpsh') !== -1) return 'grpsh';
    if (keys.indexOf('plate') !== -1) return 'pg4';
    return 'vp4';
  }

  function spravkaRows(variant) {
    var rows = [];
    var withKey = function (key) {
      return state.equipment.filter(function (item) {
        return item.type === key;
      })[0];
    };
    var push = function (key, override) {
      var catalog = CATALOG_BY_KEY[key];
      var item = withKey(key);
      if (!item) return;
      rows.push({
        work: (override && override.work) || catalog.work,
        eq: (override && override.eq) || catalog.eq,
        unit: catalog.unit || 'шт.',
        qty: item.qty || 1,
        tariff: catalog.tariffs[variant] || ''
      });
    };

    if (variant === 'grpsh') {
      push('grpsh');
      return rows;
    }

    if (variant === 'pg4') {
      push('plate');
      push('boiler');
      push('panel');
      push('vpg');
      /* ПГ-4 — справка без учёта газового счётчика: строку счётчика не добавляем. */
      var pipeline = withKey('pipeline');
      rows.push({
        work: 'Техническое обслуживание внутридомового газопровода в жилом доме',
        eq: 'Газопровод',
        unit: 'шт.',
        qty: (pipeline && pipeline.qty) || 1,
        tariff: '10.24.'
      });
      return rows;
    }

    push('panel');
    push('boiler');
    push('vpg');
    push('meter', { work: 'Техническое обслуживание узла учета газа', eq: 'Счетчик газовый' });
    var pipe = withKey('pipeline');
    rows.push({
      work: 'Техническое обслуживание внутриквартирной газовой разводки.',
      eq: 'Газопровод, счетчик газовый',
      unit: 'шт.',
      qty: (pipe && pipe.qty) || 1,
      tariff: '10.23.'
    });
    return rows;
  }

  function generateSpravkaFor(variant) {
    return loadWorkbook(TEMPLATES[variant]).then(function (wb) {
      var ws = mainSheet(wb);
      var owner = cleanName(state.owner);
      var address = cleanName(state.address);
      var contract = cleanName(state.contract);

      setCell(ws, 'A3', contract ? 'Договор №' + contract : 'Договор №_____________________');

      if (variant === 'grpsh') {
        setCell(ws, 'A4', '  Абонент: ' + owner + '  Потребитель:                  ' + (state.objectType || 'жилой дом') + '   Адрес : ' + address);
      } else {
        setCell(ws, 'A5', 'Платильщик: ' + owner + ' Потребитель:      ' + (state.objectType || 'жилой дом') + '     Адрес: ' + address);
      }

      var rows = spravkaRows(variant);
      var dataStart = variant === 'grpsh' ? 8 : 10;
      var footerRow = variant === 'grpsh' ? 21 : variant === 'pg4' ? 18 : 17;
      var templateStyleRow = dataStart;

      /* Сохраняем стили шаблонной строки, чтобы новые строки были такими же. */
      var styles = {};
      ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S'].forEach(function (col) {
        var cell = ws.getCell(col + templateStyleRow);
        styles[col] = {
          font: cell.font ? JSON.parse(JSON.stringify(cell.font)) : undefined,
          alignment: cell.alignment ? JSON.parse(JSON.stringify(cell.alignment)) : undefined,
          border: cell.border ? JSON.parse(JSON.stringify(cell.border)) : undefined,
          fill: cell.fill ? JSON.parse(JSON.stringify(cell.fill)) : undefined,
          numFmt: cell.numFmt
        };
      });

      var availableRows = footerRow - dataStart - 1;
      var insertCount = Math.max(0, rows.length - availableRows);
      if (insertCount > 0) {
        ws.spliceRows(footerRow, 0, new Array(insertCount));
        footerRow += insertCount;
      }

      for (var r = dataStart; r < footerRow; r++) {
        var row = ws.getRow(r);
        row.height = 24;
        for (var c = 0; c < 19; c++) {
          var col = String.fromCharCode(65 + c);
          var cell = row.getCell(c + 1);
          cell.value = '';
          var st = styles[col];
          if (st) {
            if (st.font) cell.font = JSON.parse(JSON.stringify(st.font));
            if (st.alignment) cell.alignment = JSON.parse(JSON.stringify(st.alignment));
            if (st.border) cell.border = JSON.parse(JSON.stringify(st.border));
            if (st.fill) cell.fill = JSON.parse(JSON.stringify(st.fill));
            if (st.numFmt) cell.numFmt = st.numFmt;
          }
        }
      }

      rows.forEach(function (rowData, index) {
        var row = ws.getRow(dataStart + index);
        row.getCell(1).value = index + 1;
        row.getCell(2).value = rowData.work;
        row.getCell(3).value = rowData.eq;
        row.getCell(4).value = rowData.unit;
        row.getCell(5).value = rowData.qty;
        row.getCell(6).value = rowData.tariff || '';
        row.getCell(7).value = 1;
      });

      if (variant === 'grpsh') {
        setCell(ws, 'A' + footerRow, 'Представитель предприятия:______________________________________ ' + owner);
      } else {
        setCell(ws, 'A' + footerRow, 'Абонент:__________________________________________' + owner);
      }

      return wb.xlsx.writeBuffer().then(function (buffer) {
        var names = {
          grpsh: 'Справка ТО ГРПШ.xlsx',
          pg4: 'Справка ТО ПГ-4.xlsx',
          vp4: 'Справка ТО ВП-4.xlsx'
        };
        return { buffer: buffer, name: names[variant], variant: variant };
      });
    });
  }

  function householdVariant() {
    var keys = state.equipment.map(function (item) { return item.type; });
    if (keys.indexOf('plate') !== -1) return 'pg4';
    return 'vp4';
  }

  /* Комплект справок: если в доме есть ГРПШ и бытовое оборудование — нужны
     две справки (на ГРПШ и на ВДГО), как и делают отдельными карточками. */
  function generateSpravkas() {
    var keys = state.equipment.map(function (item) { return item.type; });
    var hasGrpsh = keys.indexOf('grpsh') !== -1;
    var hasHousehold = keys.some(function (key) {
      return ['plate', 'panel', 'boiler', 'vpg', 'meter', 'pipeline'].indexOf(key) !== -1;
    });
    var variants = [];
    if (hasGrpsh) variants.push('grpsh');
    if (!hasGrpsh || hasHousehold) variants.push(householdVariant());
    if (!variants.length) variants.push(householdVariant());
    return Promise.all(variants.map(generateSpravkaFor));
  }

  function generateSpravka() {
    return generateSpravkas().then(function (list) {
      return list[0];
    });
  }

  /* ---------------------------------------------------------------- схема SVG */
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function buildSchemeSvg() {
    var owner = cleanName(state.owner);
    var address = cleanName(state.address);
    var eq = state.equipment.filter(function (item) {
      return item.type !== 'pipeline';
    });
    var hasGrpsh = state.equipment.some(function (item) {
      return item.type === 'grpsh';
    });
    var meter = state.equipment.filter(function (item) {
      return item.type === 'meter';
    })[0];

    var W = 1200;
    var H = 820;
    var out = [];
    out.push('<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '">');
    out.push('<defs><style>');
    out.push('.t{font-family:Inter,Arial,sans-serif;fill:#111}.ttl{font-size:26px;font-weight:700}.sub{font-size:13px;fill:#444}.ln{stroke:#111;stroke-width:2.2;fill:none}.lbl{font-size:12px;fill:#222}.small{font-size:11px;fill:#555}.eq{font-size:12px;font-weight:600;fill:#111}.eqm{font-size:10.5px;fill:#555}');
    out.push('</style></defs>');
    out.push('<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="#ffffff"/>');
    out.push('<text x="60" y="64" class="ttl">СХЕМА ГАЗОПРОВОДА</text>');
    out.push('<text x="60" y="90" class="sub">' + esc(address || 'Адрес не указан') + '</text>');
    out.push('<text x="60" y="110" class="sub">Владелец: ' + esc(owner || '—') + '</text>');
    out.push('<text x="940" y="64" class="sub">' + esc(state.date || '') + '</text>');

    /* Легенда */
    var legendY = H - 60;
    out.push('<line x1="60" y1="' + legendY + '" x2="120" y2="' + legendY + '" stroke="#1d4ed8" stroke-width="3"/>');
    out.push('<text x="128" y="' + (legendY + 4) + '" class="small">сети ООО «Газпром газораспределение Волгоград» (техническая эксплуатация)</text>');
    out.push('<line x1="60" y1="' + (legendY + 18) + '" x2="120" y2="' + (legendY + 18) + '" stroke="#dc2626" stroke-width="3"/>');
    out.push('<text x="128" y="' + (legendY + 22) + '" class="small">обслуживается по договору на техническое обслуживание</text>');
    out.push('<line x1="60" y1="' + (legendY + 36) + '" x2="120" y2="' + (legendY + 36) + '" stroke="#15803d" stroke-width="3"/>');
    out.push('<text x="128" y="' + (legendY + 40) + '" class="small">обслуживается по договору на техническую эксплуатацию</text>');

    /* Точка подключения */
    out.push('<circle cx="120" cy="620" r="10" class="ln"/>');
    out.push('<text x="70" y="655" class="lbl">Точка подключения</text>');

    /* Наружный газопровод: синий */
    out.push('<path d="M130 620 H320 V460 H470" stroke="#1d4ed8" stroke-width="3" fill="none"/>');
    out.push('<text x="250" y="600" class="small">наружный газопровод</text>');
    if (state.pipes.overground) out.push('<text x="250" y="585" class="small">' + esc(state.pipes.overground) + '</text>');

    var houseX = 540;
    var houseY = 230;
    var houseW = 560;
    var houseH = 380;

    /* ГРПШ */
    if (hasGrpsh) {
      out.push('<rect x="330" y="430" width="170" height="60" rx="4" class="ln"/>');
      out.push('<text x="345" y="455" class="eq">ГРПШ</text>');
      var grpsh = state.equipment.filter(function (item) { return item.type === 'grpsh'; })[0];
      out.push('<text x="345" y="473" class="eqm">' + esc((grpsh && grpsh.model) || '') + '</text>');
    }

    /* Дом */
    out.push('<rect x="' + houseX + '" y="' + houseY + '" width="' + houseW + '" height="' + houseH + '" rx="6" class="ln"/>');
    out.push('<text x="' + (houseX + 20) + '" y="' + (houseY + 30) + '" class="eq">Жилой дом (граница)</text>');

    /* Ввод и внутренний газопровод: красный */
    out.push('<path d="M470 460 H' + houseX + ' V' + (houseY + 70) + '" stroke="#dc2626" stroke-width="3" fill="none"/>');
    out.push('<text x="480" y="450" class="small">ввод</text>');
    if (state.pipes.input) out.push('<text x="480" y="435" class="small">' + esc(state.pipes.input) + '</text>');

    var busX = houseX + 70;
    var busTop = houseY + 90;
    var busBottom = houseY + houseH - 70;
    out.push('<path d="M' + busX + ' ' + busTop + ' V' + busBottom + '" stroke="#dc2626" stroke-width="3" fill="none"/>');
    if (state.pipes.internal) out.push('<text x="' + (busX + 12) + '" y="' + (busTop + 18) + '" class="small">' + esc(state.pipes.internal) + '</text>');

    /* Узел учёта */
    if (meter) {
      out.push('<rect x="' + (houseX + 250) + '" y="' + (houseY + 45) + '" width="160" height="46" rx="4" class="ln"/>');
      out.push('<text x="' + (houseX + 262) + '" y="' + (houseY + 65) + '" class="eq">Узел учёта газа</text>');
      out.push('<text x="' + (houseX + 262) + '" y="' + (houseY + 82) + '" class="eqm">' + esc(meter.model || '') + '</text>');
      out.push('<path d="M' + (houseX + 250) + ' ' + (houseY + 70) + ' H' + busX + '" stroke="#dc2626" stroke-width="2.4" fill="none"/>');
    }

    /* Оборудование слева и справа от вертикальной шины */
    var appliances = eq.filter(function (item) {
      return item.type !== 'grpsh' && item.type !== 'meter';
    });
    var boxW = 180;
    var boxH = 58;
    var gap = 14;
    var startY = busTop + 10;
    appliances.forEach(function (item, index) {
      var side = index % 2 === 0 ? -1 : 1;
      var left = side < 0 ? houseX + 20 : houseX + 330;
      var top = startY + Math.floor(index / 2) * (boxH + gap);
      if (top + boxH > houseY + houseH - 20) top = houseY + houseH - 20 - boxH;
      out.push('<rect x="' + left + '" y="' + top + '" width="' + boxW + '" height="' + boxH + '" rx="4" class="ln"/>');
      var catalog = CATALOG_BY_KEY[item.type] || {};
      out.push('<text x="' + (left + 10) + '" y="' + (top + 22) + '" class="eq">' + esc(catalog.label || item.type) + '</text>');
      out.push('<text x="' + (left + 10) + '" y="' + (top + 40) + '" class="eqm">' + esc((item.model || catalog.hint || '') + ' · ' + (item.qty || 1) + ' шт.') + '</text>');
      var portX = side < 0 ? left + boxW : left;
      var portY = top + boxH / 2;
      out.push('<path d="M' + busX + ' ' + portY + ' H' + portX + '" stroke="#dc2626" stroke-width="2" fill="none"/>');
    });
    if (!appliances.length) {
      out.push('<text x="' + (houseX + 220) + '" y="' + (houseY + 200) + '" class="small">Оборудование не указано</text>');
    }

    out.push('</svg>');
    return out.join('');
  }

  /* ---------------------------------------------------------------- генерация */
  function showFiles(items) {
    if (!els.files) return;
    els.files.textContent = '';
    items.forEach(function (item) {
      els.files.appendChild(
        h('div', { className: 'vdgo-file' }, [
          h('span', { className: 'vdgo-file-name', text: item.name }),
          h('span', { className: 'vdgo-file-size', text: (item.blob.size / 1024).toFixed(0) + ' КБ' })
        ])
      );
    });
  }

  function generateAll(withZip) {
    if (!state.address || !state.owner) {
      setStatus('Заполните адрес и ФИО владельца', 'err');
      return;
    }
    setStatus('Собираю документы…');
    var zip = new JSZip();
    var folder = zip.folder(cleanName(state.address) || 'Раздел границ');
    var items = [];

    Promise.all([generateAct(), generateSpravkas(), Promise.resolve(buildSchemeSvg())])
      .then(function (results) {
        var actBuffer = results[0];
        var spravkas = results[1];
        var svg = results[2];

        var actName = 'Акт раздела границ.xlsx';
        var svgName = 'Схема газопровода.svg';
        var vsdxName = 'Схема газопровода.vsdx';

        folder.file(actName, actBuffer);
        items.push({ name: actName, blob: new Blob([actBuffer], { type: 'application/octet-stream' }) });
        spravkas.forEach(function (spravka) {
          folder.file(spravka.name, spravka.buffer);
          items.push({ name: spravka.name, blob: new Blob([spravka.buffer], { type: 'application/octet-stream' }) });
        });
        if (sourceFiles.vsdxBuffer) {
          folder.file(vsdxName, sourceFiles.vsdxBuffer);
          items.push({ name: vsdxName, blob: new Blob([sourceFiles.vsdxBuffer], { type: 'application/octet-stream' }) });
        } else {
          folder.file(svgName, svg);
          items.push({ name: svgName, blob: new Blob([svg], { type: 'image/svg+xml' }) });
        }
        if (photos.length) {
          var photoFolder = folder.folder('Фото');
          photos.forEach(function (photo, index) {
            var ext = (photo.file.name.split('.').pop() || 'jpg').toLowerCase();
            photoFolder.file('Фото ' + (index + 1) + '.' + ext, photo.file);
          });
        }
        if (sourceFiles.vsd || sourceFiles.xls) {
          var sources = folder.folder('Исходники');
          if (sourceFiles.vsd) sources.file(sourceFiles.vsd.name || 'Чертёж.vsd', sourceFiles.vsd);
          if (sourceFiles.xls) sources.file(sourceFiles.xls.name || 'Акт.xls', sourceFiles.xls);
        }

        showFiles(items);

        if (sourceFiles.vsdxBuffer) {
          els.preview.hidden = true;
          els.preview.innerHTML = '';
        } else {
          els.preview.hidden = false;
          els.preview.innerHTML = svg;
        }

        if (withZip) {
          return zip.generateAsync({ type: 'blob' }).then(function (blob) {
            downloadBlob(blob, fileBase() + ' — комплект документов.zip');
            var note = sourceFiles.actXlsxBuffer
              ? 'Комплект готов: акт с чертежом на обороте, справки, точный чертёж Visio'
              : sourceFiles.vsdxBuffer
                ? 'Комплект готов: акт со схемой на обороте, справки и точный чертёж Visio отдельным файлом'
                : 'Комплект готов: акт, справки и схема; для точного чертежа на обороте загрузите акт в .xlsx';
            setStatus(note, 'ok');
          });
        }
        setStatus('Документы готовы', 'ok');
      })
      .catch(function (error) {
        setStatus('Ошибка: ' + (error && error.message ? error.message : error), 'err');
      });
  }

  /* ---------------------------------------------------------------- показ */
  function showScreen() {
    var el = ensureScreen();
    el.hidden = false;
    positionScreen();
    if (window.innerWidth <= 899) {
      /* На телефоне главный экран при прокрутке не нужен, но верхняя полоса
         остаётся — экран встаёт под неё по CSS. */
    }
    setStatus('');
  }

  function hideScreen() {
    if (screen) screen.hidden = true;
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

  function render() {
    if (!screen) return;
    els.address.value = state.address || '';
    els.owner.value = state.owner || '';
    els.contract.value = state.contract || '';
    els.date.value = state.date || '';
    els.objectType.value = state.objectType || 'жилой дом';
    screen.querySelectorAll('[data-pipe]').forEach(function (el) {
      el.value = state.pipes[el.getAttribute('data-pipe')] || '';
    });
    renderEquipment();
    renderPhotos();
    renderChips(state.detected.length ? { equipment: state.detected, owner: state.owner, address: state.address } : null);
  }

  /* ------------------------------------------------------------------ события */
  function isBoundariesLabel(text) {
    return String(text || '').trim().indexOf('Раздел границ') === 0;
  }

  document.addEventListener(
    'click',
    function (event) {
      var button = event.target && event.target.closest ? event.target.closest('button') : null;
      if (!button) return;
      var text = String(button.textContent || '').trim();
      if (isBoundariesLabel(text)) {
        showScreen();
        return;
      }
      /* Любой другой раздел меню — прячем экран границ. */
      if (button.closest && button.closest('#root > div > div.h-9')) hideScreen();
    },
    true
  );

  window.addEventListener('resize', positionScreen);
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && screen && !screen.hidden) hideScreen();
  });

  /* Если приложение перерисовало каркас — экран остаётся в body; пересчитываем
     позицию, чтобы он не перекрывал сайдбар. */
  setInterval(positionScreen, 1500);

  window.__vdgoBoundaries = {
    show: showScreen,
    hide: hideScreen,
    state: state
  };
})();
