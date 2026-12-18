import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { trim } from '../../web/functions/api/lasttrain.js';

export const directory = new URL('../../../orchestration/research/조사2_원문/', import.meta.url);
export function originals() {
  // 조사2의 방향 1 평일·토요일 파일명은 방향 숫자를 생략한다.
  const files = [21,22,213,221,222,223,41,42,413,421,422,423]
    .map(id => new URL('train' + id + '.json', directory));
  const fetched = new Date(Math.max(...files.map(file => statSync(file).mtimeMs))).toISOString();
  return { responses: files.map(file => JSON.parse(readFileSync(file, 'utf8'))), fetched };
}

if (import.meta.main) {
  const { responses, fetched } = originals();
  writeFileSync(new URL('../../web/data/last_train_snapshot.json', import.meta.url),
    JSON.stringify(trim(responses, fetched), null, 2) + '\n');
}
