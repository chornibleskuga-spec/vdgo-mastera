/* =============================================================================
   ВДГО Мастер — хром интерфейса
   -----------------------------------------------------------------------------
   Внешний слой поверх собранного приложения. Рисует фирменный каркас:
     • бренд-блок в боковой панели (знак + название + подпись);
     • заголовки групп разделов («Рабочий день», «Инструменты», «Справочники»);
     • иконки пунктов меню;
     • кнопку сворачивания панели (на широком экране);
     • полосу с кнопкой разделов на телефоне и выдвижное меню;
     • синхронизацию цвета системной полосы с темой.

   Приложение и его бандл не изменяются: скрипт только добавляет свои узлы и
   атрибуты на <html> и в первую строку-навигацию. React перерисовывает меню
   при смене раздела, поэтому все добавления идемпотентны и повторяются по
   MutationObserver.
   ============================================================================= */
(function () {
  'use strict';

  var html = document.documentElement;
  var NARROW = '(max-width: 899px)';
  var SIDEBAR_KEY = 'vdgo_sidebar_collapsed';

  function isNarrow() {
    return window.matchMedia && window.matchMedia(NARROW).matches;
  }

  /* ---------------------------------------------------------------------------
     Иконки пунктов меню: inline SVG, рисуются как CSS-маска (background-color:
     currentColor), поэтому получают цвет текста и работают в светлой и тёмной
     темах и в «пилюле» выбранного пункта.
     ------------------------------------------------------------------------ */
  var ICONS = {
    briefcase:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="#000" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><rect x="1.8" y="4.6" width="12.4" height="8.8" rx="2"/><path d="M6 4.6V3.7A1.7 1.7 0 0 1 7.7 2h.6A1.7 1.7 0 0 1 10 3.7v.9"/><path d="M1.8 8.6h12.4"/></svg>',
    chart:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="#000" stroke-width="1.4" stroke-linecap="round"><path d="M2.5 13.5V9M6.5 13.5V4.5M10.5 13.5V7M14 13.5V2.5"/></svg>',
    receipt:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="#000" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.6 1.9h8.8v12.2l-1.9-1.3-1.8 1.3-1.7-1.3-1.7 1.3-1.7-1.3z"/><path d="M6.2 5.6h3.6M6.2 8.4h3.6"/></svg>',
    houseOff:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="#000" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.4 7.4 8 2.9l5.6 4.5v5.1c0 .6-.5 1.1-1.1 1.1H3.5c-.6 0-1.1-.5-1.1-1.1z"/><path d="M2.2 13.8 13.8 2.2"/></svg>',
    tag:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="#000" stroke-width="1.2" stroke-linejoin="round"><path d="M2.2 7.2V3.9c0-.9.8-1.7 1.7-1.7h3.3l6.6 6.6-5 5z"/><circle cx="5.3" cy="5.3" r="1.1"/></svg>',
    bell:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="#000" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2.4c1.9 0 3.4 1.5 3.4 3.4v2.3c0 1.1.4 1.9 1 2.5H3.6c.6-.6 1-1.4 1-2.5V5.8c0-1.9 1.5-3.4 3.4-3.4z"/><path d="M6.5 12.4a1.6 1.6 0 0 0 3 0"/></svg>',
    clock:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="#000" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="6.1"/><path d="M8 4.6V8l2.4 1.5"/></svg>',
    book:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="#000" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.6 2.6h4.2c.7 0 1.2.5 1.2 1.2v9.6c0-.7-.5-1.2-1.2-1.2H2.6z"/><path d="M13.4 2.6H9.2c-.7 0-1.2.5-1.2 1.2v9.6c0-.7.5-1.2 1.2-1.2h4.2z"/></svg>',
    settings:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="#000" stroke-width="1.35" stroke-linecap="round"><path d="M2.2 4.4h11.6M2.2 8h11.6M2.2 11.6h11.6"/><circle cx="5.4" cy="4.4" r="1.5" fill="#000" stroke="none"/><circle cx="10.6" cy="8" r="1.5" fill="#000" stroke="none"/><circle cx="6.6" cy="11.6" r="1.5" fill="#000" stroke="none"/></svg>',
    panel:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><rect x="1.6" y="2.6" width="12.8" height="10.8" rx="2.2"/><path d="M6.2 2.6v10.8"/></svg>',
    boundaries:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="#000" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><path d="M1.8 13.6h12.4"/><path d="M3.4 13.6V6.2M12.6 13.6V6.2"/><path d="M2.6 6.2h10.8"/><path d="M4.6 9.2h6.8M4.6 11.4h6.8" stroke-dasharray="1 2"/><path d="M8 2v2.6"/></svg>',
    journal:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="#000" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3.2" y="1.8" width="9.6" height="12.4" rx="2"/><path d="M5.6 5.2h4.8M5.6 8h4.8M5.6 10.8h3.2"/></svg>',
    act:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="#000" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3.2" y="1.8" width="9.6" height="12.4" rx="2"/><path d="M5.6 5.2h4.8M5.6 7.8h3.2"/><path d="m8.4 11 1.2 1.2 2.2-2.4"/></svg>',
    home:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M2.4 7.4 8 2.9l5.6 4.5v5.2c0 .6-.5 1.1-1.1 1.1H3.5c-.6 0-1.1-.5-1.1-1.1z"/><path d="M6.4 13.7v-3.6h3.2v3.6"/></svg>'
  };

  /* Подписи пунктов → иконки. Совпадение по началу подписи. */
  var LABEL_ICONS = [
    ['Акт ТО', 'act'],
    ['Работа', 'briefcase'],
    ['KPI', 'chart'],
    ['Кассы', 'receipt'],
    ['Прейскурант', 'tag'],
    ['Напоминания', 'bell'],
    ['Раздел границ', 'boundaries'],
    ['Журнал выдачи проектов', 'journal'],
    ['История', 'clock'],
    ['Справочники', 'book']
  ];

  /* Группы разделов: панель читается сверху вниз — от ежедневной работы
     к инструментам и справочникам. Пункты, которых нет в меню, пропускаются. */
  var GROUPS = [
    { title: 'Рабочий день', labels: ['Акт ТО', 'Работа', 'KPI планшет', 'Кассы'] },
    { title: 'Инструменты', labels: ['Прейскурант', 'Напоминания', 'Раздел границ', 'Журнал выдачи проектов'] },
    { title: 'Справочники', labels: ['История', 'Справочники'] }
  ];

  /* Главный экран телефона: прямоугольники разделов вместо бокового меню.
     wide — карточка на две колонки, half — на одну. group — пункт с подменю. */
  var HOME_TILES = [
    { label: 'Акт ТО', sub: 'Рабочий день · цены 2026', icon: 'act', size: 'wide' },
    { label: 'Работа', sub: 'Кейсы на сегодня', icon: 'briefcase', size: 'wide' },
    { label: 'KPI планшет', sub: 'Выработка и дежурства', icon: 'chart', size: 'half' },
    { label: 'Кассы', sub: 'Реестр кассовых аппаратов', icon: 'receipt', size: 'half' },
    { label: 'Прейскурант', sub: 'Расценки и расчёт', icon: 'tag', size: 'half' },
    { label: 'Раздел границ', sub: 'Акты, справки и схема', icon: 'boundaries', size: 'half', feature: true },
    { label: 'Напоминания', sub: 'Календарь и заметки', icon: 'bell', size: 'wide' },
    { label: 'Журнал выдачи проектов', sub: 'По расписанию слесарей', icon: 'journal', size: 'wide' },
    { label: 'История', sub: 'Кейсы и KPI', icon: 'clock', size: 'half', group: 'history' },
    { label: 'Справочники', sub: '1С коды и отписка', icon: 'book', size: 'half', group: 'refs' },
    { label: 'Настройки', sub: 'Пароль и связь', icon: 'settings', size: 'wide' }
  ];

  var HOME_GROUPS = {
    history: { title: 'История', items: ['История кейсов', 'История KPI'] },
    refs: { title: 'Справочники', items: ['1С коды', 'Отписка наряда'] }
  };

  function iconUrl(name) {
    return 'url("data:image/svg+xml;utf8,' + encodeURIComponent(ICONS[name]) + '")';
  }

  function navBar() {
    return document.querySelector('#root > div > div.h-9');
  }

  /* Прямые «пункты» панели: кнопка раздела или обёртка группы с кнопкой. */
  function navEntries(bar) {
    var out = [];
    for (var i = 0; i < bar.children.length; i++) {
      var el = bar.children[i];
      if (el.tagName === 'BUTTON') {
        out.push({ el: el, btn: el });
      } else if (el.tagName === 'DIV' && el.classList.contains('relative')) {
        var btn = el.querySelector('button');
        if (btn) out.push({ el: el, btn: btn });
      }
    }
    return out;
  }

  function textOf(el) {
    return String((el && el.textContent) || '').trim();
  }

  function startsWithAny(text, labels) {
    for (var i = 0; i < labels.length; i++) {
      if (text.indexOf(labels[i]) === 0) return labels[i];
    }
    return null;
  }

  /* ---------------------------------------------------------------------------
     Бренд-блок
     ------------------------------------------------------------------------ */
  function ensureBrand(bar) {
    var brand = bar.querySelector('.vdgo-brand');
    if (!brand) {
      brand = document.createElement('div');
      brand.className = 'vdgo-brand';
      brand.setAttribute('data-vdgo-brand', '1');

      var mark = document.createElement('img');
      mark.className = 'vdgo-brand-mark';
      mark.src = './icon.svg';
      mark.alt = '';
      mark.width = 36;
      mark.height = 36;
      mark.setAttribute('aria-hidden', 'true');

      var text = document.createElement('span');
      text.className = 'vdgo-brand-text';

      var name = document.createElement('span');
      name.className = 'vdgo-brand-name';
      name.textContent = 'ВДГО Мастер';

      var tag = document.createElement('span');
      tag.className = 'vdgo-brand-tag';
      tag.textContent = 'Управление работами';

      text.appendChild(name);
      text.appendChild(tag);
      brand.appendChild(mark);
      brand.appendChild(text);
      /* Из свёрнутой панели возвращаемся в полную по клику на логотип —
         кнопка сворачивания внизу не всегда заметна. */
      brand.addEventListener('click', function () {
        if (html.getAttribute('data-vdgo-sidebar-collapsed') === '1') setCollapsed(false);
      });
    }
    if (bar.firstElementChild !== brand) bar.insertBefore(brand, bar.firstChild);
  }

  /* ---------------------------------------------------------------------------
     Заголовки групп
     ------------------------------------------------------------------------ */
  function ensureGroups(bar) {
    var entries = navEntries(bar);
    for (var g = 0; g < GROUPS.length; g++) {
      var group = GROUPS[g];
      var first = null;
      for (var i = 0; i < entries.length; i++) {
        if (startsWithAny(textOf(entries[i].btn), group.labels)) {
          first = entries[i].el;
          break;
        }
      }
      if (!first) continue;

      var caption = bar.querySelector('.vdgo-nav-group[data-group="' + group.title + '"]');
      if (!caption) {
        caption = document.createElement('div');
        caption.className = 'vdgo-nav-group';
        caption.setAttribute('data-group', group.title);
        caption.setAttribute('aria-hidden', 'true');
        caption.textContent = group.title;
      }
      if (caption.nextElementSibling !== first) bar.insertBefore(caption, first);
    }
  }

  /* ---------------------------------------------------------------------------
     Иконки пунктов и пункт «Настройки»
     ------------------------------------------------------------------------ */
  function paintIcons(bar) {
    var entries = navEntries(bar);
    entries.forEach(function (entry) {
      var btn = entry.btn;
      if (btn.style.getPropertyValue('--vdgo-icon')) return;
      var text = textOf(btn);
      var name = null;
      for (var i = 0; i < LABEL_ICONS.length; i++) {
        if (text.indexOf(LABEL_ICONS[i][0]) === 0) {
          name = LABEL_ICONS[i][1];
          break;
        }
      }
      if (!name) return;
      btn.style.setProperty('--vdgo-icon', iconUrl(name));
      btn.style.setProperty('--vdgo-icon-size', '17px');
      if (!btn.getAttribute('title')) btn.setAttribute('title', LABEL_ICONS[i][0]);
    });

    /* «Настройки» приложение рисует кнопкой без подписи: даём ей ту же иконку
       и название, чтобы она стояла в одном ряду с разделами. */
    var settings = bar.querySelector('button[title="Настройки"]');
    if (settings && !settings.hasAttribute('data-vdgo-settings')) {
      settings.setAttribute('data-vdgo-settings', '1');
      settings.style.setProperty('--vdgo-icon', iconUrl('settings'));
      settings.style.setProperty('--vdgo-icon-size', '18px');
      var caption = document.createElement('span');
      caption.className = 'vdgo-nav-label';
      caption.textContent = 'Настройки';
      settings.appendChild(caption);
    }

    /* Текущий раздел — для скринридеров. */
    entries.forEach(function (entry) {
      var isActive = (entry.btn.getAttribute('style') || '').indexOf('sidebar-active-bg') !== -1;
      if (isActive) entry.btn.setAttribute('aria-current', 'page');
      else entry.btn.removeAttribute('aria-current');
    });
  }

  /* ---------------------------------------------------------------------------
     Кнопка сворачивания панели
     ------------------------------------------------------------------------ */
  function setCollapsed(on) {
    if (on) html.setAttribute('data-vdgo-sidebar-collapsed', '1');
    else html.removeAttribute('data-vdgo-sidebar-collapsed');
    var btn = document.querySelector('.vdgo-collapse');
    if (btn) {
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.title = on ? 'Развернуть панель разделов' : 'Свернуть панель разделов';
      var label = btn.querySelector('.vdgo-collapse-label');
      if (label) label.textContent = on ? 'Развернуть' : 'Свернуть';
    }
    try {
      localStorage.setItem(SIDEBAR_KEY, on ? '1' : '0');
    } catch (e) {}
  }

  function ensureFooter(bar) {
    var footer = bar.querySelector('.vdgo-sidebar-footer');
    if (!footer) {
      footer = document.createElement('div');
      footer.className = 'vdgo-sidebar-footer';

      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'vdgo-collapse';
      btn.setAttribute('aria-label', 'Свернуть или развернуть панель разделов');

      var glyph = document.createElement('span');
      glyph.className = 'vdgo-collapse-glyph';
      glyph.innerHTML = ICONS.panel;

      var label = document.createElement('span');
      label.className = 'vdgo-collapse-label';
      label.textContent = 'Свернуть';

      btn.appendChild(glyph);
      btn.appendChild(label);
      btn.addEventListener('click', function () {
        setCollapsed(html.getAttribute('data-vdgo-sidebar-collapsed') !== '1');
      });
      footer.appendChild(btn);
    }
    if (bar.lastElementChild !== footer) bar.appendChild(footer);

    var saved = '0';
    try {
      saved = localStorage.getItem(SIDEBAR_KEY) || '0';
    } catch (e) {}
    if (html.getAttribute('data-vdgo-sidebar-collapsed') !== '1' && saved === '1') setCollapsed(true);
    if (html.getAttribute('data-vdgo-sidebar-collapsed') === '1' && saved !== '1') setCollapsed(false);
  }

  /* ---------------------------------------------------------------------------
     Главный экран телефона: прямоугольники разделов вместо бокового меню.
     ------------------------------------------------------------------------ */
  function homeScreen() {
    return document.querySelector('.vdgo-home');
  }

  function setHomeVisible(visible) {
    if (visible) html.setAttribute('data-vdgo-home', '1');
    else html.removeAttribute('data-vdgo-home');
  }

  function isHomeVisible() {
    return html.getAttribute('data-vdgo-home') === '1';
  }

  function makeIcon(name) {
    var span = document.createElement('span');
    span.className = 'vdgo-tile-icon';
    span.innerHTML = ICONS[name] || ICONS.boundaries;
    return span;
  }

  function makeTile(title, sub, iconName, className, onClick) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'vdgo-tile' + (className ? ' ' + className : '');
    btn.appendChild(makeIcon(iconName));

    var text = document.createElement('span');
    text.className = 'vdgo-tile-text';
    var name = document.createElement('span');
    name.className = 'vdgo-tile-name';
    name.textContent = title;
    var caption = document.createElement('span');
    caption.className = 'vdgo-tile-sub';
    caption.textContent = sub || '';
    text.appendChild(name);
    text.appendChild(caption);
    btn.appendChild(text);

    var chevron = document.createElement('span');
    chevron.className = 'vdgo-tile-chevron';
    chevron.innerHTML =
      '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="m6.2 3.6 4.4 4.4-4.4 4.4"/></svg>';
    btn.appendChild(chevron);

    btn.addEventListener('click', onClick);
    return btn;
  }

  function findNavButton(prefix) {
    var bar = navBar();
    if (!bar) return null;
    var entries = navEntries(bar);
    for (var i = 0; i < entries.length; i++) {
      if (textOf(entries[i].btn).indexOf(prefix) === 0) return entries[i].btn;
    }
    return null;
  }

  function navigateTo(label) {
    var btn = findNavButton(label);
    if (!btn) return;
    btn.click();
    setHomeVisible(false);
  }

  function navigateToSub(groupLabel, itemLabel) {
    var groupBtn = findNavButton(groupLabel);
    if (!groupBtn) return;
    var wrapper = groupBtn.parentElement && groupBtn.parentElement.classList.contains('relative')
      ? groupBtn.parentElement
      : null;

    function clickItem() {
      var scope = wrapper || navBar();
      if (!scope) return;
      var buttons = scope.querySelectorAll('button');
      for (var i = 0; i < buttons.length; i++) {
        if (textOf(buttons[i]) === itemLabel) {
          buttons[i].click();
          setHomeVisible(false);
          return;
        }
      }
    }

    if (wrapper && wrapper.querySelector('.absolute.z-50')) {
      clickItem();
      return;
    }
    groupBtn.click();
    setTimeout(clickItem, 140);
  }

  var homeView = null;

  function renderHomeView(view) {
    var home = homeScreen();
    if (!home) return;
    homeView = view;
    var inner = home.querySelector('.vdgo-home-inner');
    if (!inner) return;
    inner.textContent = '';

    var header = document.createElement('div');
    header.className = 'vdgo-home-header';

    var grid = document.createElement('div');
    grid.className = 'vdgo-home-grid';

    if (view && HOME_GROUPS[view]) {
      var group = HOME_GROUPS[view];

      var back = document.createElement('button');
      back.type = 'button';
      back.className = 'vdgo-home-back';
      back.setAttribute('aria-label', 'Назад');
      back.innerHTML =
        '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9.8 3.6 5.4 8l4.4 4.4"/></svg>';

      var title = document.createElement('span');
      title.className = 'vdgo-home-title';
      title.textContent = group.title;
      header.appendChild(back);
      header.appendChild(title);
      inner.appendChild(header);

      group.items.forEach(function (item) {
        grid.appendChild(
          makeTile(item, '', 'settings', 'wide', function () {
            navigateToSub(group.title, item);
          })
        );
      });
    } else {
      inner.appendChild(header);
      HOME_TILES.forEach(function (tile) {
        var cls = tile.size === 'wide' ? 'vdgo-tile-wide' : '';
        if (tile.feature) cls += ' vdgo-tile-feature';
        var icon = tile.icon;
        var target = tile.label;
        var groupName = tile.group;
        var tileBtn = makeTile(tile.label, tile.sub, icon, cls, function () {
          if (groupName) showHome(groupName);
          else navigateTo(target);
        });
        if (tile.group) {
          var groupIcon = tileBtn.querySelector('.vdgo-tile-chevron');
          if (groupIcon) groupIcon.innerHTML = '';
        }
        grid.appendChild(tileBtn);
      });
    }

    inner.appendChild(grid);
  }

  function buildHome() {
    var home = document.createElement('div');
    home.className = 'vdgo-home';
    var inner = document.createElement('div');
    inner.className = 'vdgo-home-inner';
    home.appendChild(inner);
    document.body.appendChild(home);
    renderHomeView(homeView);
    home.addEventListener('click', function (event) {
      var back = event.target && event.target.closest ? event.target.closest('.vdgo-home-back') : null;
      if (back) renderHomeView(null);
    });
    return home;
  }

  function showHome(view) {
    if (!isNarrow()) return;
    if (!homeScreen()) buildHome();
    renderHomeView(view || null);
    setHomeVisible(true);
  }

  function ensureHome() {
    if (!isNarrow() || !navBar()) {
      var existing = homeScreen();
      if (existing) existing.remove();
      html.removeAttribute('data-vdgo-home');
      html.removeAttribute('data-vdgo-home-inited');
      return;
    }
    if (!homeScreen()) buildHome();
    /* На первом входе в приложение сразу показываем главный экран, дальше
       состояние запоминаем: вернулись «Домиком» — покажем снова. */
    if (!html.hasAttribute('data-vdgo-home-inited')) {
      html.setAttribute('data-vdgo-home-inited', '1');
      setHomeVisible(true);
      renderHomeView(null);
    }
  }

  /* ---------------------------------------------------------------------------
     Полоса на телефоне: знак, название и одна кнопка «Домик».
     ------------------------------------------------------------------------ */
  function buildTitlebar() {
    var bar = document.createElement('div');
    bar.className = 'vdgo-titlebar';

    var house = document.createElement('button');
    house.type = 'button';
    house.className = 'vdgo-house';
    house.setAttribute('aria-label', 'На главный экран');
    house.setAttribute('title', 'На главный экран');
    house.innerHTML = ICONS.home;
    house.addEventListener('click', function () {
      showHome(null);
    });
    bar.appendChild(house);

    var mark = document.createElement('img');
    mark.className = 'vdgo-titlebar-mark';
    mark.src = './icon.svg';
    mark.alt = '';
    mark.width = 26;
    mark.height = 26;
    mark.setAttribute('aria-hidden', 'true');
    bar.appendChild(mark);

    var brand = document.createElement('span');
    brand.className = 'vdgo-titlebar-brand';
    brand.innerHTML = 'ВДГО <em>Мастер</em>';
    bar.appendChild(brand);

    document.body.insertBefore(bar, document.body.firstChild);
    return bar;
  }

  /* Полоса и главный экран нужны только на узком экране и только после входа:
     на логине навигации нет. */
  function ensureBar() {
    var bar = navBar();
    var narrow = isNarrow();
    var titlebar = document.querySelector('.vdgo-titlebar');

    if (!bar || !narrow) {
      if (titlebar) titlebar.remove();
      html.removeAttribute('data-vdgo-bar');
      html.removeAttribute('data-vdgo-drawer');
      html.removeAttribute('data-vdgo-sidebar-open');
      var stale = homeScreen();
      if (stale) stale.remove();
      html.removeAttribute('data-vdgo-home');
      html.removeAttribute('data-vdgo-home-inited');
      return;
    }
    if (!titlebar) titlebar = buildTitlebar();
    html.setAttribute('data-vdgo-bar', '1');
    ensureHome();
  }

  /* ---------------------------------------------------------------------------
     Тёмная тема — единственная. Приложение само ставит data-theme из
     localStorage; фиксируем тёмный режим и прячем переключатель темы в
     «Настройках», чтобы выбор не расходился с оформлением.
     ------------------------------------------------------------------------ */
  function forceTheme() {
    if (html.getAttribute('data-theme') !== 'dark') html.setAttribute('data-theme', 'dark');
    html.style.colorScheme = 'dark';
    try {
      localStorage.setItem('vdgo_theme', 'dark');
    } catch (e) {}
  }

  var THEME_CARD_SELECTOR = 'h3'; /* карточку ищем по заголовку ниже */

  function hideThemeCard() {
    var headings = document.querySelectorAll('#root main h3');
    for (var i = 0; i < headings.length; i++) {
      var heading = headings[i];
      var text = String(heading.textContent || '').trim();
      if (text !== 'Тема оформления') continue;
      var card = heading.closest('div');
      while (card && card !== document.body) {
        var cls = String(card.className || '');
        if (cls.indexOf('border') !== -1 && cls.indexOf('rounded') !== -1) break;
        card = card.parentElement;
      }
      if (card && card !== document.body && card.parentElement) card.parentElement.removeChild(card);
    }

    /* Страховка: если карточку пересобрали с другой разметкой, убираем её по
       кнопкам переключения темы. */
    var buttons = document.querySelectorAll('#root main button');
    for (var b = 0; b < buttons.length; b++) {
      var label = String(buttons[b].textContent || '').trim();
      if (label !== 'Светлая' && label !== 'Тёмная') continue;
      var box = buttons[b].closest('div');
      while (box && box !== document.body) {
        var klass = String(box.className || '');
        if (klass.indexOf('border') !== -1 && klass.indexOf('rounded') !== -1) {
          if (box.parentElement) box.parentElement.removeChild(box);
          break;
        }
        box = box.parentElement;
      }
    }
  }

  /* ---------------------------------------------------------------------------
     Цвет системной полосы: графитовый, как фон приложения
     ------------------------------------------------------------------------ */
  function syncThemeColor() {
    var meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) return;
    var color = '#0a0a0a';
    if (meta.getAttribute('content') !== color) meta.setAttribute('content', color);
  }

  /* ---------------------------------------------------------------------------
     Перерисовка после React: применяем всё заново
     ------------------------------------------------------------------------ */
  function decorate() {
    forceTheme();
    var bar = navBar();
    if (bar) {
      ensureBrand(bar);
      ensureGroups(bar);
      paintIcons(bar);
      ensureFooter(bar);
      html.setAttribute('data-vdgo-sidebar', '1');
    } else {
      html.removeAttribute('data-vdgo-sidebar');
    }
    ensureBar();
    hideThemeCard();
    syncThemeColor();
  }

  var scheduled = false;
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(function () {
      scheduled = false;
      decorate();
    });
  }

  function start() {
    html.setAttribute('data-vdgo-chrome', '1');
    forceTheme();
    decorate();

    if (window.MutationObserver) {
      new MutationObserver(function () {
        forceTheme();
        syncThemeColor();
      }).observe(html, {
        attributes: true,
        attributeFilter: ['data-theme']
      });
      var root = document.getElementById('root');
      if (root) {
        new MutationObserver(function () {
          schedule();
        }).observe(root, { childList: true, subtree: true });
      }
    }

    window.addEventListener('resize', schedule);
    window.addEventListener('orientationchange', schedule);

    /* Подстраховка: если React пересобрал меню без изменения #root (редко),
       добираем оформление по таймеру. */
    setInterval(decorate, 2500);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
