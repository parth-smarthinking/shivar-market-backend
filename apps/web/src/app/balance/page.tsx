'use client';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { ScaleSVG } from '@/components/ScaleSVG';
import { Card, ErrorBox, Hero, Icon, Loading, Roll } from '@/components/ui';
import { PRODUCTS } from '@/lib/fmt';
import { gapSay } from '@/lib/gap';
import { useApp, useData } from '@/lib/store';

const Scale3D = dynamic(() => import('@/components/three/Scale3D'), { ssr: false, loading: () => <Loading /> });
type Row = { product: string; supplyQ: string; demandQ: string; gapQ: string; soldQ: string };


export default function Balance() {
  const { f, village, dark, me } = useApp();
  const [crop, setCrop] = useState('ON');
  const [day, setDay] = useState('2026-12-15');
  const [gl, setGl] = useState<boolean | null>(null);
  useEffect(() => {
    const c = new URLSearchParams(location.search).get('crop');
    if (c) setCrop(c);
    try { setGl(!!document.createElement('canvas').getContext('webgl2') && !matchMedia('(prefers-reduced-motion: reduce)').matches); } catch { setGl(false); }
  }, []);
  const { data, error, loading, reload } = useData<{ data: { rows: Row[] }; meta: { asOf: string } }>(`/summary/board?village=${village}&date=${day}`, { cache: true });
  const row = data?.data.rows.find((r) => r.product === crop);
  const d = Number(row?.demandQ ?? 0), s = Number(row?.supplyQ ?? 0);
  // Remember what this board looked like last time, so newly listed sacks can drop in.
  const key = `shivar-seen:${village}:${crop}:${day}`;
  const prev = useMemo(() => {
    if (!row || typeof window === 'undefined') return s;
    const p = sessionStorage.getItem(key);
    return p === null ? s : Number(p);
  }, [row, key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (row) sessionStorage.setItem(key, String(s)); }, [row, key, s]);
  const mx = Math.max(d, s, 1);
  const g = d - s;

  return (
    <div className="enter">
      <Hero kicker={`${f.t('Balance')} · ${f.vn(village)}`} title={row ? gapSay(f, d, s) : f.t('Balance')}>
        {f.t('Portal activity only. Figures count open, unexpired listings and buyer requests.')}{' '}
        {f.L('Drafts, withdrawn, hidden and expired entries are excluded.', 'मसुदे, मागे घेतलेल्या, लपवलेल्या व मुदत संपलेल्या नोंदी वगळल्या.')}
      </Hero>
      <div className="filters">
        {['ON', 'TO', 'MZ'].map((c) => (
          <button key={c} className={`chip ${crop === c ? 'on' : ''}`} aria-pressed={crop === c} onClick={() => setCrop(c)}><i style={{ background: PRODUCTS[c].c }} />{f.pn(c)}</button>
        ))}
        <span className="seg">
          {['2026-12-15', '2026-12-16'].map((x, i) => <button key={x} className={day === x ? 'on' : ''} onClick={() => setDay(x)}>{f.t(i ? 'Tomorrow' : 'Today')} · {f.dl(x)}</button>)}
        </span>
      </div>
      {error && !data && <ErrorBox onRetry={reload} />}
      {loading && !data && <Loading />}
      {row && (
        <div className="grid g75">
          <Card tilt={0}>
            <div className="vs">
              <div className="d"><div className="small">{f.t('Demand')}</div><Roll value={d} /><div className="small">{f.t('q')}</div></div>
              <div className="x">VS</div>
              <div className="s"><div className="small">{f.t('Supply')}</div><Roll value={s} /><div className="small">{f.t('q')}</div></div>
            </div>
            {d === 0 && s === 0 ? (
              <div className="empty mt"><b>{f.t('No matching records')}</b>{f.L('The data source is working. Nobody has listed or requested this crop for this day yet.', 'माहिती स्रोत चालू आहे. या दिवसासाठी अजून कोणी नोंद किंवा मागणी केलेली नाही.')}</div>
            ) : gl ? (
              <div className="scale3d" role="img" aria-label={gapSay(f, d, s)}>
                <Scale3D demand={d} supply={s} prevSupply={prev} dark={dark} />
                <span className="hint">↔ {f.t('Drag to rotate')}</span>
              </div>
            ) : gl === false ? (
              <ScaleSVG demand={d} supply={s} label={gapSay(f, d, s)} />
            ) : null}
            <p className="say">{g > 0 ? '↙ ' : g < 0 ? '↘ ' : '⇔ '}{f.t('Gap')}: <span className="num">{g > 0 ? '+' : ''}{f.nf(g, 4)} {f.t('q')}</span></p>
            <p className="muted small">{f.L('Gap = demand − supply. Positive means buyers want more. Each sack is 5 q.', 'फरक = मागणी − पुरवठा. धन म्हणजे खरेदीदारांना जास्त हवे. एक पोते = ५ क्विं.')} {f.t('Sold')}: <b>{f.q(row.soldQ)}</b></p>
          </Card>
          <Card tilt={4}>
            <h2>{f.pn(crop)} · {f.vn(village)}</h2>
            <div className="bars" role="img" aria-label={`${f.t('Demand')} ${f.nf(d)} ${f.t('q')}, ${f.t('Supply')} ${f.nf(s)} ${f.t('q')}`}>
              {([['Demand', d, 'var(--dem)'], ['Supply', s, 'var(--sup)']] as const).map(([k, v, col]) => (
                <div className="bar" key={k}><span>{f.t(k)}</span><div className="tr"><b style={{ width: `${((v / mx) * 100).toFixed(1)}%`, background: col }} /></div><span className="num">{f.q(v)}</span></div>
              ))}
            </div>
            <div className="scroll mt">
              <table>
                <caption className="sr">{f.t('Balance')}</caption>
                <thead><tr><th>{f.t('Crop')}</th><th className="r">{f.t('Demand')}</th><th className="r">{f.t('Supply')}</th><th className="r">{f.t('Gap')}</th></tr></thead>
                <tbody>
                  {data!.data.rows.map((r) => (
                    <tr key={r.product}>
                      <td><button className={`chip mini ${r.product === crop ? 'on' : ''}`} style={{ minHeight: 40 }} onClick={() => setCrop(r.product)}><i style={{ background: PRODUCTS[r.product].c }} />{f.pn(r.product)}</button></td>
                      <td className="r">{f.nf(r.demandQ, 4)}</td><td className="r">{f.nf(r.supplyQ, 4)}</td>
                      <td className="r"><b>{Number(r.gapQ) > 0 ? '+' : ''}{f.nf(r.gapQ, 4)}</b></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="muted small mt">{f.L('Other villages are never mixed in. Switch village in the top bar.', 'इतर गावांची माहिती मिसळली जात नाही. वरच्या पट्टीत गाव बदला.')} {f.L('As of', 'वेळ')} {f.tm(data!.meta.asOf)} IST</p>
            {me?.role === 'farmer' ? <Link className="btn mt" href="/sell"><Icon k="sell" />{f.t('List produce')}</Link>
              : !me ? <Link className="btn gold mt" href="/sign-in">{f.t('Sign in to list or buy')}</Link> : null}
          </Card>
        </div>
      )}
    </div>
  );
}
