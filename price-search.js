/* =============================================================================
   ВДГО Мастер — умный поиск по прейскуранту
   -----------------------------------------------------------------------------
   Приложение ищет по названию и коду простым вхождением всей строки: запрос
   «замена плиты» не находил ничего, потому что в названии слова стоят не подряд.
   Этот слой подключается до бандла и подменяет правило поиска через
   window.__vdgoPriceMatch (правка описана в tools/price-patches.mjs).

   Что умеет:
     • ищет по словам в любом порядке: «замена гс», «замена плиты», «плита»;
     • понимает падежи и формы: «плиты/плиту/плиткой», «горелки/горелку»;
     • знает сокращения и синонимы: ГС ↔ ПУГ ↔ счётчик, ВПГ ↔ колонка,
       АОГВ/АГВ ↔ котёл, ПГ ↔ плита газовая;
     • учитывает раздел прейскуранта: «плита» находит и те работы раздела
       «Плита газовая», в названии которых слова «плита» нет;
     • прощает раскладку: «gkbnf» → «плита», «pfvtyf» → «замена»;
     • прощает одну опечатку в длинном слове;
     • по-прежнему ищет по коду («10.2.5», «196»).
   ============================================================================= */
(function () {
  'use strict';

  /* --- нормализация и стемминг --------------------------------------------- */
  var ENDINGS = [
    'иями', 'ями', 'ами', 'ыми', 'ими', 'ов', 'ев', 'ий', 'ый', 'ая', 'ое', 'ые',
    'ой', 'ей', 'ом', 'ем', 'ах', 'ях', 'ам', 'ям', 'ую', 'юю', 'ить', 'ать',
    'ять', 'еть', 'а', 'я', 'ы', 'и', 'у', 'ю', 'е', 'о', 'ь'
  ];

  function normalize(text) {
    return String(text == null ? '' : text)
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/[^a-zа-я0-9.]+/g, ' ')
      .trim();
  }

  function stem(word) {
    if (word.length <= 3) return word;
    for (var i = 0; i < ENDINGS.length; i++) {
      var ending = ENDINGS[i];
      if (word.length - ending.length >= 3 && word.slice(-ending.length) === ending) {
        return word.slice(0, -ending.length);
      }
    }
    return word;
  }

  /* --- раскладка: латиница → кириллица ------------------------------------- */
  var LAYOUT = {
    q: 'й', w: 'ц', e: 'у', r: 'к', t: 'е', y: 'н', u: 'г', i: 'ш', o: 'щ', p: 'з',
    '[': 'х', ']': 'ъ', a: 'ф', s: 'ы', d: 'в', f: 'а', g: 'п', h: 'р', j: 'о',
    k: 'л', l: 'д', ';': 'ж', "'": 'э', z: 'я', x: 'ч', c: 'с', v: 'м', b: 'и',
    n: 'т', m: 'ь', ',': 'б', '.': 'ю', '`': 'ё'
  };

  function fromLayout(token) {
    if (!/^[a-z.,;'\[\]`]+$/.test(token)) return null;
    var out = '';
    for (var i = 0; i < token.length; i++) {
      var ch = token[i];
      out += LAYOUT[ch] || ch;
    }
    return out;
  }

  /* --- словарь сокращений и синонимов --------------------------------------
     Ключ — нормализованный запрос, значения — варианты, которые ищем в тексте
     (название + код + слова раздела). Падежи и формы доганяет стемминг.
     ------------------------------------------------------------------------ */
  var SYNONYMS = {
    // газовый счётчик / пункт учёта газа
    'гс': ['гс', 'пуг', 'счетчик', 'учет', 'пункт учета'],
    'счетчик': ['счетчик', 'гс', 'пуг', 'учет'],
    'счетчика': ['счетчик', 'гс', 'пуг'],
    'пуг': ['пуг', 'гс', 'счетчик', 'пункт учета'],
    // водонагреватель проточный / колонка
    'впг': ['впг'],
    'колонка': ['колонка', 'впг', 'проточный'],
    'колонку': ['колонка', 'впг', 'проточный'],
    // котлы
    'котел': ['котел', 'аогв', 'агв', 'бойлер'],
    'котёл': ['котел', 'аогв', 'агв', 'бойлер'],
    'аогв': ['аогв', 'агв'],
    'агв': ['агв', 'аогв'],
    // плиты
    'плита': ['плита', 'плит', 'пг'],
    'плиты': ['плита', 'плит', 'пг'],
    'плиту': ['плита', 'плит', 'пг'],
    'плитку': ['плита', 'плит', 'пг'],
    'пг': ['пг', 'плита', 'плит'],
    // действия
    'замена': ['замена', 'замен', 'зам'],
    'заменить': ['замена', 'замен', 'зам'],
    'демонтаж': ['демонтаж', 'демонт', 'снятие', 'снят'],
    'снятие': ['снятие', 'снят', 'демонтаж'],
    'снять': ['снятие', 'снят', 'демонтаж'],
    'установка': ['установка', 'установ'],
    'установить': ['установка', 'установ'],
    'чистка': ['чистка', 'чистк', 'прочистка', 'очистка'],
    'почистить': ['чистка', 'чистк', 'прочистка', 'очистка'],
    'ремонт': ['ремонт', 'рем'],
    'диагностика': ['диагностика', 'диагност', 'обследование'],
    'обследование': ['обследование', 'обследован', 'диагностика']
  };

  /* --- разделы прейскуранта: код 10.2.N → слова раздела --------------------
     Коды идут диапазонами, поэтому раздел вычисляется без дублирования
     403 позиций. Слова раздела участвуют в индексе: так «плита» находит работы
     раздела «Плита газовая», даже если в названии слова «плита» нет.
     ------------------------------------------------------------------------ */
  var RANGES = [
    { from: 0, to: 0, terms: ['вызов', 'обследование', 'диагностика', 'пригодность'] },
    { from: 222, to: 222, terms: ['вызов', 'обследование', 'диагностика', 'пригодность'] },
    { from: 1, to: 51, terms: ['плита', 'плиты', 'газовая', 'пг'] },
    { from: 52, to: 135, terms: ['водонагреватель', 'проточный', 'колонка'] },
    { from: 136, to: 197, terms: ['водонагреватель', 'емкостной', 'котел', 'бойлер'] },
    { from: 198, to: 206, terms: ['агрегат', 'lennox', 'леннокс'] },
    { from: 207, to: 223, terms: ['прочие', 'работы', 'разное'] },
    { from: 224, to: 268, terms: ['котел', 'настенный', 'двухконтурный'] },
    { from: 269, to: 296, terms: ['котел', 'напольный', 'одноконтурный'] },
    { from: 297, to: 320, terms: ['водонагреватель', 'проточный', 'импортный', 'колонка'] },
    { from: 321, to: 322, terms: ['плита', 'газовая', 'дополнительно', 'пг'] },
    { from: 323, to: 328, terms: ['водонагреватель', 'проточный', 'впг', 'колонка'] },
    { from: 329, to: 389, terms: ['водонагреватель', 'емкостной', 'котел', 'бойлер'] }
  ];
  var PUG_TERMS = ['пуг', 'гс', 'счетчик', 'учет', 'блок', 'пгу', 'пункт учета'];

  function sectionTerms(code) {
    var text = String(code || '');
    var match = /^10\.2\.(\d+)/.exec(text);
    if (!match) return /ПУГ/i.test(text) ? PUG_TERMS : [];
    var number = parseInt(match[1], 10);
    for (var i = 0; i < RANGES.length; i++) {
      if (number >= RANGES[i].from && number <= RANGES[i].to) return RANGES[i].terms;
    }
    return [];
  }

  /* --- индекс позиции: считается один раз на код --------------------------- */
  var indexCache = new Map();

  function indexOf(item) {
    var code = String((item && item.code) || '');
    var cached = indexCache.get(code);
    if (cached) return cached;

    var terms = sectionTerms(code);
    var text = normalize([item && item.name, code, terms.join(' ')].join(' '));
    var words = text.split(' ');
    var stems = words.map(stem);
    var index = { text: text, words: words, stems: stems, terms: terms };
    indexCache.set(code, index);
    return index;
  }

  /* --- расстояние Левенштейна для одной опечатки --------------------------- */
  function distanceOne(a, b) {
    if (Math.abs(a.length - b.length) > 1) return false;
    var i = 0;
    var j = 0;
    var edits = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) {
        i++;
        j++;
        continue;
      }
      edits++;
      if (edits > 1) return false;
      if (a.length > b.length) i++;
      else if (b.length > a.length) j++;
      else {
        i++;
        j++;
      }
    }
    return edits + (a.length - i) + (b.length - j) <= 1;
  }

  var variantsCache = new Map();

  function variantsOf(token) {
    var cached = variantsCache.get(token);
    if (cached) return cached;

    var base = SYNONYMS[token] || [token];
    var layout = fromLayout(token);
    var list = base.slice();
    if (layout && layout !== token) {
      list.push(layout);
      var layoutSynonyms = SYNONYMS[layout];
      if (layoutSynonyms) list = list.concat(layoutSynonyms);
    }

    /* Опечатка в слове, для которого есть словарь: «плитты» → «плиты».
       Тогда к запросу применяются те же синонимы, что и к правильному слову —
       иначе одна опечатка отсекает, например, позиции с «ПГ». */
    if (!SYNONYMS[token] && token.length >= 4) {
      var keys = Object.keys(SYNONYMS);
      for (var k = 0; k < keys.length; k++) {
        if (keys[k].length >= 4 && distanceOne(keys[k], token)) {
          list = list.concat(SYNONYMS[keys[k]]);
          break;
        }
      }
    }
    variantsCache.set(token, list);
    return list;
  }

  function tokenMatches(index, token) {
    if (!token) return true;

    /* Код с точками — обычное вхождение подстроки: «10.2.5», «96». */
    if (/^\d/.test(token) && token.indexOf('.') !== -1) {
      return index.text.indexOf(token) !== -1;
    }

    var variants = variantsOf(token);
    for (var i = 0; i < variants.length; i++) {
      var variant = variants[i];
      if (!variant) continue;

      /* Многословный синоним («пункт учета») — прямое вхождение. */
      if (variant.indexOf(' ') !== -1) {
        if (index.text.indexOf(variant) !== -1) return true;
        continue;
      }

      /* Короткие аббревиатуры (гс, пг, впг) ищем словом, иначе они находятся
         внутри случайных слов. */
      if (variant.length <= 3) {
        if (index.words.indexOf(variant) !== -1) return true;
        continue;
      }

      if (index.text.indexOf(variant) !== -1) return true;

      var variantStem = stem(variant);
      if (index.text.indexOf(variantStem) !== -1) return true;

      for (var w = 0; w < index.stems.length; w++) {
        var wordStem = index.stems[w];
        if (wordStem.length < 3) continue;
        if (wordStem.indexOf(variantStem) === 0 || variantStem.indexOf(wordStem) === 0) return true;
      }

      if (variant.length >= 5) {
        for (var d = 0; d < index.words.length; d++) {
          var candidate = index.words[d];
          if (candidate.length >= 5 && distanceOne(candidate, variant)) return true;
        }
      }
    }
    return false;
  }

  /* --- публичное правило поиска -------------------------------------------- */
  function priceMatch(item, query) {
    var normalized = normalize(query);
    if (!normalized) return true;
    var index = indexOf(item);
    var tokens = normalized.split(' ').filter(Boolean);
    for (var i = 0; i < tokens.length; i++) {
      if (!tokenMatches(index, tokens[i])) return false;
    }
    return true;
  }

  window.__vdgoPriceMatch = priceMatch;

  /* Для отладки из консоли: сколько позиций подходит под запрос. */
  window.__vdgoPriceCount = function (items, query) {
    if (!Array.isArray(items)) return 0;
    var count = 0;
    for (var i = 0; i < items.length; i++) if (priceMatch(items[i], query)) count++;
    return count;
  };
})();
