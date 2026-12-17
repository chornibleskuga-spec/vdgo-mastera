#!/usr/bin/env node
/* =============================================================================
   ВДГО Мастер — локальный сервер
   -----------------------------------------------------------------------------
   Приложение статическое, но открывать index.html как файл нельзя: браузер
   блокирует модули и service worker на file://. Этот скрипт раздаёт папку
   репозитория по http://127.0.0.1:4173 — без зависимостей, только Node.js.

   Запуск:  node server.js       (или start.bat на Windows)
   Порт:    PORT=8080 node server.js
   ============================================================================= */
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 4173);

/* Конвертация .xls → .xlsx через установленный Excel (COM). Нужна, чтобы
   сохранить встроенный в акт Visio-чертёж: SheetJS читает только данные.
   На GitHub Pages этого эндпоинта нет — приложение переходит на запасной путь. */
function convertXlsToXlsx(buffer) {
  const attempt = () =>
    new Promise((resolve, reject) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vdgo-xls-'));
      const input = path.join(dir, 'act.xls');
      const output = path.join(dir, 'act.xlsx');
      fs.writeFileSync(input, buffer);
      const script = path.join(root, 'tools', 'convert-xls.ps1');
      execFile(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-In', input, '-Out', output],
        { timeout: 120000, windowsHide: true },
        (error, stdout, stderr) => {
          const clean = () => fs.rmSync(dir, { recursive: true, force: true });
          if (error || !fs.existsSync(output)) {
            clean();
            reject(new Error((stderr || stdout || error.message || 'Excel недоступен').trim().slice(0, 500)));
            return;
          }
          const data = fs.readFileSync(output);
          clean();
          resolve(data);
        }
      );
    });
  /* Excel через COM иногда не успевает отпустить предыдущий экземпляр —
     одна повторная попытка заметно снижает число ложных ошибок. */
  return attempt().catch(() => new Promise((resolve) => setTimeout(resolve, 900)).then(attempt));
}

/* Превращение готового .docx (акт ТО) в PDF через установленный Word.
   Нужно для кнопки «Печать»: браузер открывает PDF и печатает без Word. */
function convertDocxToPdf(buffer) {
  const attempt = () =>
    new Promise((resolve, reject) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vdgo-pdf-'));
      const input = path.join(dir, 'act.docx');
      const output = path.join(dir, 'act.pdf');
      fs.writeFileSync(input, buffer);
      const script = path.join(root, 'tools', 'docx-to-pdf.ps1');
      execFile(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-In', input, '-Out', output],
        { timeout: 120000, windowsHide: true },
        (error, stdout, stderr) => {
          const clean = () => fs.rmSync(dir, { recursive: true, force: true });
          if (error || !fs.existsSync(output)) {
            clean();
            reject(new Error((stderr || stdout || error.message || 'Word недоступен').trim().slice(0, 500)));
            return;
          }
          const data = fs.readFileSync(output);
          clean();
          resolve(data);
        }
      );
    });
  return attempt().catch(() => new Promise((resolve) => setTimeout(resolve, 900)).then(attempt));
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8'
};

const server = http.createServer((req, res) => {
  let urlPath;
  try {
    urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  } catch {
    res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' }).end('Некорректный адрес');
    return;
  }

  if (req.method === 'POST' && urlPath === '/api/xls-to-xlsx') {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= 40 * 1024 * 1024) chunks.push(chunk);
    });
    req.on('end', () => {
      if (size > 40 * 1024 * 1024) {
        res.writeHead(413, { 'content-type': 'text/plain; charset=utf-8' }).end('Файл слишком большой');
        return;
      }
      convertXlsToXlsx(Buffer.concat(chunks))
        .then((data) => {
          res.writeHead(200, {
            'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'content-length': data.length,
            'cache-control': 'no-store'
          });
          res.end(data);
        })
        .catch((error) => {
          res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' }).end(String(error.message || error));
        });
    });
    return;
  }

  if (req.method === 'POST' && urlPath === '/api/docx-to-pdf') {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= 40 * 1024 * 1024) chunks.push(chunk);
    });
    req.on('end', () => {
      if (size > 40 * 1024 * 1024) {
        res.writeHead(413, { 'content-type': 'text/plain; charset=utf-8' }).end('Файл слишком большой');
        return;
      }
      convertDocxToPdf(Buffer.concat(chunks))
        .then((data) => {
          res.writeHead(200, {
            'content-type': 'application/pdf',
            'content-length': data.length,
            'cache-control': 'no-store'
          });
          res.end(data);
        })
        .catch((error) => {
          res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' }).end(String(error.message || error));
        });
    });
    return;
  }

  // Корень и любые вложенные пути, но не выше папки проекта.
  const target = path.normalize(path.join(root, urlPath));
  if (!target.startsWith(root)) {
    res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' }).end('Доступно только внутри папки приложения');
    return;
  }

  fs.stat(target, (error, stat) => {
    let file = target;
    if (error || stat.isDirectory()) {
      file = path.join(stat && stat.isDirectory() ? target : root, 'index.html');
    }
    fs.readFile(file, (readError, data) => {
      if (readError) {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Не найдено: ' + urlPath);
        return;
      }
      res.writeHead(200, {
        'content-type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'cache-control': 'no-store'
      });
      res.end(data);
    });
  });
});

server.listen(port, '127.0.0.1', () => {
  const url = 'http://127.0.0.1:' + port + '/';
  console.log('ВДГО Мастер: ' + url);
  console.log('Остановить сервер — Ctrl+C');
});
