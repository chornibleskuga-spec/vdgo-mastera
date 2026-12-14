#!/usr/bin/env node
/* =============================================================================
   Патч поиска по прейскуранту
   -----------------------------------------------------------------------------
   В собранном приложении поиск — это одно правило в компоненте прейскуранта:

       m = T => !e || T.name.toLowerCase().includes(h) || T.code.toLowerCase().includes(h)

   Оно ищет всю строку целиком, поэтому «замена плиты» не находит ничего.
   Скрипт заменяет правило на вызов window.__vdgoPriceMatch (файл
   price-search.js, подключается до бандла) и уточняет подсказку в поле поиска.

   Скрипт идемпотентный: если новое правило уже стоит — это не ошибка.

   Использование:
     node tools/price-patches.mjs            — применить к assets/index-*.js
     node tools/price-patches.mjs --check    — только проверить
     node tools/price-patches.mjs --bundle=<путь>
   ============================================================================= */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const args = process.argv.slice(2);
const checkOnly = args.includes('--check');
const bundleArg = args.find((a) => a.startsWith('--bundle='));

function defaultBundle() {
  const assets = path.join(root, 'assets');
  const candidates = fs
    .readdirSync(assets)
    .filter((f) => /^index-.*\.js$/.test(f))
    .map((f) => path.join(assets, f));
  if (candidates.length !== 1) {
    throw new Error(
      `В assets/ должен быть ровно один index-*.js, найдено ${candidates.length}: ` +
        candidates.map((p) => path.basename(p)).join(', ')
    );
  }
  return candidates[0];
}

const bundle = bundleArg ? path.resolve(bundleArg.slice('--bundle='.length)) : defaultBundle();

/* Старое правило: поиск всей строкой по названию и коду. */
const OLD_MATCH =
  ',m=T=>!e||T.name.toLowerCase().includes(h)||T.code.toLowerCase().includes(h),g=[];';
/* Новое правило: если загружен price-search.js — ищем по словам, формам слов,
   сокращениям и разделам; если нет — прежний поиск как запасной вариант. */
const NEW_MATCH =
  ',m=T=>!e||(typeof window.__vdgoPriceMatch=="function"?window.__vdgoPriceMatch(T,e):T.name.toLowerCase().includes(h)||T.code.toLowerCase().includes(h)),g=[];';

const OLD_PLACEHOLDER = 'placeholder:"Поиск по коду или названию..."';
const NEW_PLACEHOLDER = 'placeholder:"Поиск: замена плиты, ГС, ВПГ, котёл…"';

/* Старая подсказка над таблицей: «Вызов + Обследование = ... авто, кроме ПУГ» —
   формула и оговорка про ПУГ. Заменяем на одну понятную строку. */
const OLD_REMARK =
  'children:["Вызов (",e0," ₽) + Обследование (",t0," ₽) = ",e0+t0," ₽ авто, ",x.jsx("strong",{children:"кроме"})," ПУГ"]';
const NEW_REMARK = 'children:["Вызов слесаря = ",e0+t0," ₽"]';

const PATCHES = [
  { name: 'поиск', from: OLD_MATCH, to: NEW_MATCH },
  { name: 'подсказка', from: OLD_PLACEHOLDER, to: NEW_PLACEHOLDER },
  { name: 'строка про вызов', from: OLD_REMARK, to: NEW_REMARK }
];

const source = fs.readFileSync(bundle, 'utf8');
let out = source;
const report = [];

for (const patch of PATCHES) {
  const hasOld = out.includes(patch.from);
  const hasNew = out.includes(patch.to);
  if (hasOld) {
    out = out.replace(patch.from, patch.to);
    report.push(`${patch.name}: применено`);
  } else if (hasNew) {
    report.push(`${patch.name}: уже применено`);
  } else {
    throw new Error(`${patch.name}: не найдена ни старая, ни новая версия строки — патч не применим`);
  }
}

const changed = out !== source;
console.log(`Бандл: ${path.relative(root, bundle)}`);
for (const line of report) console.log('  ' + line);

if (checkOnly) {
  console.log(changed ? '  результат: НЕ применено (--check)' : '  результат: всё на месте');
  process.exit(0);
}
if (changed) {
  fs.writeFileSync(bundle, out);
  console.log('  файл обновлён');
} else {
  console.log('  файл не изменён');
}
