#!/usr/bin/env node
/* =============================================================================
   Патч навигации собранного приложения
   -----------------------------------------------------------------------------
   Репозиторий хранит собранный интерфейс (assets/index-*.js), исходников
   приложения в нём нет. Навигация — единственное, что меняется патчем:
   список разделов и список пунктов подменю «История» — это два массива
   констант в бандле, их текст стабилен.

   Скрипт применяет цепочку правок от исходного списка к текущему: сначала
   убирались «Диспетчер», «Калькулятор», «Табельные номера», затем — «Нет дома»
   и «Напоминания», добавлен «Раздел границ». Поэтому в списке несколько
   допустимых исходных вариантов; применяется тот, который найден.

   Скрипт идемпотентный: если итоговый массив уже на месте — это не ошибка.
   Если нет ни одного известного варианта — ошибка, файл не меняется.

   Использование:
     node tools/nav-patches.mjs            — применить к assets/index-*.js
     node tools/nav-patches.mjs --check    — только проверить, ничего не писать
     node tools/nav-patches.mjs --bundle=<путь>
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

/* --- Итоговая навигация -----------------------------------------------------
   Рабочий день: Работа, KPI планшет, Кассы.
   Инструменты: Прейскурант, Раздел границ, Журнал выдачи проектов.
   История: кейсы и KPI («История НД» удалена вместе с разделом «Нет дома»).
   -------------------------------------------------------------------------- */
const NAV_FINAL =
  'kD=[{id:"work",label:"Работа"},{id:"kpi",label:"KPI планшет"},{id:"cash",label:"Кассы"},{id:"price",label:"Прейскурант"},{id:"boundaries",label:"Раздел границ"},{id:"project-journal",label:"Журнал выдачи проектов"}]';

/* Варианты, которые могли остаться в бандле до текущей правки. */
const NAV_VARIANTS = [
  /* с «Разделом границ», до журнала */
  'kD=[{id:"work",label:"Работа"},{id:"kpi",label:"KPI планшет"},{id:"cash",label:"Кассы"},{id:"price",label:"Прейскурант"},{id:"boundaries",label:"Раздел границ"}]',
  /* исходный список приложения */
  'kD=[{id:"work",label:"Работа"},{id:"kpi",label:"KPI планшет"},{id:"tabel",label:"Табельные номера"},{id:"price",label:"Прейскурант"},{id:"not-home",label:"Нет дома"},{id:"dispatcher",label:"Диспетчер"},{id:"cash",label:"Кассы"},{id:"calculator",label:"Калькулятор"},{id:"reminders",label:"Напоминания"}]',
  /* после удаления Диспетчера, Калькулятора, Табельных номеров */
  'kD=[{id:"work",label:"Работа"},{id:"kpi",label:"KPI планшет"},{id:"cash",label:"Кассы"},{id:"not-home",label:"Нет дома"},{id:"price",label:"Прейскурант"},{id:"reminders",label:"Напоминания"}]',
  /* после удаления Диспетчера и «Истории обзвона» */
  'kD=[{id:"work",label:"Работа"},{id:"kpi",label:"KPI планшет"},{id:"cash",label:"Кассы"},{id:"not-home",label:"Нет дома"},{id:"price",label:"Прейскурант"},{id:"reminders",label:"Напоминания"}]'
];

const HISTORY_FINAL =
  'R_=[{id:"case-history",label:"История кейсов"},{id:"kpi-cases",label:"История KPI"}]';
const HISTORY_VARIANTS = [
  'R_=[{id:"case-history",label:"История кейсов"},{id:"kpi-cases",label:"История KPI"},{id:"call-history",label:"История обзвона"},{id:"not-home-history",label:"История НД"}]',
  'R_=[{id:"case-history",label:"История кейсов"},{id:"kpi-cases",label:"История KPI"},{id:"not-home-history",label:"История НД"}]'
];

const source = fs.readFileSync(bundle, 'utf8');
let out = source;
const report = [];

function applyArray(name, finalValue, variants) {
  const hasFinal = out.includes(finalValue);
  if (hasFinal) {
    report.push(`${name}: уже применено`);
    return;
  }
  for (const variant of variants) {
    if (out.includes(variant)) {
      out = out.replace(variant, finalValue);
      report.push(`${name}: применено`);
      return;
    }
  }
  throw new Error(`${name}: не найден ни один известный вариант массива — патч не применим`);
}

applyArray('nav', NAV_FINAL, NAV_VARIANTS);
applyArray('history', HISTORY_FINAL, HISTORY_VARIANTS);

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
