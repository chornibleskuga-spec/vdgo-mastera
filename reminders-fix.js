/* =============================================================================
   ВДГО Мастер — «Напоминания»
   -----------------------------------------------------------------------------
   В приложении остался старый компонент напоминаний (календарь, заметки на
   дату, статусы). Возвращаем его в меню, убираем лишнюю кнопку «назад» в
   меню приложений (там был калькулятор) и сводим статусы заметок к двум:
   «Не решен» / «Выполнен». Старые заметки со статусом «В процессе» считаем
   нерешёнными.
   ============================================================================= */
(function () {
  'use strict';

  function isRemindersView() {
    var nav = document.querySelector('#root > div > div.h-9');
    if (!nav) return false;
    var buttons = nav.querySelectorAll('button');
    for (var i = 0; i < buttons.length; i++) {
      var text = String(buttons[i].textContent || '').trim();
      if (text.indexOf('Напоминания') !== 0) continue;
      var style = buttons[i].getAttribute('style') || '';
      if (style.indexOf('sidebar-active-bg') !== -1) return true;
    }
    return false;
  }

  function hideBackButton() {
    if (!isRemindersView()) return;
    var headers = document.querySelectorAll('main span, main div');
    for (var i = 0; i < headers.length; i++) {
      var el = headers[i];
      if (String(el.textContent || '').trim() !== 'Напоминания') continue;
      var parent = el.parentElement;
      if (!parent) continue;
      var prev = parent.previousElementSibling;
      if (prev && prev.tagName === 'BUTTON') {
        if (!prev.classList.contains('vdgo-rem-back-hide')) prev.classList.add('vdgo-rem-back-hide');
      }
      var first = parent.parentElement && parent.parentElement.querySelector('button');
      if (first && !first.classList.contains('vdgo-rem-back-hide')) first.classList.add('vdgo-rem-back-hide');
    }
  }

  function migrateNotes() {
    try {
      var raw = localStorage.getItem('vdgo_notes');
      if (!raw) return;
      var notes = JSON.parse(raw);
      if (!Array.isArray(notes)) return;
      var changed = false;
      notes.forEach(function (note) {
        if (note && note.status === 'В процессе') {
          note.status = 'Не решен';
          changed = true;
        }
      });
      if (changed) {
        localStorage.setItem('vdgo_notes', JSON.stringify(notes));
        window.dispatchEvent(new CustomEvent('vdgo_data_changed'));
      }
    } catch (e) {}
  }

  function run() {
    hideBackButton();
  }

  migrateNotes();
  if (window.MutationObserver) {
    new MutationObserver(run).observe(document.body, { childList: true, subtree: true });
  }
  document.addEventListener('click', function () {
    setTimeout(run, 60);
  }, true);
  setInterval(run, 1000);
  window.addEventListener('load', migrateNotes);
})();
