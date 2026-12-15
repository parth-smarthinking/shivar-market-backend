'use client';
import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import { TrendChart } from '@/components/TrendChart';
import { Card, ErrorBox, Hero, Icon, Loading, Pill } from '@/components/ui';
import { PRODUCTS } from '@/lib/fmt';
import { useApp, useData } from '@/lib/store';

const FieldScene = dynamic(() => import('@/components/three/FieldScene'), { ssr: false, loading: () => null });

type PriceRow = {
  market: string; nameEn: string; nameMr: string; benchmark: boolean; comparable: boolean; reason: string | null;
  min: string | null; modal: string | null; max: string | null; source: string | null; tradeDate: string | null;
  lastChecked: string | null; freshness: string; history: { date: string; modal: string | null; status: string }[];
};

const REASON: Record<string, [string, string]> = {
  GRADE_NOT_TRADED: ['This market does not report this grade. It is left out of the comparison.', 'या बाजारात ही प्रत नोंदवली जात नाही. तुलनेतून वगळले.'],
  NO_RATE_FOR_DAY: ['No rate for this trading day. Older dates are still shown in the trend.', 'या दिवसाचा भाव नाही. जुने दिवस कलामध्ये दिसतात.'],
  MARKET_CLOSED: ['Market closed on this day.', 'या दिवशी बाजार बंद.'],
};

function PriceCard({ r, crop }: { r: PriceRow; crop: string }) {
  const { f } = useApp();
  const [flip, setFlip] = useState(false);
  if (!r.comparable)
    return (
      <Card className="pc nc" tilt={0}>
        <div className="mk"><h3>{f.lang === 'mr' ? r.nameMr : r.nameEn}</h3><Pill s="unavailable">{f.t('Not comparable')}</Pill></div>
        <p className="mid" style={{ marginTop: 14 }}>{f.t('Price unavailable')}</p>
        <p className="muted small">{REASON[r.reason ?? ''] ? f.L(...REASON[r.reason!]) : r.reason}</p>
      </Card>
    );
  const lo = Number(r.min), hi = Number(r.max), md = Number(r.modal);
  const span = hi * 1.04 - lo * 0.96;
  const pos = (v: number) => ((v - lo * 0.96) / span) * 100;
  const hist = r.history.filter((h) => h.modal).map((h) => Number(h.modal));
  const hmin = Math.min(...hist), hmax = Math.max(...hist);
  return (
    <div className={`flip ${flip ? 'on' : ''}`} onClick={() => setFlip(!flip)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setFlip(!flip))} role="button" tabIndex={0} aria-pressed={flip} aria-label={`${f.lang === 'mr' ? r.nameMr : r.nameEn}: ${f.t('Flip for details')}`}>
      <div className="fi">
        <Card className="pc ff" tilt={8}>
          <div className="mk pop2">
            <div><h3>{f.lang === 'mr' ? r.nameMr : r.nameEn}</h3>{r.benchmark && <span className="small muted">{f.t('Benchmark')}</span>}</div>
            <Pill s={r.freshness} />
          </div>
          <div className="pop" style={{ marginTop: 12 }}>
            <div className="small muted">{f.t('Modal price')}</div>
            <div className="big num" style={{ color: PRODUCTS[crop]?.c }}>{f.rs(r.modal)}</div>
            <div className="unit">{f.t('per quintal')}</div>
          </div>
          <div className="range" aria-hidden="true"><b style={{ left: `${pos(lo)}%`, right: `${100 - pos(hi)}%` }} /><i style={{ left: `${pos(md)}%` }} /></div>
          <div className="row small muted" style={{ justifyContent: 'space-between' }}><span>{f.t('Min')} {f.rs(r.min)}</span><span>{f.t('Max')} {f.rs(r.max)}</span></div>
          <div className="fliphint mt"><Icon k="flip" size={14} />{f.t('Flip for details')}</div>
        </Card>
        <Card className="pc fb" tilt={0} style={{ background: 'var(--ink)', color: 'var(--bg)' }}>
          <h3>{f.lang === 'mr' ? r.nameMr : r.nameEn}</h3>
          <dl className="meta" style={{ fontSize: 15 }}>
            <dt style={{ color: 'inherit', opacity: 0.7 }}>{f.t('Source')}</dt><dd><span className="code" style={{ color: 'var(--ink)' }}>{r.source}</span></dd>
            <dt style={{ color: 'inherit', opacity: 0.7 }}>{f.t('Trade date')}</dt><dd>{r.tradeDate && f.dl(r.tradeDate)}</dd>
            <dt style={{ color: 'inherit', opacity: 0.7 }}>{f.t('Last checked')}</dt><dd>{f.tm(r.lastChecked)} IST</dd>
            <dt style={{ color: 'inherit', opacity: 0.7 }}>{f.t('Range')}</dt><dd>{f.rs(r.min)} – {f.rs(r.max)}</dd>
            <dt style={{ color: 'inherit', opacity: 0.7 }}>{f.L(`${hist.length}-day band`, `${f.dig(hist.length)} दिवसांची श्रेणी`)}</dt><dd>{f.rs(hmin)} – {f.rs(hmax)}</dd>
          </dl>
          <p className="small" style={{ opacity: 0.8, marginTop: 12 }}>{f.t('Reference only. A rate carries no guarantee of sale.')}</p>
          <div className="fliphint" style={{ color: 'inherit' }}><Icon k="flip" size={14} />{f.t('Back')}</div>
        </Card>
      </div>
    </div>
  );
}

export default function Markets() {
  const { f, village, dark } = useApp();
  const [crop, setCrop] = useState('ON');
  const [grade, setGrade] = useState('A');
  const [days, setDays] = useState(7);
  const [table, setTable] = useState(false);
  const [webgl, setWebgl] = useState(false);
  useEffect(() => {
    const p = new URLSearchParams(location.search);
    if (p.get('crop')) setCrop(p.get('crop')!);
    if (p.get('grade')) setGrade(p.get('grade')!);
    if (p.get('days')) setDays(Number(p.get('days')));
    try { setWebgl(!!document.createElement('canvas').getContext('webgl2') && !matchMedia('(prefers-reduced-motion: reduce)').matches); } catch {}
  }, []);
  useEffect(() => {
    history.replaceState(null, '', `/markets?village=${village}&crop=${crop}&grade=${grade}&days=${days}`);
  }, [village, crop, grade, days]);
  const { data, error, loading, stale, reload } = useData<{ data: { rows: PriceRow[]; date: string }; meta: { asOf: string } }>(
    `/prices?village=${village}&crop=${crop}&grade=${crop === 'ON' ? grade : 'A'}&days=${days}`, { cache: true });
  const rows = data?.data.rows ?? [];
  const comp = rows.filter((r) => r.comparable);
  const best = comp.reduce<PriceRow | null>((a, r) => (!a || Number(r.modal) > Number(a.modal) ? r : a), null);

  return (
    <div className="enter">
      <div className="field3d">
        {webgl && <FieldScene dark={dark} crop={crop} tint={PRODUCTS[crop].c} />}
        <div className="ov">
          <div className="tagline">{f.L('Fair prices, straight from the shivar.', 'योग्य भाव, थेट शिवारातून.')}</div>
          {best && (
            <div className="card" style={{ transform: 'rotate(2deg)' }}>
              <div className="small muted">{f.t('Today')} · {f.pn(crop)}</div>
              <div className="mid num">{f.rs(best.modal)}<span className="unit">/{f.t('q')}</span></div>
              <div className="small">{f.lang === 'mr' ? best.nameMr : best.nameEn}</div>
            </div>
          )}
        </div>
      </div>
      <Hero kicker={`${f.t('Market prices')} · ${f.vn(village)}`} title={`${f.pn(crop)} · ${f.t(grade === 'A' || crop !== 'ON' ? 'Grade A' : 'Grade B')}`}>
        {f.L('Rates are matched on crop, variety, grade, unit and trading day. Each shows its APMC source and when it was last checked.',
          'पीक, वाण, प्रत, एकक व व्यवहार दिवस जुळवून भाव दाखवले आहेत. प्रत्येकासोबत बाजार समितीचा स्रोत व तपासणी वेळ दिली आहे.')}
      </Hero>
      <div className="filters" role="group" aria-label={f.t('Crop')}>
        {['ON', 'TO', 'MZ'].map((c) => (
          <button key={c} className={`chip ${crop === c ? 'on' : ''}`} aria-pressed={crop === c} onClick={() => setCrop(c)}>
            <i style={{ background: PRODUCTS[c].c }} />{f.pn(c)}
          </button>
        ))}
        {crop === 'ON' && (
          <span className="seg" role="group" aria-label={f.t('Grade')}>
            {['A', 'B'].map((g) => <button key={g} className={grade === g ? 'on' : ''} aria-pressed={grade === g} onClick={() => setGrade(g)}>{f.t('Grade ' + g)}</button>)}
          </span>
        )}
        <span className="seg" role="group" aria-label="Range">
          {[7, 30].map((d) => <button key={d} className={days === d ? 'on' : ''} aria-pressed={days === d} onClick={() => setDays(d)}>{f.t(`${d} days`)}</button>)}
        </span>
      </div>
      {stale && <div className="banner warn">{f.t('Offline, showing saved data')} · {f.t('Trade date')} {data && f.dl(data.data.date)}</div>}
      {error && !data && <ErrorBox onRetry={reload} />}
      {loading && !data && <Loading />}
      {data && (
        <div className="stack3">
          <div className="grid g2">{rows.map((r) => <PriceCard key={r.market + crop + grade} r={r} crop={crop} />)}</div>
          <Card tilt={0}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <h2>{f.t('Trend of modal price')}</h2>
              <button className="btn sm alt" onClick={() => setTable(!table)}>{f.t(table ? 'Show chart' : 'Show table')}</button>
            </div>
            {table || !comp.length ? (
              <div className="scroll mt">
                <table className="stack">
                  <caption className="sr">{f.t('Trend of modal price')}</caption>
                  <thead><tr><th>{f.t('Date')}</th>{rows.map((r) => <th key={r.market} className="r">{f.mn(r.market)}</th>)}</tr></thead>
                  <tbody>
                    {rows[0]?.history.map((h, i) => (
                      <tr key={h.date}><td>{f.dl(h.date)}</td>{rows.map((r) => <td key={r.market} className="r">{r.history[i].modal ? f.rs(r.history[i].modal) : <span className="muted">{f.t(r.history[i].status === 'closed' ? 'closed' : 'unavailable')}</span>}</td>)}</tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <TrendChart rows={comp} />
            )}
            <p className="muted small">{f.t('Reference only. A rate carries no guarantee of sale.')} {f.L('Gaps mean the market was closed or did not report.', 'रिकाम्या जागा म्हणजे बाजार बंद किंवा माहिती नाही.')}</p>
          </Card>
        </div>
      )}
    </div>
  );
}
