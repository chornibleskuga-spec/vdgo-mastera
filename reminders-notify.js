/* =============================================================================
   ВДГО Мастер — уведомления о задачах
   -----------------------------------------------------------------------------
   • Вверху слева появляется небольшое окно: одна задача текстом и «Ещё N».
   • Клик по окну убирает его и открывает «Напоминания».
   • Задачи на сегодня и просроченные невыполненные попадают в журнал
     уведомлений; выполненные — удаляются и не уведомляются.
   • Ниже календаря в «Напоминаниях» выводится окно «Уведомления» со всеми
     накопленными уведомлениями; кнопка «Очистить» очищает журнал и больше не
     уведомляет по этим задачам.
   ============================================================================= */
(function () {
  'use strict';

  var TOAST_ID = 'vdgo-reminder-toast';
  var PANEL_ID = 'vdgo-reminder-center';
  var NOTES_KEY = 'vdgo_notes';
  var ALERTS_KEY = 'vdgo_reminder_alerts';
  var CLEARED_KEY = 'vdgo_reminder_alerts_cleared';

  var toastSig = '';
  var panelSig = '';

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function todayISO() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function formatISO(iso) {
    var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? m[3] + '.' + m[2] + '.' + m[1] : String(iso || '');
  }

  function plural(n) {
    var mod10 = n % 10;
    var mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return 'задача';
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'задачи';
    return 'задач';
  }

  function readJson(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return fallback;
      var parsed = JSON.parse(raw);
      return parsed == null ? fallback : parsed;
    } catch (e) {
      return fallback;
    }
  }

  function writeJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {}
  }

  function readNotes() {
    var notes = readJson(NOTES_KEY, []);
    return Array.isArray(notes) ? notes : [];
  }

  function isDone(note) {
    return note && (note.status === 'Выполнен' || note.status === 'Решен');
  }

  function alertKey(note) {
    return String(note.id) + '|' + String(note.date);
  }

  function activeDueNotes() {
    var today = todayISO();
    return readNotes()
      .filter(function (note) {
        return note && note.date && note.date <= today && !isDone(note) && String(note.text || '').trim();
      })
      .sort(function (a, b) {
        if (a.date !== b.date) return a.date < b.date ? -1 : 1;
        return (Number(a.id) || 0) - (Number(b.id) || 0);
      });
  }

  function loadAlerts() {
    var list = readJson(ALERTS_KEY, []);
    return Array.isArray(list) ? list : [];
  }

  function loadCleared() {
    var list = readJson(CLEARED_KEY, []);
    return Array.isArray(list) ? list.filter(function (key) { return typeof key === 'string'; }) : [];
  }

  /* Синхронизировать журнал с заметками: добавляем уведомления по должным
     невыполненным задачам, убираем выполненные/удалённые, чистим старые
     отметки «очищено». */
  function normalizeAlerts() {
    var active = activeDueNotes();
    var activeMap = {};
    active.forEach(function (note) { activeMap[alertKey(note)] = note; });

    var alerts = loadAlerts();
    var cleared = loadCleared();
    var clearedSet = {};
    cleared.forEach(function (key) { clearedSet[key] = 1; });
    var nextCleared = cleared.filter(function (key) { return !!activeMap[key]; });

    var existing = {};
    alerts.forEach(function (item) {
      if (!item) return;
      var key = String(item.noteId) + '|' + String(item.date);
      if (activeMap[key]) existing[key] = item;
    });

    var next = [];
    active.forEach(function (note) {
      var key = alertKey(note);
      if (clearedSet[key]) return;
      var old = existing[key];
      if (old) {
        if (old.text !== note.text) old.text = note.text;
        if (typeof old.seen !== 'boolean') old.seen = false;
        next.push(old);
      } else {
        next.push({
          id: 'a-' + key,
          noteId: note.id,
          date: note.date,
          text: String(note.text || '').trim(),
          seen: false,
          createdAt: new Date().toISOString()
        });
      }
    });

    next.sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      return (Number(a.noteId) || 0) - (Number(b.noteId) || 0);
    });

    if (JSON.stringify(next) !== JSON.stringify(alerts)) writeJson(ALERTS_KEY, next);
    if (JSON.stringify(nextCleared) !== JSON.stringify(cleared)) writeJson(CLEARED_KEY, nextCleared);
    return { alerts: next, cleared: nextCleared };
  }

  function markAllSeen() {
    var result = normalizeAlerts();
    var changed = false;
    result.alerts.forEach(function (item) {
      if (!item.seen) {
        item.seen = true;
        changed = true;
      }
    });
    if (changed) writeJson(ALERTS_KEY, result.alerts);
    return result.alerts;
  }

  function clearAlerts() {
    var result = normalizeAlerts();
    var cleared = result.cleared.slice();
    result.alerts.forEach(function (item) {
      var key = String(item.noteId) + '|' + String(item.date);
      if (cleared.indexOf(key) === -1) cleared.push(key);
    });
    writeJson(CLEARED_KEY, cleared);
    writeJson(ALERTS_KEY, []);
  }

  /* ------------------------------------------------------------- навигация */
  function navBar() {
    return document.querySelector('#root > div > div.h-9');
  }

  function remindersButton() {
    var nav = navBar();
    if (!nav) return null;
    var buttons = nav.querySelectorAll('button');
    for (var i = 0; i < buttons.length; i++) {
      if (String(buttons[i].textContent || '').trim().indexOf('Напоминания') === 0) return buttons[i];
    }
    return null;
  }

  function openReminders() {
    markAllSeen();
    var btn = remindersButton();
    if (btn) btn.click();
    document.documentElement.removeAttribute('data-vdgo-home');
    if (!btn) {
      var tiles = document.querySelectorAll('.vdgo-home button');
      for (var i = 0; i < tiles.length; i++) {
        if (String(tiles[i].textContent || '').indexOf('Напоминания') === 0) {
          tiles[i].click();
          break;
        }
      }
    }
    setTimeout(sync, 80);
    setTimeout(sync, 350);
  }

  /* ------------------------------------------------------------------- тост */
  function iconBell() {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2.4c1.9 0 3.4 1.5 3.4 3.4v2.3c0 1.1.4 1.9 1 2.5H3.6c.6-.6 1-1.4 1-2.5V5.8c0-1.9 1.5-3.4 3.4-3.4z"/><path d="M6.5 12.4a1.6 1.6 0 0 0 3 0"/></svg>';
  }

  function removeToast() {
    var el = document.getElementById(TOAST_ID);
    if (el) el.remove();
    toastSig = '';
  }

  function makeToast(unseen) {
    var first = unseen[0];
    var rest = unseen.length - 1;
    var el = document.createElement('div');
    el.id = TOAST_ID;
    el.className = 'vdgo-reminder-toast';
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '0');
    el.setAttribute('aria-label', 'Открыть напоминания');
    el.title = 'Открыть «Напоминания»';

    var head = document.createElement('div');
    head.className = 'vdgo-reminder-toast-head';

    var icon = document.createElement('span');
    icon.className = 'vdgo-reminder-toast-icon';
    icon.innerHTML = iconBell();

    var title = document.createElement('div');
    title.className = 'vdgo-reminder-toast-title';
    title.textContent = 'Уведомления';

    var close = document.createElement('button');
    close.type = 'button';
    close.className = 'vdgo-reminder-toast-close';
    close.setAttribute('aria-label', 'Закрыть уведомление');
    close.title = 'Закрыть';
    close.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="m4.2 4.2 7.6 7.6M11.8 4.2l-7.6 7.6"/></svg>';
    close.addEventListener('click', function (event) {
      event.stopPropagation();
      markAllSeen();
      removeToast();
      setTimeout(sync, 60);
    });

    head.appendChild(icon);
    head.appendChild(title);
    head.appendChild(close);

    var task = document.createElement('div');
    task.className = 'vdgo-reminder-toast-task';
    var dot = document.createElement('span');
    dot.className = 'vdgo-reminder-toast-dot';
    var text = document.createElement('span');
    text.className = 'vdgo-reminder-toast-text';
    text.textContent = String(first.text || '').trim();
    task.appendChild(dot);
    task.appendChild(text);
    el.appendChild(head);
    el.appendChild(task);

    if (rest > 0) {
      var more = document.createElement('div');
      more.className = 'vdgo-reminder-toast-more';
      more.textContent = 'Ещё ' + rest + ' ' + plural(rest);
      el.appendChild(more);
    }

    el.addEventListener('click', function (event) {
      if (event.target && event.target.closest && event.target.closest('.vdgo-reminder-toast-close')) return;
      openReminders();
      removeToast();
    });
    el.addEventListener('keydown', function (event) {
      if (event.target !== el) return;
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        openReminders();
        removeToast();
      } else if (event.key === 'Escape') {
        markAllSeen();
        removeToast();
        setTimeout(sync, 60);
      }
    });

    return el;
  }

  function syncToast(alerts) {
    var unseen = alerts.filter(function (item) { return !item.seen; });
    if (!unseen.length) {
      removeToast();
      return;
    }
    var signature = unseen.map(function (item) {
      return (item.id || '') + ':' + (item.text || '');
    }).join('|');
    if (document.getElementById(TOAST_ID) && signature === toastSig) return;
    removeToast();
    document.body.appendChild(makeToast(unseen));
    toastSig = signature;
  }

  /* --------------------------------------------------- журнал под календарём */
  function remindersLeft() {
    var main = document.querySelector('main');
    if (!main) return null;
    var header = main.querySelector('.border-b span');
    if (!header || String(header.textContent || '').trim() !== 'Напоминания') return null;
    var divs = main.querySelectorAll('div');
    for (var i = 0; i < divs.length; i++) {
      if (String(divs[i].className || '').indexOf('md:w-[380px]') !== -1) return divs[i];
    }
    return null;
  }

  function removePanel() {
    var panel = document.getElementById(PANEL_ID);
    if (panel) panel.remove();
    panelSig = '';
  }

  function renderPanel(alerts) {
    var left = remindersLeft();
    if (!left) {
      removePanel();
      return;
    }
    left.classList.add('vdgo-reminders-left');
    var panel = document.getElementById(PANEL_ID);
    if (!panel) {
      panel = document.createElement('div');
      panel.id = PANEL_ID;
      panel.className = 'vdgo-reminder-center';
    }
    var firstCard = null;
    for (var i = 0; i < left.children.length; i++) {
      if (left.children[i] !== panel) {
        firstCard = left.children[i];
        break;
      }
    }
    if (panel.parentElement !== left || panel.previousElementSibling !== firstCard) {
      if (firstCard && firstCard.parentElement === left) left.insertBefore(panel, firstCard.nextSibling);
      else left.appendChild(panel);
    }

    var signature = alerts.map(function (item) {
      return (item.id || '') + '|' + (item.date || '') + '|' + (item.text || '');
    }).join(';');
    if (panelSig === signature && panel.childNodes.length) return;
    panelSig = signature;

    panel.innerHTML = '';
    var head = document.createElement('div');
    head.className = 'vdgo-reminder-center-head';
    var title = document.createElement('div');
    title.className = 'vdgo-reminder-center-title';
    title.textContent = 'Уведомления';
    if (alerts.length) {
      var count = document.createElement('span');
      count.className = 'vdgo-reminder-center-count';
      count.textContent = String(alerts.length);
      title.appendChild(count);
    }
    head.appendChild(title);

    if (alerts.length) {
      var clear = document.createElement('button');
      clear.type = 'button';
      clear.className = 'vdgo-reminder-center-clear';
      clear.textContent = 'Очистить';
      clear.addEventListener('click', function (event) {
        event.stopPropagation();
        clearAlerts();
        removeToast();
        sync();
      });
      head.appendChild(clear);
    }
    panel.appendChild(head);

    if (!alerts.length) {
      var empty = document.createElement('div');
      empty.className = 'vdgo-reminder-center-empty';
      empty.textContent = 'Уведомлений пока нет';
      panel.appendChild(empty);
      return;
    }

    var list = document.createElement('div');
    list.className = 'vdgo-reminder-center-list';
    alerts.slice().reverse().forEach(function (item) {
      var row = document.createElement('div');
      row.className = 'vdgo-reminder-center-item';
      var date = document.createElement('div');
      date.className = 'vdgo-reminder-center-date';
      date.textContent = formatISO(item.date);
      var text = document.createElement('div');
      text.className = 'vdgo-reminder-center-text';
      text.textContent = String(item.text || '').trim();
      row.appendChild(date);
      row.appendChild(text);
      list.appendChild(row);
    });
    panel.appendChild(list);
  }

  /* -------------------------------------------------------------------- sync */
  function sync() {
    var result = normalizeAlerts();
    var nav = navBar();
    if (!nav) {
      removeToast();
      removePanel();
      return;
    }
    syncToast(result.alerts);
    renderPanel(result.alerts);
  }

  document.addEventListener('DOMContentLoaded', sync);
  window.addEventListener('load', sync);
  window.addEventListener('focus', sync);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) sync();
  });
  document.addEventListener('click', function () {
    setTimeout(sync, 120);
  }, true);
  setInterval(sync, 1500);
  sync();
})();
