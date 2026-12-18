// 작업 폴더의 보관 원문에서 재생성. 원문은 서울 열린데이터광장 dataList/dataView.do
// onepagerow=1000, srvType=S, serviceKind=1, pageNo=1, ssUserId=SAMPLE_VIEW
// sadang.txt: OA-22833, filterCol=ADMINISTRATIVE_DISTRICT, txtFilter=Sadang1, strOrderby=SENSING_TIME DESC
// sales_local.txt: OA-15572, filterCol=TRDAR_CD, txtFilter=3130274
import { writeFileSync } from 'node:fs';
import { sheet } from './sheet.mjs';
import { trim as noise } from '../../web/functions/api/sdot.js';
import { trim as sales } from './night_sales.mjs';

for (const [name, source, trim] of [['sdot','sadang',noise], ['night_sales','sales_local',sales]]) {
  const { rows, fetched } = sheet(source);
  const out = trim(rows, fetched);
  writeFileSync(new URL('../../web/data/' + name + '_snapshot.json', import.meta.url),
    JSON.stringify(out, null, 2) + '\n');
}
