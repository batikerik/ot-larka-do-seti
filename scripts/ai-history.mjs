// Turns a Claude Code session export (transcript.jsonl) into a readable Markdown log for
// docs/ai-history/. Kept: the person's messages, the AI's replies and one line per action
// (file edited, command run). Dropped: hidden reasoning, tool output, the app's internal
// records and system notes. Email addresses are masked and local paths shortened.
//
// Usage: node scripts/ai-history.mjs <transcript.jsonl> <out.md> "<title>"

import { readFileSync, writeFileSync } from 'node:fs';

const [input, output, title] = process.argv.slice(2);
if (!input || !output || !title) {
  console.error('Usage: node scripts/ai-history.mjs <transcript.jsonl> <out.md> "<title>"');
  process.exit(1);
}

const entries = readFileSync(input, 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((line) => JSON.parse(line));

// The session's own folders become <проект>; the rest of the home folder becomes ~.
const projectRoots = new Set(
  entries.map((e) => e.cwd).filter((c) => typeof c === 'string' && c.length > 0),
);
projectRoots.add('C:\\Users\\admin\\ot-larka-do-seti');

function clean(text) {
  let s = text;
  for (const root of [...projectRoots].sort((a, b) => b.length - a.length)) {
    for (const variant of [root, root.replaceAll('\\', '/'), root.replaceAll('\\', '\\\\')]) {
      s = s.replaceAll(variant, '<проект>');
    }
  }
  s = s.replace(/C:(?:\\\\|\\|\/)Users(?:\\\\|\\|\/)admin/gi, '~');
  // The app's own storage (session transcripts, memory, scratch folders): long ids, no meaning.
  s = s.replace(
    /~(?:\\\\|\\|\/)\.claude(?:\\\\|\\|\/)projects(?:\\\\|\\|\/)[^\s`"')]+/g,
    '<данные Claude Code>',
  );
  s = s.replace(
    /~(?:\\\\|\\|\/)AppData(?:\\\\|\\|\/)Local(?:\\\\|\\|\/)(?:Claude-Data|Temp)[^\s`"')]*/g,
    '<данные приложения>',
  );
  s = s.replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b/gi, '[email скрыт]');
  return s;
}

const stripReminders = (s) =>
  s
    .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '')
    .replace(/<task-notification>[\s\S]*?<\/task-notification>/g, '')
    .trim();

function userText(content) {
  if (typeof content === 'string') return stripReminders(content);
  const parts = [];
  for (const part of content) {
    if (part.type === 'text') parts.push(stripReminders(part.text));
    else if (part.type === 'image') parts.push('*[скриншот]*');
  }
  return parts.filter(Boolean).join('\n\n');
}

const short = (s, n = 140) => {
  const one = String(s ?? '')
    .split('\n')[0]
    .trim();
  return one.length > n ? `${one.slice(0, n)}…` : one;
};

/** One line per action; null for bookkeeping the reader does not need. */
function describeTool(name, input = {}) {
  switch (name) {
    case 'Bash':
    case 'PowerShell':
      return `${name === 'Bash' ? 'Команда' : 'PowerShell'}: ${short(input.description || input.command)}`;
    case 'Read':
      return `Прочитал \`${input.file_path}\``;
    case 'Write':
      return `Записал \`${input.file_path}\``;
    case 'Edit':
      return `Изменил \`${input.file_path}\``;
    case 'Skill':
      return `Навык: ${input.skill}`;
    case 'mcp__ccd_turn__wrap_up':
      return input.recap ? `Итог хода: ${short(input.recap, 400)}` : null;
    case 'mcp__ccd_turn__update_plan':
    case 'ToolSearch':
      return null;
    default: {
      const browser = name.match(/^mcp__(?:Claude_Browser|claude-in-chrome)__(.+)$/);
      if (browser) {
        const what = input.action ?? input.url ?? '';
        return `Браузер: ${browser[1]}${what ? ` (${short(what, 80)})` : ''}`;
      }
      return `Инструмент: ${name.split('__').pop()}`;
    }
  }
}

const time = (iso) => (iso ? iso.replace('T', ' ').slice(0, 16) + ' UTC' : '');

const out = [`# ${title}`, ''];
out.push(
  '> Сгенерировано `scripts/ai-history.mjs` из экспорта сессии Claude Code. Оставлены сообщения',
  '> человека, ответы AI и по строке на каждое действие AI (файл, команда, браузер). Скрыты',
  '> внутренние рассуждения модели, вывод команд и служебные записи приложения; email замаскирован,',
  '> пути сокращены (`<проект>` — папка проекта, `~` — домашняя папка).',
  '',
);

let actions = [];
let firstUser = true;
const flushActions = () => {
  if (actions.length === 0) return;
  out.push(
    `<details><summary>Действия AI: ${actions.length}</summary>`,
    '',
    ...actions.map((a) => `- ${a}`),
    '',
    '</details>',
    '',
  );
  actions = [];
};

for (const e of entries) {
  if (e.isSidechain) continue;
  if (e.type === 'user') {
    const content = e.message?.content;
    if (Array.isArray(content) && content.every((p) => p.type === 'tool_result')) continue;
    if (e.isMeta) continue;
    if (e.isCompactSummary) {
      flushActions();
      out.push(
        '---',
        '',
        '*Контекст разговора стал слишком длинным и был автоматически сжат. Ниже — сводка, с которой AI продолжил работу.*',
        '',
        '<details><summary>Сводка после сжатия</summary>',
        '',
        clean(userText(content)),
        '',
        '</details>',
        '',
      );
      continue;
    }
    const text = clean(userText(content));
    if (!text) continue;
    const human = e.origin?.kind === 'human';
    if (!human && !firstUser) continue; // notifications and other automated turns
    flushActions();
    const who = human ? 'Человек' : 'Задание от предыдущей сессии';
    out.push('---', '', `### ${who} · ${time(e.timestamp)}`, '', text, '');
    firstUser = false;
  } else if (e.type === 'assistant') {
    for (const part of e.message?.content ?? []) {
      if (part.type === 'text' && part.text.trim()) {
        flushActions();
        out.push(`**AI:**`, '', clean(part.text.trim()), '');
      } else if (part.type === 'tool_use') {
        const line = describeTool(part.name, part.input);
        if (line) actions.push(clean(line));
      }
    }
  }
}
flushActions();

writeFileSync(output, out.join('\n'));
console.log(`${output}: ${out.length} lines`);
