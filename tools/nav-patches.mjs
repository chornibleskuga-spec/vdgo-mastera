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
   Рабочий день: Акт ТО, Работа, KPI планшет, Кассы.
   Инструменты: Прейскурант, Напоминания, Раздел границ, Журнал выдачи проектов.
   История: кейсы и KPI («История НД» удалена вместе с разделом «Нет дома»).
   -------------------------------------------------------------------------- */
const NAV_FINAL =
  'kD=[{id:"workday",label:"Акт ТО"},{id:"work",label:"Работа"},{id:"kpi",label:"KPI планшет"},{id:"cash",label:"Кассы"},{id:"price",label:"Прейскурант"},{id:"reminders",label:"Напоминания"},{id:"boundaries",label:"Раздел границ"},{id:"project-journal",label:"Журнал выдачи проектов"}]';

/* Варианты, которые могли остаться в бандле до текущей правки. */
const NAV_VARIANTS = [
  /* предыдущая версия: пункт назывался «Рабочий день» */
  'kD=[{id:"workday",label:"Рабочий день"},{id:"work",label:"Работа"},{id:"kpi",label:"KPI планшет"},{id:"cash",label:"Кассы"},{id:"price",label:"Прейскурант"},{id:"reminders",label:"Напоминания"},{id:"boundaries",label:"Раздел границ"},{id:"project-journal",label:"Журнал выдачи проектов"}]',
  /* без «Рабочего дня» и «Напоминаний» */
  'kD=[{id:"work",label:"Работа"},{id:"kpi",label:"KPI планшет"},{id:"cash",label:"Кассы"},{id:"price",label:"Прейскурант"},{id:"boundaries",label:"Раздел границ"},{id:"project-journal",label:"Журнал выдачи проектов"}]',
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

/* Напоминания: два состояния вместо трёх — «Не решен» / «Выполнен».
   Внутренние значения статусов оставляем прежними («Выполнен»), чтобы старые
   заметки не ломались; просто убираем третий вариант «В процессе». */
const REMINDERS_STATUS_OLD = '"Не решен","В процессе","Выполнен';
const REMINDERS_STATUS_NEW = '"Не решен","Выполнен';
let remindersChanged = false;
if (out.includes(REMINDERS_STATUS_OLD)) {
  out = out.split(REMINDERS_STATUS_OLD).join(REMINDERS_STATUS_NEW);
  remindersChanged = true;
}
/* На случай, если в бандл уже попали подписи «Решен» — возвращаем прежние. */
if (out.includes('"Не решен","Решен')) {
  out = out.split('"Не решен","Решен').join(REMINDERS_STATUS_NEW);
  remindersChanged = true;
}
['r0={Решен:', 'kF={Решен:'].forEach((oldKey) => {
  const newKey = oldKey.replace('Решен', 'Выполнен');
  if (out.includes(oldKey)) {
    out = out.split(oldKey).join(newKey);
    remindersChanged = true;
  }
});
report.push(remindersChanged ? 'reminders: статусы сведены к двум («Не решен» / «Выполнен»)' : 'reminders: статусы уже сведены к двум');

/* Кейсы: карточки слесарей без адресов изначально свёрнуты.
   Начальное состояние остаётся «все раскрыты» — иначе автоимпорт адресов
   не находит поле ввода. Сворачивание делает эффект после того, как адреса
   загружены: при D > 0 пустые карточки закрываются, остальные раскрыты. */
const CASES_STATE_FINAL =
  'const[y,_]=Z.useState(()=>{const R={};for(const F of t)R[F.id]=!0;return R})';
const CASES_STATE_PER_WORKER =
  'const[y,_]=Z.useState(()=>{const R={};for(const F of t){const A=(e.assignments||[]).find(C=>C.workerId===F.id);R[F.id]=!!(A&&A.addresses&&A.addresses.length)}return R})';
if (out.includes(CASES_STATE_PER_WORKER)) {
  out = out.replace(CASES_STATE_PER_WORKER, CASES_STATE_FINAL);
  report.push('cases: начальное состояние карточек возвращено (автоимпорт адресов)');
} else if (out.includes(CASES_STATE_FINAL)) {
  report.push('cases: начальное состояние карточек в порядке');
} else {
  throw new Error('cases: не найден код начального состояния карточек кейса — патч не применим');
}

const CASES_EFFECT =
  'Z.useEffect(()=>{const V=()=>{if(window.__vdgoCaseImporting)return;_(R=>{const N={...R};for(const F of t){const A=(e.assignments||[]).find(C=>C.workerId===F.id);N[F.id]=D>0?!!(A&&A.addresses&&A.addresses.length):!0}return N})};V();window.addEventListener("vdgo-case-import-done",V);return()=>window.removeEventListener("vdgo-case-import-done",V)},[D]);';
const CASES_EFFECT_VARIANTS = [
  'Z.useEffect(()=>{_(R=>{const N={...R};for(const F of t){const A=(e.assignments||[]).find(C=>C.workerId===F.id);N[F.id]=!!(A&&A.addresses&&A.addresses.length)}return N})},[e.assignments]);',
  'Z.useEffect(()=>{_(R=>{const N={...R};for(const F of t){const A=(e.assignments||[]).find(C=>C.workerId===F.id);N[F.id]=!!(A&&A.addresses&&A.addresses.length)}return N})},[D]);',
  'Z.useEffect(()=>{_(R=>{const N={...R};for(const F of t){const A=(e.assignments||[]).find(C=>C.workerId===F.id);N[F.id]=D>0?!!(A&&A.addresses&&A.addresses.length):!0}return N})},[D]);'
];
const CASES_ANCHOR =
  'return F?F.addresses:[]};return x.jsxs("div",{className:"h-full flex flex-col",children:[';
if (out.includes(CASES_EFFECT)) {
  report.push('cases: авто-сворачивание при импорте адресов уже применено');
} else {
  let replaced = false;
  for (const variant of CASES_EFFECT_VARIANTS) {
    if (out.includes(variant)) {
      out = out.replace(variant, CASES_EFFECT);
      report.push('cases: авто-сворачивание при импорте адресов');
      replaced = true;
      break;
    }
  }
  if (!replaced) {
    if (out.includes(CASES_ANCHOR)) {
      out = out.replace(
        CASES_ANCHOR,
        'return F?F.addresses:[]};' + CASES_EFFECT + 'return x.jsxs("div",{className:"h-full flex flex-col",children:['
      );
      report.push('cases: авто-сворачивание при импорте адресов');
    } else {
      throw new Error('cases: не найден якорь для автообновления карточек кейса — патч не применим');
    }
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
