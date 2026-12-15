'use client';
import { useEffect, useRef } from 'react';
import { useApp } from '@/lib/store';

type Row = { market: string; history: { date: string; modal: string | null; status: string }[] };
const COL: Record<string, string> = { BAR: 'var(--m1)', PUN: 'var(--m2)' };

/** Modal-price trend with gaps on missing or closed days (BRD UI-04 "leave gaps"). Lines draw themselves in. */
export function TrendChart({ rows }: { rows: Row[] }) {
  const { f } = useApp();
  const svg = useRef<SVGSVGElement>(null);
  const days = rows[0]?.history.map((h) => h.date) ?? [];
  const vals = rows.flatMap((r) => r.history.map((h) => (h.modal ? Number(h.modal) : null))).filter((v): v is number => v !== null);
  const W = 640, H = 270, pl = 58, pr = 110, pt = 16, pb = 34;
  const lo = Math.min(...vals) * 0.97, hi = Math.max(...vals) * 1.02;
  const x = (i: number) => pl + (i * (W - pl - pr)) / Math.max(1, days.length - 1);
  const y = (v: number) => pt + (1 - (v - lo) / (hi - lo || 1)) * (H - pt - pb);
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    svg.current?.querySelectorAll<SVGPathElement>('.ln').forEach((p) => {
      const len = p.getTotalLength();
      p.style.transition = 'none';
      p.style.strokeDasharray = `${len}`;
      p.style.strokeDashoffset = `${len}`;
      p.getBoundingClientRect();
      p.style.transition = 'stroke-dashoffset 1.3s ease';
      p.style.strokeDashoffset = '0';
    });
  });
  if (!vals.length) return null;
  const ticks = 4;
  return (
    <svg ref={svg} className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={f.t('Trend of modal price')}>
      {Array.from({ length: ticks + 1 }, (_, i) => {
        const v = lo + ((hi - lo) * i) / ticks;
        return (
          <g key={i}>
            <line x1={pl} x2={W - pr} y1={y(v)} y2={y(v)} stroke="var(--line)" strokeOpacity=".15" />
            <text x={pl - 8} y={y(v) + 4} textAnchor="end">{f.nf(Math.round(v / 10) * 10, 0)}</text>
          </g>
        );
      })}
      {days.map((d, i) => (days.length <= 10 || i % 5 === 0 || i === days.length - 1) && <text key={d} x={x(i)} y={H - 10} textAnchor="middle">{f.dl(d)}</text>)}
      {rows.map((r) => {
        let path = '';
        let pen = false;
        r.history.forEach((h, i) => {
          if (h.modal) { path += `${pen ? 'L' : 'M'}${x(i)} ${y(Number(h.modal))}`; pen = true; } else pen = false;
        });
        let li = r.history.length - 1;
        while (li > 0 && !r.history[li].modal) li--;
        const last = r.history[li];
        return (
          <g key={r.market}>
            <path d={path} className="ln" fill="none" stroke={COL[r.market]} strokeWidth="3.5" strokeLinejoin="round" strokeLinecap="round" />
            {r.history.map((h, i) => h.modal && (
              <circle key={i} cx={x(i)} cy={y(Number(h.modal))} r={days.length > 10 ? 3 : 5} fill="var(--panel)" stroke={COL[r.market]} strokeWidth="2.5">
                <title>{f.mn(r.market)} {f.dl(h.date)}: {f.rs(h.modal)}</title>
              </circle>
            ))}
            {last?.modal && <text className="lab" x={x(li) + 10} y={y(Number(last.modal)) + (r.market === 'BAR' ? 14 : -6)} style={{ fill: COL[r.market] }}>{f.mn(r.market).split(' ')[0]} {f.rs(last.modal)}</text>}
          </g>
        );
      })}
    </svg>
  );
}
