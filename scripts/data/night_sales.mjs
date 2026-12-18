// 서울시 상권분석서비스(추정매출-상권) Sheet, 사당1동먹자골목상점가
export function trim(rows, fetched) {
  const local = rows.filter(r => r.TRDAR_CD === '3130274' && r.STDR_YYQU_CD === '20262'
    && r.SVC_INDUTY_CD.startsWith('CS1'));
  if (!local.length) throw new Error('Missing food sales');
  const amount = value => {
    if (value == null || value === '') return null;
    if (!Number.isSafeInteger(+value) || +value < 0) throw new Error('Invalid sales');
    return +value;
  };
  return { live: false, source: '서울시 상권분석서비스 추정매출-상권(OA-15572)',
    time: '2026년 2분기', fetched, area_code: local[0].TRDAR_CD, area: local[0].TRDAR_CD_NM,
    unit: '원', industries: local.sort((a,b) => a.SVC_INDUTY_CD.localeCompare(b.SVC_INDUTY_CD))
      .map(r => ({ code: r.SVC_INDUTY_CD, name: r.SVC_INDUTY_CD_NM,
        sales_21_24: amount(r.TMZON_21_24_SELNG_AMT), sales_00_06: amount(r.TMZON_00_06_SELNG_AMT) })) };
}
