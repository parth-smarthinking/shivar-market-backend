'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Card, Empty, Gate, Hero, Icon, Loading, Modal, Pill, Roll } from '@/components/ui';
import { api } from '@/lib/api';
import { PRODUCTS } from '@/lib/fmt';
import { useApp, useData } from '@/lib/store';

type Report = {
  village: string; date: string; generatedAt: string;
  coverage: { farmers: number; eligible: number | null; percent: string | null };
  buyers: { verified: number; pending: number };
  rows: { product: string; supplyQ: string; demandQ: string; gapQ: string; soldQ: string }[];
  sold: { q: string; value: string; realisedPerQ: string | null; benchmarkPerQ: string | null; matchedQ: string; changePct: string | null };
  feeds: { market: string; nameEn: string; nameMr: string; status: string; checkedAt: string }[];
};
type Review = { id: string; kind: string; reason: string; detail: string; state: string; target: string; targetName: { en?: string; mr?: string } | null; submittedBy: string | null; version: number };

export default function Gp() {
  return <Gate roles={['gp', 'admin']}><Desk /></Gate>;
}

function Desk() {
  const { f, village, fail, toast, bump, me } = useApp();
  const rep = useData<{ data: Report }>(`/gp/reports?village=${village}`);
  const rev = useData<{ data: Review[] }>(`/reviews?village=${village}`);
  const [dec, setDec] = useState<{ r: Review; d: 'approve' | 'reject' } | null>(null);
  const [reason, setReason] = useState('');
  const [exp, setExp] = useState<{ format: string; rowCount: number; meta: { generatedAt: string } } | null>(null);
  const r = rep.data?.data;
  const mx = Math.max(1, ...(r?.rows ?? []).flatMap((x) => [Number(x.supplyQ), Number(x.demandQ)]));

  const doExport = async (format: 'csv' | 'json') => {
    try {
      const res = await api<{ data: { id: string; url: string; rowCount: number; meta: { generatedAt: string } } }>('/exports', { method: 'POST', body: { format, village } });
      const file = await fetch(res.data.url).then((x) => x.blob());
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file);
      a.download = `shivar-${village}-2026-12-15.${format}`;
      a.click();
      URL.revokeObjectURL(a.href);
      setExp({ format, rowCount: res.data.rowCount, meta: res.data.meta });
      toast(`${format.toUpperCase()} · ${f.dig(res.data.rowCount)} ${f.L('rows', 'ओळी')}`);
    } catch (e) { fail(e); }
  };
  const decide = async () => {
    if (!dec) return;
    try { await api(`/reviews/${dec.r.id}`, { method: 'PATCH', body: { decision: dec.d, reason, version: dec.r.version } }); toast(`${dec.r.id} · ${f.t(dec.d === 'approve' ? 'Approve' : 'Reject')}`); setDec(null); setReason(''); rev.reload(); rep.reload(); bump(); }
    catch (e) { fail(e); }
  };
  const Q = ({ kind, title, yes, no }: { kind: string; title: string; yes: string; no: string }) => {
    const list = (rev.data?.data ?? []).filter((x) => x.kind === kind);
    return (
      <Card tilt={4}>
        <h3>{f.t(title)} <Pill s={list.some((x) => x.state === 'pending') ? 'pending' : 'synced'}>{f.dig(list.filter((x) => x.state === 'pending').length)}</Pill></h3>
        <div className="q mt">
          {!list.length && <p className="muted small">{f.L('Queue is empty.', 'रांग रिकामी आहे.')}</p>}
          {list.map((x) => (
            <div key={x.id} className="qi">
              <div>
                <b>{x.targetName ? f.lang === 'mr' ? x.targetName.mr : x.targetName.en : <span className="code">{x.target}</span>}</b>
                <div className="small muted">{x.reason}{x.detail ? ` · ${x.detail}` : ''}{x.submittedBy ? ` · ${x.submittedBy}` : ''}</div>
              </div>
              {x.state === 'pending' ? (
                <span className="row">
                  <button className="btn sm" onClick={() => setDec({ r: x, d: 'approve' })}>{f.t(yes)}</button>
                  <button className="btn sm alt" onClick={() => setDec({ r: x, d: 'reject' })}>{f.t(no)}</button>
                </span>
              ) : <Pill s={x.state === 'approved' ? 'verified' : 'rejected'}>{f.t(x.state === 'approved' ? 'Approve' : 'Reject')}</Pill>}
            </div>
          ))}
        </div>
      </Card>
    );
  };

  return (
    <div className="enter">
      <Hero kicker={`${f.t('GP desk')} · ${f.vn(village)}`} title={f.L('Village report', 'गाव अहवाल')}
        right={<div className="row"><button className="btn gold" onClick={() => doExport('csv')}><Icon k="download" />{f.t('Download CSV')}</button><button className="btn alt" onClick={() => doExport('json')}><Icon k="download" />{f.t('Download JSON')}</button></div>}>
        {r && <>{f.L('Filters', 'फिल्टर')}: {f.vn(r.village)} · {f.dl(r.date)} · {f.L('all crops', 'सर्व पिके')} · {f.t('Generated')} {f.tm(r.generatedAt)} IST</>}
      </Hero>
      {exp && <div className="banner ok">{f.L(`Downloaded ${exp.format.toUpperCase()} with ${exp.rowCount} rows, generated ${exp.meta.generatedAt.slice(11, 16)} IST. Logged in the audit history. No contact data.`, `${exp.format.toUpperCase()} डाउनलोड: ${f.dig(exp.rowCount)} ओळी, वेळ ${f.tm(exp.meta.generatedAt)} IST. लेखापरीक्षणात नोंद. संपर्क माहिती नाही.`)}</div>}
      {!r && <Loading />}
      {r && (
        <div className="stack3">
          <div className="gp-grid">
            <Card className="kpi" tilt={10}><span className="lbl">{f.t('Registration coverage')}</span>
              {r.coverage.percent ? <><div className="big num">{f.nf(r.coverage.percent, 1)}%</div><span className="small muted">{f.dig(r.coverage.farmers)} / {f.dig(r.coverage.eligible ?? 0)} {f.L('farmers', 'शेतकरी')}</span></>
                : <><div className="big num">{f.dig(r.coverage.farmers)}</div><span className="small muted">{f.t('Coverage unavailable')}: {f.L('no approved denominator', 'मान्य संख्या नाही')}</span></>}
            </Card>
            <Card className="kpi" tilt={10}><span className="lbl">{f.t('Registered buyers')}</span><Roll value={r.buyers.verified} digits={0} /><span className="small muted">{f.dig(r.buyers.pending)} {f.t('pending')}</span></Card>
            <Card className="kpi" tilt={10}><span className="lbl">{f.t('Volume sold')}</span><Roll value={Number(r.sold.q)} /><span className="small muted">{f.t('q')} · {f.rs(r.sold.value)}</span></Card>
            <Card className="kpi" tilt={10}><span className="lbl">{f.t('Realised price')}</span><div className="big num">{r.sold.realisedPerQ ? f.rs(r.sold.realisedPerQ) : '—'}</div>
              <span className="small muted">{r.sold.benchmarkPerQ ? `${f.t('Benchmark')} ${f.rs(r.sold.benchmarkPerQ)} · ${Number(r.sold.changePct) > 0 ? '+' : ''}${f.nf(r.sold.changePct, 1)}%` : f.L('No matched sales yet', 'अजून जुळलेली विक्री नाही')}</span></Card>
          </div>
          <div className="split">
            <Card tilt={0}>
              <h2>{f.L('Open quantities', 'उघडे प्रमाण')}</h2>
              <div className="scroll mt">
                <table className="stack">
                  <thead><tr><th>{f.t('Crop')}</th><th className="r">{f.t('Supply')}</th><th className="r">{f.t('Demand')}</th><th className="r">{f.t('Gap')}</th><th className="r">{f.t('Sold')}</th></tr></thead>
                  <tbody>{r.rows.map((x) => (
                    <tr key={x.product}>
                      <td><b>{PRODUCTS[x.product].emoji} {f.pn(x.product)}</b><div className="mb" style={{ display: 'flex', gap: 4, height: 8, marginTop: 6 }}><b style={{ width: `${(Number(x.supplyQ) / mx) * 50}%`, background: 'var(--sup)', borderRadius: 4 }} /><b style={{ width: `${(Number(x.demandQ) / mx) * 50}%`, background: 'var(--dem)', borderRadius: 4 }} /></div></td>
                      <td className="r">{f.nf(x.supplyQ, 4)}</td><td className="r">{f.nf(x.demandQ, 4)}</td><td className="r"><b>{Number(x.gapQ) > 0 ? '+' : ''}{f.nf(x.gapQ, 4)}</b></td><td className="r">{f.nf(x.soldQ, 4)}</td>
                    </tr>))}</tbody>
                </table>
              </div>
            </Card>
            <Card tilt={4}>
              <h2>{f.t('Feed health')}</h2>
              <div className="q mt">{r.feeds.map((x) => <div key={x.market} className="qi"><span>{f.lang === 'mr' ? x.nameMr : x.nameEn}<br /><span className="small muted">{f.t('Last checked')} {f.tm(x.checkedAt)} IST</span></span><Pill s={x.status} /></div>)}</div>
              {me?.role === 'gp' && <Link className="btn dem mt" href="/sell"><Icon k="sell" />{f.t('Assist a farmer')}</Link>}
            </Card>
          </div>
          <div className="grid g3">
            <Q kind="buyer_application" title="Buyer applications" yes="Approve buyer" no="Reject" />
            <Q kind="flag" title="Flagged lots" yes="Hide lot" no="Keep lot" />
            <Q kind="correction" title="Correction" yes="Reverse sale" no="Keep sale" />
          </div>
        </div>
      )}
      {rev.loading && !rev.data && <Empty title={f.t('Loading')} />}
      <Modal open={!!dec} onClose={() => setDec(null)} title={`${dec?.r.id ?? ''} · ${dec ? f.t(dec.d === 'approve' ? 'Approve' : 'Reject') : ''}`}>
        <p>{f.L('A reason is required and is recorded in the audit history.', 'कारण आवश्यक आहे व ते लेखापरीक्षण इतिहासात नोंदवले जाते.')}</p>
        <label className="f mt">{f.t('Reason')}<input className="inp" value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        <div className="row mt"><button className="btn" disabled={reason.trim().length < 3} onClick={decide}>{f.t('Confirm')}</button><button className="btn alt" onClick={() => setDec(null)}>{f.t('Cancel')}</button></div>
      </Modal>
    </div>
  );
}
