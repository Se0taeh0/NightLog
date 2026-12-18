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
  function checkedTotal(r) {
    const total = amount(r.THSMON_SELNG_AMT);
    const periods = ['00_06','06_11','11_14','14_17','17_21','21_24']
      .map(slot => amount(r['TMZON_' + slot + '_SELNG_AMT']));
    const sum = periods.reduce((n, value) => n + (value ?? 0), 0);
    const gap = Math.abs(total - sum);
    // 0.1% 초과는 항상 제외. 여섯 금액이 모두 공개된 경우 원 단위 일치도 확인한다.
    if (total == null || gap > total / 1000 || (!periods.includes(null) && gap !== 0)) {
      return { sales_total: null, total_note: '공개 원문 총액이 시간대 합계와 달라 표시하지 않음' };
    }
    return { sales_total: total };
  }
  const industries = local.sort((a,b) => a.SVC_INDUTY_CD.localeCompare(b.SVC_INDUTY_CD))
    .map(r => ({ code: r.SVC_INDUTY_CD, name: r.SVC_INDUTY_CD_NM,
      sales_21_24: amount(r.TMZON_21_24_SELNG_AMT), sales_00_06: amount(r.TMZON_00_06_SELNG_AMT),
      ...checkedTotal(r) }));
  const pub = industries.find(i => i.code === 'CS100009');
  if (!pub?.sales_total || pub.sales_21_24 == null || pub.sales_00_06 == null ||
      pub.sales_21_24 + pub.sales_00_06 > pub.sales_total) throw new Error('Invalid pub sales');
  const night_share_pub = +((pub.sales_21_24 + pub.sales_00_06) / pub.sales_total).toFixed(3);
  return { live: false, source: '서울시 상권분석서비스 추정매출-상권(OA-15572)',
    time: '2026년 2분기', fetched, area_code: local[0].TRDAR_CD, area: local[0].TRDAR_CD_NM,
    unit: '원', night_share_pub, industries };
}
