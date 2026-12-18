import { readFileSync, statSync } from 'node:fs';

export function sheet(name) {
  const path = new URL('../../../orchestration/reports/다/' + name + '.txt', import.meta.url);
  // 서울 열린데이터광장 Sheet 응답은 필드명 따옴표가 없고 마지막 쉼표가 있다.
  const raw = readFileSync(path, 'utf8');
  const data = JSON.parse(raw.replace(/([{,]\s*)(\w+):/g, '$1"$2":').replace(/,\s*\]/g, ']'));
  if (data.result !== 'ok') throw new Error(name);
  return { rows: data.list, fetched: statSync(path).mtime.toISOString() };
}
