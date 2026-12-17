/* =============================================================================
   ВДГО Мастер — «Акт ТО» (раздел «Рабочий день»)
   -----------------------------------------------------------------------------
   Заполняет пустографку «Акт Пустографка.docx» по ценам «Центы то вдго 2026»:
     • адрес собирается из полей «ул. / д. / кв.»;
     • кнопки «Вид оборудования» (ПГ-4, ВК, ОК, …) добавляют позиции в таблицу;
     • суммы считаются до копеек, НДС 22% выделяется;
     • «Аванс» / «Долг» — две кнопки, сумма подставляется равной стоимости ТО;
     • сотрудники ищутся по ФИО из табельных номеров и вписываются как
       «Ю.Г Бастеев сл-рь 4р. ЭРГО»;
     • звёздочки в пустографке заменяются данными, ФИО и должности на второй
       странице подчёркиваются, вёрстка и две страницы сохраняются;
     • «Сохранить» фиксирует акт, только после этого доступны скачивание и
       печать; «Сброс» очищает форму для следующего акта без перезагрузки.
   Кнопка «Печать» просит локальный сервер (Word) сделать PDF; на статическом
   хостинге акт просто скачивается в .docx.
   ============================================================================= */
(function () {
  'use strict';

  var TEMPLATE = './assets/templates/workday-act.docx';
  var DATA = window.VDGO_WORKDAY_DATA || { tariffs: [], staff: [] };
  var TARIFFS = DATA.tariffs || [];
  var STAFF = (DATA.staff || []).filter(function (person) {
    return person && person.slaver;
  });
  var STREETS = Array.isArray(window.VDGO_WORKDAY_STREETS) ? window.VDGO_WORKDAY_STREETS : [];
  /* Улицы, которые чаще всего встречаются в заявках, — показываем первыми. */
  var POPULAR_STREETS = [
    'Николая Отрады', 'Менделеева', 'Академика Павлова', 'Луговского', 'Ополченская',
    'Костычева', 'Тракторостроителей', 'Генерала Штеменко', 'Хользунова',
    'Рихарда Зорге', 'Маршала Еременко', 'Кастерина', 'Кравченко', 'Луконина',
    'Менжинского', 'Новоремесленная', 'Олега Кошевого', 'Очаковская', 'Пельше',
    'Поддубного', 'Слуцкая', 'Таращанцев', 'Германа Титова', 'Хибинская', 'Быкова',
    'Белинского', 'Богунская', 'Вершинина', 'Депутатская', 'Короткая',
    'Северный Городок', '1-я Спортивная', 'Проспект Ленина'
  ];
  var DRAFT_KEY = 'vdgo_workday_draft_v2';
  var OLD_DRAFT_KEY = 'vdgo_workday_draft_v1';
  var W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  var XML_NS = 'http://www.w3.org/XML/1998/namespace';
  var MONTHS = [
    'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
    'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'
  ];
  var MONTHS_NOM = [
    'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
    'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'
  ];
  var WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

  var screen = null;
  var els = {};
  var fieldEls = {};
  var busy = false;
  var savedSnapshot = null;
  var calView = null;
  var calendarOpen = false;
  var calendarMode = 'month';
  var CAL_YEAR_BACK = 6;
  var CAL_YEAR_FORWARD = 9;
  var streetMatches = [];
  var streetActive = -1;

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function todayISO() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function nowHM() {
    var d = new Date();
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function defaultState() {
    return {
      account: '',
      date: todayISO(),
      time: nowHM(),
      street: '',
      house: '',
      flat: '',
      customer: '',
      phone: '',
      phone2: '',
      contractNo: '',
      contractDate: '',
      staff: [],
      items: [],
      payMode: '',
      payAmount: '',
      payAuto: true
    };
  }

  function cleanStreet(value) {
    return String(value == null ? '' : value).trim().replace(/^(?:ул\.?|улица)\s*/i, '');
  }

  function cleanHouse(value) {
    return String(value == null ? '' : value).trim().replace(/^(?:д\.?|дом)\s*/i, '');
  }

  function cleanFlat(value) {
    return String(value == null ? '' : value).trim().replace(/^(?:кв\.?|квартира)\s*/i, '');
  }

  /* Проспект / переулок / проезд / бульвар / шоссе: в адресе не добавляем «ул.»,
     а в поле адреса скрываем префикс «ул.». */
  function typedStreet(street) {
    return /^(?:проспект|пр-т|переулок|пер\.?|проезд|бульвар|б-р|шоссе|тупик)(?:\s|$)/i.test(String(street || '').trim());
  }

  function addressFull(st) {
    var street = cleanStreet(st.street);
    var house = cleanHouse(st.house);
    var flat = cleanFlat(st.flat);
    if (!street && !house) return '';
    return (typedStreet(street) ? '' : 'ул. ') + street + ' д. ' + house + (flat ? ' кв. ' + flat : '');
  }

  function parseAddressString(raw) {
    var s = String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim();
    if (!s) return { street: '', house: '', flat: '' };
    var m = s.match(/^(?:ул\.?|улица)?\s*(.*?)\s+(?:д\.?|дом)?\s*([0-9][0-9A-Za-zА-Яа-яЁё\/\-]*)(?:\s+(?:кв\.?|квартира)?\s*([0-9][0-9A-Za-zА-Яа-яЁё\/\-]*))?$/i);
    if (m && m[1] && m[2]) {
      return { street: m[1].trim(), house: m[2], flat: (m[3] || '').trim() };
    }
    return { street: s, house: '', flat: '' };
  }

  function normalizeState(input) {
    var base = defaultState();
    if (!input || typeof input !== 'object') return base;
    Object.keys(base).forEach(function (key) {
      if (input[key] !== undefined && input[key] !== null) base[key] = input[key];
    });
    if (!base.street && !base.house && input.address) {
      var parsed = parseAddressString(input.address);
      base.street = parsed.street;
      base.house = parsed.house;
      base.flat = parsed.flat;
    }
    base.street = cleanStreet(base.street);
    base.house = cleanHouse(base.house);
    base.flat = cleanFlat(base.flat);
    base.staff = (Array.isArray(base.staff) ? base.staff : []).filter(function (fio) {
      return STAFF.some(function (person) { return person.fio === fio; });
    });
    base.items = (Array.isArray(base.items) ? base.items : [])
      .filter(function (item) {
        return item && TARIFFS.some(function (t) { return t.kind === item.kind; });
      })
      .map(function (item) {
        return { kind: item.kind, qty: Math.max(1, parseInt(item.qty, 10) || 1), model: item.model || '' };
      });
    if (base.payMode !== 'advance' && base.payMode !== 'debt') base.payMode = '';
    return base;
  }

  function loadWorkday() {
    var base = defaultState();
    var saved = null;
    try {
      var raw = localStorage.getItem(DRAFT_KEY) || localStorage.getItem(OLD_DRAFT_KEY);
      if (!raw) return { state: base, saved: null };
      var parsed = JSON.parse(raw);
      if (parsed && parsed.state && typeof parsed.state === 'object') {
        base = normalizeState(parsed.state);
        if (parsed.saved && parsed.saved.state && typeof parsed.saved.state === 'object') {
          saved = {
            state: normalizeState(parsed.saved.state),
            savedAt: parsed.saved.savedAt || null
          };
        }
      } else {
        base = normalizeState(parsed);
      }
    } catch (e) {}
    return { state: base, saved: saved };
  }

  var loadedWorkday = loadWorkday();
  var state = loadedWorkday.state;
  savedSnapshot = loadedWorkday.saved;

  function saveDraft() {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ state: state, saved: savedSnapshot }));
    } catch (e) {}
  }

  /* ------------------------------------------------------------------ утилиты */
  function tariffByKind(kind) {
    for (var i = 0; i < TARIFFS.length; i++) if (TARIFFS[i].kind === kind) return TARIFFS[i];
    return null;
  }

  function staffByFio(fio) {
    for (var i = 0; i < STAFF.length; i++) if (STAFF[i].fio === fio) return STAFF[i];
    return null;
  }

  function shortName(fio) {
    var parts = String(fio || '').replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim().split(' ').slice(0, 3);
    if (!parts[0]) return '';
    if (parts.length === 1) return parts[0];
    var surname = parts[0];
    var initials = parts.slice(1).map(function (part) {
      return part ? part.charAt(0).toUpperCase() : '';
    }).filter(Boolean).join('.');
    return initials ? initials + ' ' + surname : surname;
  }

  function rankShort(rank) {
    var m = String(rank || '').match(/\d+/);
    return m ? m[0] + 'р.' : '';
  }

  function staffRole(person) {
    var rank = rankShort(person && person.rank);
    return 'сл-рь' + (rank ? ' ' + rank : '') + ' ЭРГО';
  }

  function staffLabel(person) {
    return shortName(person.fio) + ' ' + staffRole(person);
  }

  function money(cents) {
    var n = Math.round(cents);
    var sign = n < 0 ? '-' : '';
    n = Math.abs(n);
    var rub = Math.floor(n / 100);
    var kop = n % 100;
    var s = String(rub).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    return sign + s + ',' + pad2(kop);
  }

  function parseMoney(text) {
    var s = String(text == null ? '' : text).replace(/\s+/g, '').replace(',', '.').replace(/[^\d.\-]/g, '');
    if (!s || s === '-' || s === '.') return 0;
    var value = Number(s);
    if (!isFinite(value)) return 0;
    return Math.round(value * 100);
  }

  function parseISO(iso) {
    var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }

  function dateLong(iso, time) {
    var d = parseISO(iso) || new Date();
    return '("' + pad2(d.getDate()) + '" ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear() + ' г. ' + (time || '') + ')';
  }

  function dateShort(iso) {
    var d = parseISO(iso);
    if (!d) return '';
    return pad2(d.getDate()) + '.' + pad2(d.getMonth() + 1) + '.' + d.getFullYear();
  }

  function selectedStaffFor(st) {
    return st.staff.map(staffByFio).filter(Boolean);
  }

  function totalsFor(st) {
    var total = 0;
    st.items.forEach(function (item) {
      var tariff = tariffByKind(item.kind);
      if (!tariff) return;
      var price = Math.round(Number(tariff.price) * 100);
      total += price * (parseInt(item.qty, 10) || 1);
    });
    var advance = st.payMode === 'advance' ? parseMoney(st.payAmount) : 0;
    var debt = st.payMode === 'debt' ? parseMoney(st.payAmount) : 0;
    var pay = Math.max(0, total - advance + debt);
    var vat = Math.round((total * 22) / 122);
    return {
      total: total,
      vat: vat,
      advance: advance,
      debt: debt,
      pay: pay,
      overpay: st.payMode === 'advance' && advance > total
    };
  }

  function totals() {
    return totalsFor(state);
  }

  function cloneState(st) {
    return JSON.parse(JSON.stringify(st));
  }

  function savedState() {
    return savedSnapshot && savedSnapshot.state ? savedSnapshot.state : null;
  }

  function formatSavedAt(iso) {
    var d = iso ? new Date(iso) : null;
    if (!d || isNaN(d.getTime())) return '';
    return pad2(d.getDate()) + '.' + pad2(d.getMonth() + 1) + '.' + d.getFullYear() + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  /* -------------------------------------------------------------------- экран */
  function iconAct() {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3.2" y="1.8" width="9.6" height="12.4" rx="2"/><path d="M5.6 5.2h4.8M5.6 7.8h3.2"/><path d="m8.4 11 1.2 1.2 2.2-2.4"/></svg>';
  }

  function iconDownload() {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2.2v7.2"/><path d="m4.8 6.6 3.2 3.2 3.2-3.2"/><path d="M2.6 13.4h10.8"/></svg>';
  }

  function iconPrint() {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.4 5.4V2.4h7.2v3"/><rect x="2.4" y="5.4" width="11.2" height="5.6" rx="1.4"/><path d="M4.4 9.4h7.2v4.2H4.4z"/></svg>';
  }

  function iconCalendar() {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><rect x="2.2" y="3.2" width="11.6" height="10.4" rx="2"/><path d="M2.2 6.2h11.6M5.2 1.8v2.3M10.8 1.8v2.3"/></svg>';
  }

  function iconSave() {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 2.4h8l2 2v9.2H3z"/><path d="M5.2 2.4v3.8h5V2.4M5.4 13.2V9.4h5.2v3.8"/></svg>';
  }

  function iconReset() {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.2 6.4A5.4 5.4 0 1 1 3.9 11"/><path d="M3 2.8v3.8h3.8"/></svg>';
  }

  function iconChevron(direction) {
    var path = direction === 'left' ? 'M9.8 3.6 5.4 8l4.4 4.4' : 'M6.2 3.6 10.6 8l-4.4 4.4';
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="' + path + '"/></svg>';
  }

  function field(label, required, control) {
    return (
      '<label class="vdgo-wd-field"><span class="vdgo-wd-label">' +
      label + (required ? ' <b>*</b>' : '') +
      '</span>' + control + '</label>'
    );
  }

  function input(attrs) {
    return '<input class="vdgo-wd-input" ' + attrs + ' />';
  }

  function ensureScreen() {
    if (screen && document.body.contains(screen)) return screen;
    screen = document.createElement('div');
    screen.className = 'vdgo-wd';
    screen.hidden = true;
    screen.innerHTML = [
      '<div class="vdgo-wd-head"><span class="vdgo-wd-head-icon">' + iconAct() + '</span>',
      '  <div><div class="vdgo-wd-title">Акт ТО</div>',
      '  <div class="vdgo-wd-sub">Рабочий день · акт сдачи-приёмки работ ТО ВДГО · цены 2026</div></div></div>',
      '<div class="vdgo-wd-body"><div class="vdgo-wd-cols">',
      '  <div>',
      '    <div class="vdgo-wd-card">',
      '      <div class="vdgo-wd-card-title">Объект и заказчик <span class="vdgo-wd-hint">данные из заявки</span></div>',
      '      <div class="vdgo-wd-field"><span class="vdgo-wd-label">Адрес выполнения работ <b>*</b></span>',
      '        <div class="vdgo-wd-addr-wrap">',
      '          <div class="vdgo-wd-addr">',
      '            <label class="vdgo-wd-addr-part"><span class="vdgo-wd-addr-prefix" data-role="street-prefix">ул.</span><input class="vdgo-wd-input" data-f="street" placeholder="Начните писать: Николая…" autocomplete="off" /></label>',
      '            <label class="vdgo-wd-addr-part"><span class="vdgo-wd-addr-prefix">д.</span><input class="vdgo-wd-input" data-f="house" placeholder="1" autocomplete="off" /></label>',
      '            <label class="vdgo-wd-addr-part"><span class="vdgo-wd-addr-prefix">кв.</span><input class="vdgo-wd-input" data-f="flat" placeholder="2" autocomplete="off" /></label>',
      '          </div>',
      '          <div class="vdgo-wd-street-suggest" data-role="street-suggest" hidden></div>',
      '        </div>',
      '        <div class="vdgo-wd-addr-preview" data-role="addr-preview"></div>',
      '      </div>',
      field('ФИО Заказчика', true, input('data-f="customer" placeholder="Иванов Иван Иванович"')),
      '      <div class="vdgo-wd-row3">',
      field('Телефон', false, input('data-f="phone" placeholder="+7 900 000-00-00"')),
      field('Доп. телефон', false, input('data-f="phone2"')),
      field('Лицевой счёт', false, input('data-f="account" placeholder="3000001234"')),
      '      </div>',
      '    </div>',
      '    <div class="vdgo-wd-card">',
      '      <div class="vdgo-wd-card-title">Документ <span class="vdgo-wd-hint">договор</span></div>',
      '      <div class="vdgo-wd-row2">',
      field('Договор №', false, input('data-f="contractNo"')),
      '        <div class="vdgo-wd-field"><span class="vdgo-wd-label">Дата договора</span>',
      '          <div class="vdgo-wd-datewrap">',
      '            <button type="button" class="vdgo-wd-datebtn is-empty" data-role="contract-date" aria-haspopup="dialog" aria-expanded="false">',
      '              <span data-role="contract-date-text">дд.мм.гггг</span>' + iconCalendar(),
      '            </button>',
      '            <div class="vdgo-wd-cal" data-role="calendar" hidden></div>',
      '          </div>',
      '        </div>',
      '      </div>',
      '    </div>',
      '    <div class="vdgo-wd-card">',
      '      <div class="vdgo-wd-card-title">Сотрудники Исполнителя <span class="vdgo-wd-hint">поиск по ФИО из табельных номеров</span></div>',
      '      <div class="vdgo-wd-staff-search">',
      '        <input class="vdgo-wd-input" data-role="staff-search" placeholder="Начните писать фамилию: Бастеев, Усов…" autocomplete="off" />',
      '        <div class="vdgo-wd-suggest" data-role="staff-suggest" hidden></div>',
      '      </div>',
      '      <div class="vdgo-wd-chips" data-role="staff-chips"></div>',
      '    </div>',
      '  </div>',
      '  <div>',
      '    <div class="vdgo-wd-card">',
      '      <div class="vdgo-wd-card-title">Вид оборудования <span class="vdgo-wd-hint">нажмите — позиция уйдёт в акт</span></div>',
      '      <div class="vdgo-wd-eq-grid" data-role="eq-grid"></div>',
      '      <div class="vdgo-wd-items" data-role="items"></div>',
      '    </div>',
      '    <div class="vdgo-wd-card">',
      '      <div class="vdgo-wd-card-title">Оплата <span class="vdgo-wd-hint">долг или аванс</span></div>',
      '      <div class="vdgo-wd-pay-btns">',
      '        <button type="button" class="vdgo-wd-pay-btn" data-pay="debt">Долг</button>',
      '        <button type="button" class="vdgo-wd-pay-btn" data-pay="advance">Аванс</button>',
      '      </div>',
      '      <div class="vdgo-wd-pay-amount" data-role="pay-amount" hidden>',
      '        <label data-role="pay-label">Сумма, ₽</label>',
      '        <input class="vdgo-wd-input" data-role="pay-input" inputmode="decimal" placeholder="0,00" />',
      '      </div>',
      '      <div class="vdgo-wd-summary" data-role="summary">',
      '        <div class="vdgo-wd-sum-row"><span>Итого по акту</span><b data-role="sum-total">0,00 ₽</b></div>',
      '        <div class="vdgo-wd-sum-row vdgo-wd-sum-row--muted"><span>в том числе НДС 22%</span><b data-role="sum-vat">0,00 ₽</b></div>',
      '        <div class="vdgo-wd-sum-row" data-role="sum-payrow" hidden><span data-role="sum-paylabel">Аванс</span><b data-role="sum-payval">0,00 ₽</b></div>',
      '        <div class="vdgo-wd-sum-row vdgo-wd-sum-row--total"><span>Всего к оплате</span><b data-role="sum-pay">0,00 ₽</b></div>',
      '      </div>',
      '      <div class="vdgo-wd-warn" data-role="warn" hidden></div>',
      '    </div>',
      '    <div class="vdgo-wd-card">',
      '      <div class="vdgo-wd-card-title">Акт <span class="vdgo-wd-hint">сначала сохраните, затем скачивайте или печатайте</span></div>',
      '      <div class="vdgo-wd-actions">',
      '        <button type="button" class="vdgo-wd-btn" data-role="reset">' + iconReset() + 'Сброс</button>',
      '        <button type="button" class="vdgo-wd-btn vdgo-wd-btn--primary" data-role="save">' + iconSave() + '<span data-role="save-label">Сохранить</span></button>',
      '        <button type="button" class="vdgo-wd-btn" data-role="download" disabled>' + iconDownload() + 'Скачать акт (.docx)</button>',
      '        <button type="button" class="vdgo-wd-btn" data-role="print" disabled>' + iconPrint() + 'Печать</button>',
      '        <span class="vdgo-wd-status" data-role="status"></span>',
      '      </div>',
      '      <div class="vdgo-wd-doc-note">Заполните данные и нажмите «Сохранить» — только после этого станут доступны скачивание и печать. Дата, время и номер акта в акте не заполняются — остаются как в пустографке. «Сброс» очищает форму для следующего акта без перезагрузки страницы. Кнопка «Печать» открывает PDF в новой вкладке (нужен локальный запуск через start.bat с установленным Word); на GitHub Pages акт скачивается в .docx.</div>',
      '    </div>',
      '  </div>',
      '</div></div>'
    ].join('');
    document.body.appendChild(screen);

    els = {
      street: screen.querySelector('[data-f="street"]'),
      house: screen.querySelector('[data-f="house"]'),
      flat: screen.querySelector('[data-f="flat"]'),
      customer: screen.querySelector('[data-f="customer"]'),
      phone: screen.querySelector('[data-f="phone"]'),
      phone2: screen.querySelector('[data-f="phone2"]'),
      account: screen.querySelector('[data-f="account"]'),
      contractNo: screen.querySelector('[data-f="contractNo"]'),
      streetPrefix: screen.querySelector('[data-role="street-prefix"]'),
      streetSuggest: screen.querySelector('[data-role="street-suggest"]'),
      addrPreview: screen.querySelector('[data-role="addr-preview"]'),
      contractDateBtn: screen.querySelector('[data-role="contract-date"]'),
      contractDateText: screen.querySelector('[data-role="contract-date-text"]'),
      calendar: screen.querySelector('[data-role="calendar"]'),
      staffSearch: screen.querySelector('[data-role="staff-search"]'),
      staffSuggest: screen.querySelector('[data-role="staff-suggest"]'),
      staffChips: screen.querySelector('[data-role="staff-chips"]'),
      eqGrid: screen.querySelector('[data-role="eq-grid"]'),
      items: screen.querySelector('[data-role="items"]'),
      payAmount: screen.querySelector('[data-role="pay-amount"]'),
      payInput: screen.querySelector('[data-role="pay-input"]'),
      payLabel: screen.querySelector('[data-role="pay-label"]'),
      sumTotal: screen.querySelector('[data-role="sum-total"]'),
      sumVat: screen.querySelector('[data-role="sum-vat"]'),
      sumPayRow: screen.querySelector('[data-role="sum-payrow"]'),
      sumPayLabel: screen.querySelector('[data-role="sum-paylabel"]'),
      sumPayVal: screen.querySelector('[data-role="sum-payval"]'),
      sumPay: screen.querySelector('[data-role="sum-pay"]'),
      warn: screen.querySelector('[data-role="warn"]'),
      status: screen.querySelector('[data-role="status"]'),
      resetBtn: screen.querySelector('[data-role="reset"]'),
      saveBtn: screen.querySelector('[data-role="save"]'),
      saveLabel: screen.querySelector('[data-role="save-label"]'),
      downloadBtn: screen.querySelector('[data-role="download"]'),
      printBtn: screen.querySelector('[data-role="print"]')
    };

    bindForm();
    renderAll();
    return screen;
  }

  function applyStateToInputs() {
    Object.keys(fieldEls).forEach(function (key) {
      var el = fieldEls[key];
      if (el) el.value = state[key] || '';
    });
    renderAddressPreview();
    renderDateButton();
  }

  function bindForm() {
    fieldEls = {
      street: els.street,
      house: els.house,
      flat: els.flat,
      customer: els.customer,
      phone: els.phone,
      phone2: els.phone2,
      account: els.account,
      contractNo: els.contractNo
    };
    Object.keys(fieldEls).forEach(function (key) {
      var el = fieldEls[key];
      if (!el) return;
      el.addEventListener('input', function () {
        state[key] = el.value;
        markDirty();
        saveDraft();
        if (key === 'street' || key === 'house' || key === 'flat') renderAddressPreview();
      });
      el.addEventListener('change', function () {
        state[key] = el.value;
        markDirty();
        saveDraft();
        if (key === 'street' || key === 'house' || key === 'flat') renderAddressPreview();
      });
    });
    applyStateToInputs();

    els.street.addEventListener('input', renderStreetSuggestions);
    els.street.addEventListener('focus', renderStreetSuggestions);
    els.street.addEventListener('keydown', handleStreetKeydown);

    screen.querySelectorAll('[data-pay]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        togglePay(btn.getAttribute('data-pay'));
      });
    });

    els.payInput.addEventListener('input', function () {
      state.payAmount = els.payInput.value;
      state.payAuto = false;
      markDirty();
      saveDraft();
      updateTotals();
    });

    els.staffSearch.addEventListener('input', renderSuggestions);
    els.staffSearch.addEventListener('focus', renderSuggestions);
    els.staffSearch.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        var first = els.staffSuggest.querySelector('button');
        if (first) {
          event.preventDefault();
          addStaff(first.getAttribute('data-fio'));
        }
      } else if (event.key === 'Escape') {
        els.staffSuggest.hidden = true;
      }
    });
    document.addEventListener('mousedown', function (event) {
      if (els.staffSuggest && !els.staffSuggest.hidden) {
        if (event.target !== els.staffSearch && !els.staffSuggest.contains(event.target)) {
          els.staffSuggest.hidden = true;
        }
      }
      if (calendarOpen && els.calendar && !els.calendar.parentElement.contains(event.target)) {
        closeCalendar();
      }
      if (els.streetSuggest && !els.streetSuggest.hidden) {
        if (event.target !== els.street && !els.streetSuggest.contains(event.target)) {
          els.streetSuggest.hidden = true;
        }
      }
    });

    els.contractDateBtn.addEventListener('click', function () {
      toggleCalendar();
    });
    els.calendar.addEventListener('click', handleCalendarClick);

    els.resetBtn.addEventListener('click', resetAct);
    els.saveBtn.addEventListener('click', saveAct);
    els.downloadBtn.addEventListener('click', downloadAct);
    els.printBtn.addEventListener('click', printAct);
  }

  function renderAll() {
    renderAddressPreview();
    renderDateButton();
    renderEqButtons();
    renderItems();
    renderStaffChips();
    renderPayUi();
    updateTotals();
    updateActionState();
  }

  /* ------------------------------------------------ сохранение и сброс формы */
  function markDirty() {
    if (savedSnapshot) {
      savedSnapshot = null;
      setStatus('Есть несохранённые изменения — сохраните акт заново.', 'err');
    }
    updateActionState();
  }

  function hasEnteredData() {
    return !!(
      String(state.street || '').trim() ||
      String(state.house || '').trim() ||
      String(state.flat || '').trim() ||
      String(state.customer || '').trim() ||
      String(state.phone || '').trim() ||
      String(state.phone2 || '').trim() ||
      String(state.account || '').trim() ||
      String(state.contractNo || '').trim() ||
      String(state.contractDate || '').trim() ||
      state.staff.length ||
      state.items.length ||
      state.payMode
    );
  }

  function updateActionState() {
    if (!els.saveBtn) return;
    var saved = !!savedSnapshot;
    els.saveBtn.disabled = saved;
    els.saveLabel.textContent = saved ? 'Сохранено' : 'Сохранить';
    els.resetBtn.disabled = busy;
    els.downloadBtn.disabled = !saved || busy;
    els.printBtn.disabled = !saved || busy;
  }

  function showIdleStatus() {
    if (savedSnapshot) {
      var when = formatSavedAt(savedSnapshot.savedAt);
      setStatus('Акт сохранён' + (when ? ' ' + when : '') + '. Можно скачать или распечатать.', 'ok');
    } else {
      setStatus('Заполните данные и нажмите «Сохранить» — после этого откроются скачивание и печать.');
    }
  }

  function saveAct() {
    if (busy) return;
    closeCalendar();
    var missing = validate();
    if (missing.length) {
      setStatus('Заполните: ' + missing.join(', '), 'err');
      return;
    }
    state.date = todayISO();
    state.time = nowHM();
    savedSnapshot = {
      state: cloneState(state),
      savedAt: new Date().toISOString()
    };
    saveDraft();
    try { localStorage.removeItem(OLD_DRAFT_KEY); } catch (e) {}
    updateActionState();
    setStatus('Акт сохранён ' + formatSavedAt(savedSnapshot.savedAt) + '. Теперь можно скачать или распечатать.', 'ok');
  }

  function resetAct() {
    if (busy) return;
    var unsaved = !savedSnapshot && hasEnteredData();
    if (unsaved && !window.confirm('Сбросить форму? Несохранённые данные будут потеряны.')) return;
    doReset();
  }

  function doReset() {
    var fresh = defaultState();
    Object.keys(fresh).forEach(function (key) {
      state[key] = fresh[key];
    });
    savedSnapshot = null;
    closeCalendar();
    try {
      localStorage.removeItem(DRAFT_KEY);
      localStorage.removeItem(OLD_DRAFT_KEY);
    } catch (e) {}
    if (els.staffSearch) els.staffSearch.value = '';
    if (els.staffSuggest) els.staffSuggest.hidden = true;
    if (els.streetSuggest) els.streetSuggest.hidden = true;
    if (els.payInput) els.payInput.value = '';
    applyStateToInputs();
    renderAll();
    updateActionState();
    setStatus('Форма очищена — заполните данные для следующего акта.');
    var body = screen ? screen.querySelector('.vdgo-wd-body') : null;
    if (body) body.scrollTop = 0;
    if (els.street) {
      try { els.street.focus(); } catch (e) {}
    }
  }

  function renderAddressPreview() {
    if (!els.addrPreview) return;
    if (els.streetPrefix) els.streetPrefix.textContent = typedStreet(state.street) ? '' : 'ул.';
    if (!String(state.street || '').trim() && !String(state.house || '').trim()) {
      els.addrPreview.textContent = 'В акте: ул. … д. … кв. …';
      els.addrPreview.classList.add('is-empty');
      return;
    }
    els.addrPreview.classList.remove('is-empty');
    els.addrPreview.textContent = 'В акте: ' + addressFull(state);
  }

  /* ------------------------------------------------ подсказки улиц по районам */
  function normStreet(value) {
    return String(value == null ? '' : value)
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/[.,;:()"'«»]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function renderStreetSuggestions() {
    if (!els.streetSuggest) return;
    var q = normStreet(cleanStreet(els.street ? els.street.value : ''));
    if (!q) {
      els.streetSuggest.hidden = true;
      els.streetSuggest.innerHTML = '';
      streetMatches = [];
      streetActive = -1;
      return;
    }
    var tokens = q.split(' ');
    var scored = [];
    STREETS.forEach(function (name) {
      var norm = normStreet(name);
      if (!tokens.every(function (token) { return norm.indexOf(token) !== -1; })) return;
      var words = norm.split(' ');
      var rank = 2;
      if (norm.indexOf(q) === 0) rank = 0;
      else if (words.some(function (word) { return word.indexOf(q) === 0; })) rank = 1;
      else if (tokens.every(function (token) {
        return words.some(function (word) { return word.indexOf(token) === 0; });
      })) rank = 1;
      scored.push({ name: name, rank: rank });
    });
    scored.sort(function (a, b) {
      var pa = POPULAR_STREETS.indexOf(a.name);
      var pb = POPULAR_STREETS.indexOf(b.name);
      if ((pa >= 0) !== (pb >= 0)) return pa >= 0 ? -1 : 1;
      if (pa >= 0 && pb >= 0 && pa !== pb) return pa - pb;
      if (a.rank !== b.rank) return a.rank - b.rank;
      return a.name.localeCompare(b.name, 'ru');
    });
    streetMatches = scored.slice(0, 10).map(function (item) { return item.name; });
    streetActive = -1;
    els.streetSuggest.innerHTML = '';
    var head = document.createElement('div');
    head.className = 'vdgo-wd-street-head';
    head.textContent = 'Волгоград · Тракторозаводский и Краснооктябрьский районы';
    els.streetSuggest.appendChild(head);
    if (!streetMatches.length) {
      var none = document.createElement('div');
      none.className = 'vdgo-wd-empty';
      none.style.padding = '8px 9px';
      none.textContent = 'Не найдено — можно ввести вручную';
      els.streetSuggest.appendChild(none);
    }
    streetMatches.forEach(function (name, idx) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'vdgo-wd-street-item';
      btn.setAttribute('data-index', String(idx));
      btn.textContent = name;
      btn.addEventListener('click', function () { selectStreet(name); });
      els.streetSuggest.appendChild(btn);
    });
    els.streetSuggest.hidden = false;
  }

  function selectStreet(name) {
    state.street = name;
    if (els.street) els.street.value = name;
    markDirty();
    saveDraft();
    els.streetSuggest.hidden = true;
    renderAddressPreview();
    updateActionState();
    if (els.house) {
      try { els.house.focus(); } catch (e) {}
    }
  }

  function handleStreetKeydown(event) {
    if (event.key === 'Escape') {
      if (els.streetSuggest) els.streetSuggest.hidden = true;
      return;
    }
    if (!els.streetSuggest || els.streetSuggest.hidden || !streetMatches.length) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      var delta = event.key === 'ArrowDown' ? 1 : -1;
      streetActive = (streetActive + delta + streetMatches.length) % streetMatches.length;
      var buttons = els.streetSuggest.querySelectorAll('.vdgo-wd-street-item');
      Array.prototype.forEach.call(buttons, function (btn, idx) {
        btn.classList.toggle('is-active', idx === streetActive);
        if (idx === streetActive && btn.scrollIntoView) btn.scrollIntoView({ block: 'nearest' });
      });
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      var pick = streetActive >= 0 ? streetMatches[streetActive] : streetMatches[0];
      if (pick) selectStreet(pick);
    }
  }

  /* --------------------------------------------------- календарь даты договора */
  function renderDateButton() {
    if (!els.contractDateBtn) return;
    var text = state.contractDate ? dateShort(state.contractDate) : 'дд.мм.гггг';
    els.contractDateText.textContent = text;
    els.contractDateBtn.classList.toggle('is-empty', !state.contractDate);
    els.contractDateBtn.setAttribute('aria-expanded', calendarOpen ? 'true' : 'false');
  }

  function calendarYearRange(selected, today) {
    var nowYear = new Date().getFullYear();
    var min = nowYear - CAL_YEAR_BACK;
    var max = nowYear + CAL_YEAR_FORWARD;
    if (selected) {
      min = Math.min(min, selected.getFullYear());
      max = Math.max(max, selected.getFullYear());
    }
    if (today) {
      min = Math.min(min, today.getFullYear());
      max = Math.max(max, today.getFullYear());
    }
    return { min: min, max: max };
  }

  function renderCalendar() {
    if (!els.calendar) return;
    var view = calView || new Date();
    var y = view.getFullYear();
    var m = view.getMonth();
    var selected = parseISO(state.contractDate);
    var today = new Date();
    today.setHours(0, 0, 0, 0);
    var html = '';

    if (calendarMode === 'years') {
      var range = calendarYearRange(selected, today);
      html += '<div class="vdgo-wd-cal-head">';
      html += '<button type="button" class="vdgo-wd-cal-navbtn" data-cal-action="back" title="К месяцу" aria-label="К месяцу">' + iconChevron('left') + '</button>';
      html += '<div class="vdgo-wd-cal-title">Выберите год</div>';
      html += '<span class="vdgo-wd-cal-year-spacer"></span>';
      html += '</div>';
      html += '<div class="vdgo-wd-cal-years">';
      for (var year = range.min; year <= range.max; year++) {
        var yearCls = 'vdgo-wd-cal-year-btn';
        if (selected && selected.getFullYear() === year) yearCls += ' is-selected';
        if (today.getFullYear() === year) yearCls += ' is-today';
        html += '<button type="button" class="' + yearCls + '" data-year="' + year + '">' + year + '</button>';
      }
      html += '</div>';
      html += '<div class="vdgo-wd-cal-foot">';
      html += '<button type="button" class="vdgo-wd-cal-link" data-cal-action="back">Назад</button>';
      html += '<button type="button" class="vdgo-wd-cal-link" data-cal-action="today">Сегодня</button>';
      html += '</div>';
      els.calendar.innerHTML = html;
      return;
    }

    var first = new Date(y, m, 1);
    var offset = (first.getDay() + 6) % 7;
    var start = new Date(y, m, 1 - offset);
    html += '<div class="vdgo-wd-cal-head">';
    html += '<button type="button" class="vdgo-wd-cal-navbtn" data-cal-action="prev" title="Предыдущий месяц" aria-label="Предыдущий месяц">' + iconChevron('left') + '</button>';
    html += '<div class="vdgo-wd-cal-title"><span class="vdgo-wd-cal-month">' + MONTHS_NOM[m] + '</span> <button type="button" class="vdgo-wd-cal-year" data-cal-action="years" title="Выбрать год" aria-label="Выбрать год">' + y + '</button></div>';
    html += '<button type="button" class="vdgo-wd-cal-navbtn" data-cal-action="next" title="Следующий месяц" aria-label="Следующий месяц">' + iconChevron('right') + '</button>';
    html += '</div>';
    html += '<div class="vdgo-wd-cal-grid">';
    WEEKDAYS.forEach(function (w, idx) {
      html += '<div class="vdgo-wd-cal-wd' + (idx >= 5 ? ' is-weekend' : '') + '">' + w + '</div>';
    });
    for (var i = 0; i < 42; i++) {
      var d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      var iso = d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
      var cls = 'vdgo-wd-cal-day';
      if (d.getMonth() !== m) cls += ' is-out';
      if (d.getDay() === 0 || d.getDay() === 6) cls += ' is-weekend';
      if (state.contractDate && iso === state.contractDate) cls += ' is-selected';
      if (d.getTime() === today.getTime()) cls += ' is-today';
      html += '<button type="button" class="' + cls + '" data-date="' + iso + '">' + d.getDate() + '</button>';
    }
    html += '</div>';
    html += '<div class="vdgo-wd-cal-foot">';
    html += '<button type="button" class="vdgo-wd-cal-link" data-cal-action="clear">Очистить</button>';
    html += '<button type="button" class="vdgo-wd-cal-link" data-cal-action="today">Сегодня</button>';
    html += '</div>';
    els.calendar.innerHTML = html;
  }

  function openCalendar() {
    calendarOpen = true;
    calendarMode = 'month';
    var base = parseISO(state.contractDate) || new Date();
    calView = new Date(base.getFullYear(), base.getMonth(), 1);
    renderCalendar();
    els.calendar.hidden = false;
    renderDateButton();
  }

  function closeCalendar() {
    calendarOpen = false;
    if (els.calendar) els.calendar.hidden = true;
    renderDateButton();
  }

  function toggleCalendar() {
    if (calendarOpen) closeCalendar();
    else openCalendar();
  }

  function setContractDate(iso) {
    var next = iso || '';
    if (state.contractDate === next) {
      renderDateButton();
      return;
    }
    state.contractDate = next;
    markDirty();
    saveDraft();
    renderDateButton();
  }

  function handleCalendarClick(event) {
    var button = event.target && event.target.closest ? event.target.closest('button') : null;
    if (!button || !els.calendar.contains(button)) return;
    var action = button.getAttribute('data-cal-action');
    if (action === 'prev' || action === 'next') {
      var view = calView || new Date();
      calView = new Date(view.getFullYear(), view.getMonth() + (action === 'next' ? 1 : -1), 1);
      renderCalendar();
      return;
    }
    if (action === 'years') {
      calendarMode = 'years';
      renderCalendar();
      return;
    }
    if (action === 'back') {
      calendarMode = 'month';
      renderCalendar();
      return;
    }
    if (action === 'clear') {
      setContractDate('');
      closeCalendar();
      return;
    }
    if (action === 'today') {
      setContractDate(todayISO());
      closeCalendar();
      return;
    }
    var year = button.getAttribute('data-year');
    if (year) {
      var current = calView || new Date();
      calView = new Date(Number(year), current.getMonth(), 1);
      calendarMode = 'month';
      renderCalendar();
      return;
    }
    var date = button.getAttribute('data-date');
    if (date) {
      setContractDate(date);
      closeCalendar();
    }
  }

  /* ---------------------------------------------------------------- сотрудники */
  function addStaff(fio) {
    if (!fio) return;
    if (state.staff.indexOf(fio) === -1) state.staff.push(fio);
    markDirty();
    saveDraft();
    renderStaffChips();
    els.staffSearch.value = '';
    els.staffSuggest.hidden = true;
  }

  function renderStaffChips() {
    els.staffChips.innerHTML = '';
    if (!state.staff.length) {
      var empty = document.createElement('div');
      empty.className = 'vdgo-wd-empty';
      empty.textContent = 'Слесарь не выбран — нажмите на ФИО в поиске.';
      els.staffChips.appendChild(empty);
      return;
    }
    state.staff.forEach(function (fio) {
      var person = staffByFio(fio);
      if (!person) return;
      var chip = document.createElement('span');
      chip.className = 'vdgo-wd-chip';
      var text = document.createElement('span');
      text.textContent = staffLabel(person) + ' · ' + person.fio;
      var remove = document.createElement('button');
      remove.type = 'button';
      remove.title = 'Убрать';
      remove.textContent = '×';
      remove.addEventListener('click', function () {
        state.staff = state.staff.filter(function (x) { return x !== fio; });
        markDirty();
        saveDraft();
        renderStaffChips();
      });
      chip.appendChild(text);
      chip.appendChild(remove);
      els.staffChips.appendChild(chip);
    });
  }

  function renderSuggestions() {
    var q = String(els.staffSearch.value || '').trim().toLowerCase();
    if (!q) {
      els.staffSuggest.hidden = true;
      els.staffSuggest.innerHTML = '';
      return;
    }
    var found = STAFF.filter(function (person) {
      var words = (person.fio + ' ' + person.rank + ' ' + person.position)
        .toLowerCase()
        .split(/[\s,]+/)
        .filter(Boolean);
      return q.split(/\s+/).every(function (token) {
        return words.some(function (word) { return word.indexOf(token) === 0; });
      });
    }).slice(0, 8);
    els.staffSuggest.innerHTML = '';
    if (!found.length) {
      var none = document.createElement('div');
      none.className = 'vdgo-wd-empty';
      none.style.padding = '8px 9px';
      none.textContent = 'Не найдено';
      els.staffSuggest.appendChild(none);
      els.staffSuggest.hidden = false;
      return;
    }
    found.forEach(function (person) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('data-fio', person.fio);
      btn.innerHTML = '<span>' + person.fio + '</span><small>' + staffRole(person) + '</small>';
      btn.addEventListener('click', function () {
        addStaff(person.fio);
      });
      els.staffSuggest.appendChild(btn);
    });
    els.staffSuggest.hidden = false;
  }

  /* ---------------------------------------------------------------- оборудование */
  function addEquipment(kind) {
    var tariff = tariffByKind(kind);
    if (!tariff) return;
    var existing = null;
    state.items.forEach(function (item) {
      if (item.kind === kind) existing = item;
    });
    if (existing) existing.qty = (parseInt(existing.qty, 10) || 1) + 1;
    else state.items.push({ kind: kind, qty: 1, model: '' });
    markDirty();
    saveDraft();
    renderEqButtons();
    renderItems();
    updateTotals();
  }

  function removeEquipment(kind) {
    state.items = state.items.filter(function (item) { return item.kind !== kind; });
    markDirty();
    saveDraft();
    renderEqButtons();
    renderItems();
    updateTotals();
  }

  function changeQty(kind, delta) {
    state.items.forEach(function (item) {
      if (item.kind !== kind) return;
      item.qty = Math.max(1, (parseInt(item.qty, 10) || 1) + delta);
    });
    markDirty();
    saveDraft();
    renderItems();
    renderEqButtons();
    updateTotals();
  }

  function renderEqButtons() {
    els.eqGrid.innerHTML = '';
    TARIFFS.forEach(function (tariff) {
      var active = state.items.some(function (item) { return item.kind === tariff.kind; });
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'vdgo-wd-eq-btn';
      btn.setAttribute('data-active', active ? '1' : '0');
      btn.innerHTML =
        '<span class="vdgo-wd-kind">' + tariff.kind + '</span>' +
        '<span class="vdgo-wd-eq-info"><span class="vdgo-wd-eq-name">' +
        tariff.work.replace(/^Техническое обслуживание\s*/i, 'ТО ') +
        '</span><span class="vdgo-wd-eq-price">' + money(Math.round(Number(tariff.price) * 100)) + ' ₽ · п. ' + tariff.tariff + '</span></span>';
      btn.addEventListener('click', function () {
        addEquipment(tariff.kind);
      });
      els.eqGrid.appendChild(btn);
    });
  }

  function renderItems() {
    els.items.innerHTML = '';
    if (!state.items.length) {
      var empty = document.createElement('div');
      empty.className = 'vdgo-wd-empty';
      empty.textContent = 'Позиции не выбраны — нажмите кнопку вида оборудования выше.';
      els.items.appendChild(empty);
      return;
    }
    state.items.forEach(function (item) {
      var tariff = tariffByKind(item.kind);
      if (!tariff) return;
      var price = Math.round(Number(tariff.price) * 100);
      var qty = Math.max(1, parseInt(item.qty, 10) || 1);
      var row = document.createElement('div');
      row.className = 'vdgo-wd-item';
      var main = document.createElement('div');
      main.className = 'vdgo-wd-item-main';

      var info = document.createElement('div');
      info.className = 'vdgo-wd-item-info';
      var name = document.createElement('div');
      name.className = 'vdgo-wd-item-name';
      name.textContent = tariff.work;
      var meta = document.createElement('div');
      meta.className = 'vdgo-wd-item-meta';
      meta.textContent = tariff.kind + ' · п. ' + tariff.tariff + ' · ' + money(price) + ' ₽/шт.';
      info.appendChild(name);
      info.appendChild(meta);

      var qtyBox = document.createElement('div');
      qtyBox.className = 'vdgo-wd-qty';
      var minus = document.createElement('button');
      minus.type = 'button';
      minus.textContent = '−';
      minus.title = 'Уменьшить';
      minus.addEventListener('click', function () { changeQty(item.kind, -1); });
      var value = document.createElement('span');
      value.textContent = String(qty);
      var plus = document.createElement('button');
      plus.type = 'button';
      plus.textContent = '+';
      plus.title = 'Увеличить';
      plus.addEventListener('click', function () { changeQty(item.kind, 1); });
      qtyBox.appendChild(minus);
      qtyBox.appendChild(value);
      qtyBox.appendChild(plus);

      var sum = document.createElement('div');
      sum.className = 'vdgo-wd-item-sum';
      sum.textContent = money(price * qty) + ' ₽';

      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'vdgo-wd-item-del';
      del.title = 'Убрать позицию';
      del.textContent = '×';
      del.addEventListener('click', function () { removeEquipment(item.kind); });

      main.appendChild(info);
      main.appendChild(qtyBox);
      main.appendChild(sum);
      main.appendChild(del);
      row.appendChild(main);

      var modelRow = document.createElement('div');
      modelRow.className = 'vdgo-wd-item-model';
      var mlabel = document.createElement('span');
      mlabel.textContent = 'Марка, модель';
      var minput = document.createElement('input');
      minput.type = 'text';
      minput.placeholder = 'необязательно — попадёт в акт';
      minput.value = item.model || '';
      minput.addEventListener('input', function () {
        item.model = minput.value;
        markDirty();
        saveDraft();
      });
      modelRow.appendChild(mlabel);
      modelRow.appendChild(minput);
      row.appendChild(modelRow);
      els.items.appendChild(row);
    });
  }

  /* -------------------------------------------------------------------- оплата */
  function togglePay(mode) {
    state.payMode = state.payMode === mode ? '' : mode;
    if (state.payMode) {
      state.payAuto = true;
      state.payAmount = money(totals().total);
    }
    markDirty();
    saveDraft();
    renderPayUi();
    updateTotals();
  }

  function renderPayUi() {
    screen.querySelectorAll('[data-pay]').forEach(function (btn) {
      btn.setAttribute('data-active', state.payMode === btn.getAttribute('data-pay') ? '1' : '0');
    });
    var active = state.payMode === 'advance' || state.payMode === 'debt';
    els.payAmount.hidden = !active;
    if (!active) return;
    els.payLabel.textContent = state.payMode === 'advance' ? 'Сумма аванса, ₽' : 'Сумма долга, ₽';
    if (state.payAuto || !state.payAmount) state.payAmount = money(totals().total);
    if (document.activeElement !== els.payInput) els.payInput.value = state.payAmount;
    else if (!els.payInput.value) els.payInput.value = state.payAmount;
  }

  function updateTotals() {
    var t = totals();
    els.sumTotal.textContent = money(t.total) + ' ₽';
    els.sumVat.textContent = money(t.vat) + ' ₽';
    els.sumPay.textContent = money(t.pay) + ' ₽';
    var active = state.payMode === 'advance' || state.payMode === 'debt';
    els.sumPayRow.hidden = !active;
    if (active) {
      els.sumPayLabel.textContent = state.payMode === 'advance' ? 'Аванс' : 'Долг';
      els.sumPayVal.textContent = money(state.payMode === 'advance' ? t.advance : t.debt) + ' ₽';
    }
    var warnings = [];
    if (t.overpay) warnings.push('Сумма аванса больше стоимости ТО — «Всего к оплате» будет 0,00 ₽.');
    if (state.payMode && state.payAuto) warnings.push('Сумма подставлена равной стоимости ТО — при необходимости измените её.');
    els.warn.hidden = !warnings.length;
    els.warn.textContent = warnings.join(' ');
    if (state.payMode && state.payAuto) {
      var next = money(t.total);
      if (state.payAmount !== next) {
        state.payAmount = next;
        saveDraft();
      }
      if (document.activeElement !== els.payInput) els.payInput.value = state.payAmount;
    }
  }

  /* ------------------------------------------------------------------ DOCX */
  function ensureZip() {
    if (window.JSZip) return Promise.resolve();
    return new Promise(function (resolve, reject) {
      if (document.querySelector('script[data-src="./vendor/jszip.min.js"]')) {
        resolve();
        return;
      }
      var script = document.createElement('script');
      script.src = './vendor/jszip.min.js';
      script.async = true;
      script.setAttribute('data-src', './vendor/jszip.min.js');
      script.onload = resolve;
      script.onerror = function () { reject(new Error('Не удалось загрузить JSZip')); };
      document.head.appendChild(script);
    });
  }

  function buildDocumentXml(xml, d) {
    var parser = new DOMParser();
    var doc = parser.parseFromString(xml, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('Шаблон акта повреждён');

    function create(local) {
      return doc.createElementNS(W_NS, 'w:' + local);
    }
    function children(parent, local) {
      var out = [];
      if (!parent) return out;
      var nodes = parent.childNodes;
      for (var i = 0; i < nodes.length; i++) {
        if (nodes[i].nodeType === 1 && nodes[i].localName === local) out.push(nodes[i]);
      }
      return out;
    }
    function descendants(parent, local) {
      return Array.prototype.slice.call(parent.getElementsByTagNameNS(W_NS, local));
    }
    function textOf(node) {
      var ts = descendants(node, 't');
      return ts.map(function (t) { return t.textContent || ''; }).join('');
    }
    function setParagraphText(p, text, opts) {
      opts = opts || {};
      var pPr = children(p, 'pPr')[0];
      if (!pPr) {
        pPr = create('pPr');
        p.insertBefore(pPr, p.firstChild);
      }
      if (opts.align) {
        var jc = children(pPr, 'jc')[0];
        if (!jc) {
          jc = create('jc');
          var pRpr = children(pPr, 'rPr')[0];
          if (pRpr) pPr.insertBefore(jc, pRpr);
          else pPr.appendChild(jc);
        }
        jc.setAttributeNS(W_NS, 'w:val', opts.align);
      }
      var runs = children(p, 'r');
      var runRPr = null;
      if (runs.length) {
        var rpr = children(runs[0], 'rPr')[0];
        if (rpr) runRPr = rpr.cloneNode(true);
      }
      if (!runRPr) {
        var prPr = children(pPr, 'rPr')[0];
        if (prPr) runRPr = prPr.cloneNode(true);
      }
      Array.prototype.slice.call(p.childNodes).forEach(function (node) {
        if (node !== pPr) p.removeChild(node);
      });
      if (text !== '' && text !== null && text !== undefined) {
        var run = create('r');
        if (runRPr) run.appendChild(runRPr);
        var t = create('t');
        t.setAttributeNS(XML_NS, 'xml:space', 'preserve');
        t.textContent = String(text);
        run.appendChild(t);
        p.appendChild(run);
      }
    }
    function replaceStars(p, values) {
      var texts = descendants(p, 't');
      for (var i = 0; i < texts.length; i++) {
        var t = texts[i];
        var text = t.textContent || '';
        if (text.indexOf('*') === -1) continue;
        var out = '';
        for (var c = 0; c < text.length; c++) {
          if (text.charAt(c) === '*') {
            out += values.length ? values.shift() : '*';
          } else {
            out += text.charAt(c);
          }
        }
        t.textContent = out;
        t.setAttributeNS(XML_NS, 'xml:space', 'preserve');
      }
    }
    function replaceStarsInCell(cell, values) {
      if (!cell) return;
      var queue = values.slice();
      descendants(cell, 'p').forEach(function (p) {
        if (queue.length) replaceStars(p, queue);
        else replaceStars(p, []);
      });
    }
    /* Подписи на второй странице: вписываем значение, укорачиваем
       подчёркивания рядом и подчёркиваем само ФИО/должность. */
    function signatureSegments(text, values) {
      var parts = String(text).split('*');
      var segs = [{ text: parts[0], underline: false }];
      for (var i = 1; i < parts.length; i++) {
        var value = values.length ? values.shift() : '*';
        var trim = value.length;
        for (var s = segs.length - 1; s >= 0 && trim > 0; s--) {
          if (segs[s].underline) continue;
          var m = segs[s].text.match(/_+$/);
          if (!m) continue;
          var take = Math.min(m[0].length - 2, trim);
          if (take > 0) {
            segs[s].text = segs[s].text.slice(0, -take);
            trim -= take;
          }
          if (m[0].length - take <= 2) break;
        }
        segs.push({ text: value, underline: true });
        var next = parts[i];
        if (trim > 0) {
          var nm = next.match(/^_+/);
          if (nm) {
            var take2 = Math.min(nm[0].length - 2, trim);
            if (take2 > 0) next = next.slice(take2);
          }
        }
        segs.push({ text: next, underline: false });
      }
      return segs.filter(function (seg) { return seg.text !== ''; });
    }
    function underlines(rpr) {
      if (!rpr) rpr = create('rPr');
      children(rpr, 'u').forEach(function (u) { rpr.removeChild(u); });
      var u = create('u');
      u.setAttributeNS(W_NS, 'w:val', 'single');
      var afterU = ['sz', 'szCs', 'highlight', 'color', 'spacing', 'w', 'kern', 'position', 'effect', 'bdr', 'shd', 'fitText', 'vertAlign', 'rtl', 'cs', 'em', 'lang', 'eastAsianLayout', 'specVanish', 'oMath'];
      var ref = null;
      for (var i = 0; i < rpr.childNodes.length; i++) {
        var node = rpr.childNodes[i];
        if (node.nodeType === 1 && afterU.indexOf(node.localName) !== -1) {
          ref = node;
          break;
        }
      }
      if (ref) rpr.insertBefore(u, ref);
      else rpr.appendChild(u);
      return rpr;
    }
    /* Поле подписи: подчёркивания и галочка V, как у «Инструктаж получил». */
    function markSignatureSegments(segs) {
      for (var s = segs.length - 1; s >= 0; s--) {
        if (segs[s].underline) continue;
        var txt = segs[s].text;
        if (txt.indexOf('_') === -1) continue;
        var idxs = [];
        for (var c = 0; c < txt.length; c++) if (txt.charAt(c) === '_') idxs.push(c);
        if (!idxs.length) break;
        var pick = idxs[Math.floor(idxs.length / 2)];
        segs[s].text = txt.slice(0, pick) + 'V' + txt.slice(pick + 1);
        break;
      }
    }
    /* У «Инструктаж получил» в шаблоне стоит V среди пробелов. Добавляем
       подчёркивания слева и справа, не меняя ширину строки. */
    function padInstructionSignature(cell) {
      if (!cell) return;
      var p = descendants(cell, 'p')[0];
      if (!p) return;
      var ts = descendants(p, 't');
      var idx = -1;
      for (var i = 0; i < ts.length; i++) {
        if (String(ts[i].textContent || '').trim() === 'V') {
          idx = i;
          break;
        }
      }
      if (idx === -1) return;
      var need = 14;
      for (var a = idx - 1; a >= 0 && need > 0; a--) {
        var before = String(ts[a].textContent || '');
        var m = before.match(/ +$/);
        if (!m) continue;
        var take = Math.min(m[0].length, need);
        ts[a].textContent = before.slice(0, -take) + '_'.repeat(take);
        need -= take;
      }
      need = 14;
      for (var b = idx + 1; b < ts.length && need > 0; b++) {
        var after = String(ts[b].textContent || '');
        var m2 = after.match(/^ +/);
        if (!m2) continue;
        var take2 = Math.min(m2[0].length, need);
        ts[b].textContent = '_'.repeat(take2) + after.slice(take2);
        need -= take2;
      }
    }
    /* В строке отказа два поля: подпись и расшифровка. В шаблоне линия была
       только над расшифровкой — добавляем поле подписи с галочкой V. */
    function markRefusalSignature(cell) {
      if (!cell) return;
      var ps = descendants(cell, 'p');
      for (var i = 0; i < ps.length; i++) {
        var p = ps[i];
        var txt = textOf(p);
        if (!/^[\s_]+$/.test(txt)) continue;
        var count = (txt.match(/_/g) || []).length;
        if (count < 5) continue;
        var line = ' '.repeat(79) + '________V________' + ' '.repeat(47) + '_'.repeat(19);
        setParagraphText(p, line);
        return;
      }
    }
    function fillSignatureCell(cell, values, markSignature) {
      if (!cell) return;
      var queue = values.slice();
      descendants(cell, 'p').forEach(function (p) {
        var txt = textOf(p);
        if (txt.indexOf('*') === -1) return;
        var segs = signatureSegments(txt, queue);
        if (markSignature) markSignatureSegments(segs);
        var pPr = children(p, 'pPr')[0];
        if (!pPr) {
          pPr = create('pPr');
          p.insertBefore(pPr, p.firstChild);
        }
        var runs = children(p, 'r');
        var baseRPr = null;
        if (runs.length) {
          var rpr0 = children(runs[0], 'rPr')[0];
          if (rpr0) baseRPr = rpr0.cloneNode(true);
        }
        if (!baseRPr) {
          var prPr = children(pPr, 'rPr')[0];
          if (prPr) baseRPr = prPr.cloneNode(true);
        }
        Array.prototype.slice.call(p.childNodes).forEach(function (node) {
          if (node !== pPr) p.removeChild(node);
        });
        segs.forEach(function (seg) {
          var run = create('r');
          var rpr = baseRPr ? baseRPr.cloneNode(true) : null;
          if (seg.underline) rpr = underlines(rpr);
          if (rpr) run.appendChild(rpr);
          var t = create('t');
          t.setAttributeNS(XML_NS, 'xml:space', 'preserve');
          t.textContent = seg.text;
          run.appendChild(t);
          p.appendChild(run);
        });
      });
    }
    function setCellText(cell, text, align) {
      if (!cell) return;
      var p = descendants(cell, 'p')[0];
      if (!p) {
        p = create('p');
        cell.appendChild(p);
      }
      setParagraphText(p, text, { align: align || '' });
    }
    function cellAt(row, index) {
      return children(row, 'tc')[index];
    }

    var body = doc.getElementsByTagNameNS(W_NS, 'body')[0];
    var bodyPs = children(body, 'p');
    var pAccount = null;
    bodyPs.forEach(function (p) {
      var txt = textOf(p);
      if (/лицевой\s+счет/i.test(txt)) pAccount = p;
    });
    if (pAccount && d.account) setParagraphText(pAccount, 'лицевой счет: № ' + d.account);
    /* Номер акта в форму не вводится и в акте не заменяется — остаётся «Акт N *».
       Дата и время в акте всегда остаются пустыми (как в пустографке). */

    var tables = doc.getElementsByTagNameNS(W_NS, 'tbl');
    if (tables.length < 2) throw new Error('В шаблоне акта не найдены таблицы');
    var t0 = tables[0];
    var t1 = tables[1];
    var rows0 = children(t0, 'tr');
    var rows1 = children(t1, 'tr');

    replaceStarsInCell(cellAt(rows0[1], 1), [d.address]);
    replaceStarsInCell(cellAt(rows0[3], 1), [d.customer]);
    var phoneCell = cellAt(rows0[3], 2);
    if (phoneCell) {
      var phoneP = descendants(phoneCell, 'p')[0];
      if (phoneP) setParagraphText(phoneP, 'Телефон: ' + (d.phone || '*') + '; доп. тел.' + (d.phone2 ? ' ' + d.phone2 : ''));
    }
    replaceStarsInCell(cellAt(rows0[9], 0), [
      d.contractNo ? ' ' + d.contractNo : '*',
      d.contractDate ? d.contractDate : '*'
    ]);
    replaceStarsInCell(cellAt(rows0[11], 0), [d.staffLine || '*']);

    /* Позиции услуг: строку-шаблон 13 клонируем под каждую позицию. */
    var templateRow = rows0[13];
    var totalsRow = rows0[14];
    var advanceRow = rows0[15];
    var debtRow = rows0[16];
    var payRow = rows0[17];
    if (!templateRow || !totalsRow) throw new Error('В шаблоне акта не найдены строки услуг');

    d.lines.forEach(function (line) {
      var clone = templateRow.cloneNode(true);
      var cells = children(clone, 'tc');
      /* Чуть уменьшаем вертикальные отступы в строках услуг: так в акт
         помещается больше позиций, и он остаётся двухстраничным. */
      cells.forEach(function (cell) {
        var tcPr = children(cell, 'tcPr')[0];
        var mar = tcPr ? children(tcPr, 'tcMar')[0] : null;
        if (!mar) return;
        ['top', 'bottom'].forEach(function (side) {
          var edge = children(mar, side)[0];
          if (!edge) return;
          edge.setAttributeNS(W_NS, 'w:w', '10');
          edge.setAttributeNS(W_NS, 'w:type', 'dxa');
        });
      });
      var values = [
        line.work,
        line.kind,
        line.model || '',
        line.unit || 'шт.',
        String(line.qty),
        line.tariff,
        money(line.priceCents),
        money(line.sumCents),
        money(line.sumCents)
      ];
      var aligns = ['left', 'center', 'left', 'center', 'center', 'center', 'right', 'right', 'right'];
      values.forEach(function (value, i) {
        setCellText(cells[i], value, aligns[i]);
      });
      t0.insertBefore(clone, templateRow);
    });
    t0.removeChild(templateRow);

    setCellText(cellAt(totalsRow, 7), money(d.total), 'right');
    setCellText(cellAt(totalsRow, 8), money(d.total), 'right');
    if (d.payMode === 'advance' && d.advance > 0) {
      setCellText(cellAt(advanceRow, 3), money(d.advance), 'right');
      setCellText(cellAt(advanceRow, 4), money(d.advance), 'right');
    }
    if (d.payMode === 'debt' && d.debt > 0) {
      setCellText(cellAt(debtRow, 3), money(d.debt), 'right');
      setCellText(cellAt(debtRow, 4), money(d.debt), 'right');
    }
    setCellText(cellAt(payRow, 7), money(d.pay), 'right');
    setCellText(cellAt(payRow, 8), money(d.pay), 'right');

    /* Вторая страница: итоги, примечание, подписи. */
    if (rows1.length > 20) {
      setCellText(cellAt(rows1[5], 0), 'Всего оказано услуг на сумму (с учетом НДС): ' + money(d.total) + ' руб.,');
      setCellText(cellAt(rows1[6], 0), 'в том числе НДС 22%: ' + money(d.vat) + ' руб.');
      padInstructionSignature(cellAt(rows1[13], 0));
      fillSignatureCell(cellAt(rows1[13], 0), [d.customerShort || '*'], false);
      fillSignatureCell(cellAt(rows1[19], 0), [d.staffShort || '*', d.staffRole || '*'], true);
      fillSignatureCell(cellAt(rows1[20], 0), [d.customerShort || '*'], true);
      markRefusalSignature(cellAt(rows1[21], 0));
    }

    var out = new XMLSerializer().serializeToString(doc);
    if (!/^<\?xml/i.test(out)) out = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n' + out;
    return out;
  }

  function documentData(st) {
    st = st || state;
    var t = totalsFor(st);
    var lines = st.items.map(function (item) {
      var tariff = tariffByKind(item.kind);
      var price = Math.round(Number(tariff.price) * 100);
      var qty = Math.max(1, parseInt(item.qty, 10) || 1);
      return {
        kind: tariff.kind,
        work: tariff.work,
        model: item.model || '',
        unit: tariff.unit || 'шт.',
        qty: qty,
        tariff: tariff.tariff,
        priceCents: price,
        sumCents: price * qty
      };
    });
    var staff = selectedStaffFor(st);
    var primary = staff[0] || null;
    return {
      account: String(st.account || '').trim(),
      date: st.date,
      time: st.time,
      address: addressFull(st),
      customer: String(st.customer || '').trim(),
      customerShort: shortName(st.customer),
      phone: String(st.phone || '').trim(),
      phone2: String(st.phone2 || '').trim(),
      contractNo: String(st.contractNo || '').trim(),
      contractDate: dateShort(st.contractDate),
      staff: staff,
      staffLine: staff.map(staffLabel).join(', '),
      staffShort: primary ? shortName(primary.fio) : '',
      staffRole: primary ? staffRole(primary) : '',
      lines: lines,
      total: t.total,
      vat: t.vat,
      advance: t.advance,
      debt: t.debt,
      pay: t.pay,
      payMode: st.payMode
    };
  }

  function validate() {
    var missing = [];
    if (!cleanStreet(state.street)) missing.push('улицу');
    if (!cleanHouse(state.house)) missing.push('дом');
    if (!String(state.customer || '').trim()) missing.push('ФИО заказчика');
    if (!state.staff.length) missing.push('сотрудника');
    if (!state.items.length) missing.push('вид оборудования');
    return missing;
  }

  function setStatus(text, tone) {
    if (!els.status) return;
    els.status.textContent = text || '';
    if (tone) els.status.setAttribute('data-tone', tone);
    else els.status.removeAttribute('data-tone');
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
    }, 2500);
  }

  function fileName(ext, st) {
    var src = st || state;
    var base = String(addressFull(src) || 'Акт ТО').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Акт ТО';
    var date = dateShort(src.date) || '';
    return base + (date ? ' — Акт ТО ' + date : ' — Акт ТО') + '.' + ext;
  }

  function generateBuffer() {
    if (!savedSnapshot || !savedSnapshot.state) {
      return Promise.reject(new Error('Сначала сохраните акт'));
    }
    var snapState = cloneState(savedSnapshot.state);
    return ensureZip()
      .then(function () {
        return fetch(TEMPLATE).then(function (response) {
          if (!response.ok) throw new Error('Не удалось загрузить пустографку акта');
          return response.arrayBuffer();
        });
      })
      .then(function (buffer) {
        return JSZip.loadAsync(buffer);
      })
      .then(function (zip) {
        return zip.file('word/document.xml').async('string').then(function (xml) {
          zip.file('word/document.xml', buildDocumentXml(xml, documentData(snapState)));
          return zip.generateAsync({ type: 'uint8array' });
        });
      });
  }

  function downloadAct() {
    if (busy) return;
    if (!savedSnapshot) {
      setStatus('Сначала нажмите «Сохранить».', 'err');
      return;
    }
    busy = true;
    updateActionState();
    setStatus('Формирую акт…');
    generateBuffer()
      .then(function (buffer) {
        var blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
        downloadBlob(blob, fileName('docx', savedSnapshot.state));
        setStatus('Акт скачан в .docx.', 'ok');
      })
      .catch(function (error) {
        setStatus('Ошибка: ' + (error && error.message ? error.message : error), 'err');
      })
      .then(function () {
        busy = false;
        updateActionState();
      });
  }

  function printAct() {
    if (busy) return;
    if (!savedSnapshot) {
      setStatus('Сначала нажмите «Сохранить».', 'err');
      return;
    }
    busy = true;
    updateActionState();
    setStatus('Готовлю акт для печати…');
    var win = null;
    try {
      win = window.open('', '_blank');
      if (win) {
        win.document.write('<title>Акт ТО</title><p style="font-family:Arial,sans-serif;padding:24px;color:#222">Формирую акт для печати…</p>');
      }
    } catch (e) {}

    generateBuffer()
      .then(function (buffer) {
        return fetch('./api/docx-to-pdf', {
          method: 'POST',
          headers: { 'content-type': 'application/octet-stream' },
          body: buffer
        }).then(function (response) {
          if (!response.ok) throw new Error('сервер печати недоступен');
          var type = String(response.headers.get('content-type') || '');
          if (type.indexOf('application/pdf') === -1) throw new Error('сервер печати недоступен');
          return response.blob();
        }).then(function (pdf) {
          var url = URL.createObjectURL(pdf);
          if (win && !win.closed) win.location.href = url;
          else window.open(url, '_blank');
          setStatus('PDF готов — откроется в новой вкладке, отправьте на печать (Ctrl+P).', 'ok');
          setTimeout(function () { URL.revokeObjectURL(url); }, 120000);
        });
      })
      .catch(function (error) {
        if (win && !win.closed) win.close();
        return generateBuffer().then(function (buffer) {
          var blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
          downloadBlob(blob, fileName('docx', savedSnapshot.state));
          setStatus('Печать через локальный сервер недоступна (' + (error && error.message ? error.message : error) + '). Акт скачан в .docx — откройте в Word и печатайте.', 'err');
        });
      })
      .catch(function (error) {
        setStatus('Ошибка: ' + (error && error.message ? error.message : error), 'err');
      })
      .then(function () {
        busy = false;
        updateActionState();
      });
  }

  /* ------------------------------------------------------------------ показ */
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
    applyStateToInputs();
    renderAll();
    closeCalendar();
    if (els.staffSuggest) els.staffSuggest.hidden = true;
    if (els.streetSuggest) els.streetSuggest.hidden = true;
    showIdleStatus();
  }

  function hideScreen() {
    if (screen) screen.hidden = true;
    closeCalendar();
    if (els.staffSuggest) els.staffSuggest.hidden = true;
    if (els.streetSuggest) els.streetSuggest.hidden = true;
  }

  document.addEventListener(
    'click',
    function (event) {
      var button = event.target && event.target.closest ? event.target.closest('button') : null;
      if (!button) return;
      var text = String(button.textContent || '').trim();
      if (text.indexOf('Акт ТО') === 0) {
        showScreen();
        return;
      }
      if (button.closest && button.closest('#root > div > div.h-9')) hideScreen();
    },
    true
  );

  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') return;
    if (calendarOpen) {
      closeCalendar();
      return;
    }
    if (screen && !screen.hidden) hideScreen();
  });
  window.addEventListener('resize', positionScreen);
  setInterval(positionScreen, 1500);

  window.__vdgoWorkday = {
    show: showScreen,
    hide: hideScreen,
    getState: function () { return state; },
    getSaved: function () { return savedSnapshot; },
    buildDocumentXml: buildDocumentXml,
    documentData: documentData,
    generateBuffer: generateBuffer
  };
})();
