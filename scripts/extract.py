# 사당로30길 주변만 잘라 웹용 JSON으로 (원본: ddangkong/dusk-sky-seoul-map, ODbL)
import gzip, struct, json, sys, math, os
HERE = os.path.dirname(__file__)
# 중심 = 2D 시뮬 지도 중심
LAT0, LON0 = 37.4792, 126.98075
def en(lat, lon): return (lon - 126.978) * 88237.4, (lat - 37.5665) * 110574
CE, CN = en(LAT0, LON0)
HALF_X, HALF_Z = float(sys.argv[1]) if len(sys.argv) > 1 else 260, float(sys.argv[2]) if len(sys.argv) > 2 else 330

def parse(path, ix, iz):
    b = gzip.open(path).read(); o = 0
    def r(fmt):
        nonlocal o; v = struct.unpack_from('<' + fmt, b, o); o += struct.calcsize('<' + fmt); return v
    r('i'); (lc,) = r('i'); layers = []
    for _ in range(lc):
        (mat,) = r('B'); vc, ic = r('ii')
        xyz = r(f'{vc*3}f'); uv = r(f'{vc*2}f'); idx = r(f'{ic}i')
        layers.append((mat, xyz, idx))
    (bc,) = r('i'); blds = []
    for _ in range(bc):
        r('i'); (bid,) = r('i'); cls, var, lm, rc = r('BBBB'); h, mh, by, bot = r('ffff')
        rings = []
        for _ in range(rc):
            (pc,) = r('H'); rings.append(r(f'{pc*2}f'))
        (ric,) = r('H'); roof = r(f'{ric}H')
        blds.append(dict(id=bid, cls=cls, var=var, h=h, mh=mh, by=by, bot=bot, rings=rings, roof=roof))
    (pc,) = r('i'); props = [r('Bfffff') for _ in range(pc)]
    return layers, blds, props

out = dict(origin=[LAT0, LON0], ground={}, buildings=[], props=[])
def inside(x, z, m=0): return abs(x) <= HALF_X + m and abs(z) <= HALF_Z + m
for ix, iz in [(0, -20), (0, -19), (-1, -20), (-1, -19)]:
    layers, blds, props = parse(f'{HERE}/chunks/c_{ix}_{iz}.bin.gz', ix, iz)
    ox, oz = ix * 500 - CE, iz * 500 - CN
    for mat, xyz, idx in layers:
        g = out['ground'].setdefault(str(mat), {'p': [], 'i': []})
        P = g['p']
        for t in range(0, len(idx), 3):
            tri = idx[t:t+3]
            pts = [(xyz[k*3] + ox, xyz[k*3+1], xyz[k*3+2] + oz) for k in tri]
            if not any(inside(p[0], p[2]) for p in pts): continue
            base = len(P) // 3
            for p in pts: P += [round(p[0], 2), round(p[1], 2), round(p[2], 2)]
            g['i'] += [base, base + 1, base + 2]
    for bd in blds:
        ring0 = bd['rings'][0]
        cx = sum(ring0[0::2]) / (len(ring0) / 2) + ox; cz = sum(ring0[1::2]) / (len(ring0) / 2) + oz
        if not inside(cx, cz): continue
        bd['rings'] = [[round(v + (ox if k % 2 == 0 else oz), 2) for k, v in enumerate(rg)] for rg in bd['rings']]
        for k in ('h', 'mh', 'by', 'bot'): bd[k] = round(bd[k], 2)
        bd['roof'] = list(bd['roof'])
        out['buildings'].append(bd)
    for t, x, y, z, a, s in props:
        x += ox; z += oz
        if inside(x, z): out['props'].append([t, round(x, 2), round(y, 2), round(z, 2), round(a, 3), round(s, 2)])
# 정점 중복 제거 없이 그대로 — 대신 크기 출력
ys = [v for g in out['ground'].values() for v in g['p'][1::3]]
out['y0'] = round(sorted(ys)[len(ys)//2], 2) if ys else 0
js = json.dumps(out, separators=(',', ':'))
open(f'{HERE}/sadang.json', 'w').write(js)
print('bytes', len(js), 'blds', len(out['buildings']), 'props', len(out['props']), 'y0', out['y0'],
      'mats', {k: len(v['i'])//3 for k, v in out['ground'].items()})
from collections import Counter
print('classes', Counter(b['cls'] for b in out['buildings']), 'heights', sorted(round(b['h']) for b in out['buildings'])[::10])
print('props', Counter(p[0] for p in out['props']))
