'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Card, Empty, Gate, Hero, Icon, Loading, Modal, Pill } from '@/components/ui';
import { api } from '@/lib/api';
import { PRODUCTS } from '@/lib/fmt';
import { useApp, useData } from '@/lib/store';

type Lot = { id: string; product: string; day: string; totalQ: string; openQ: string; soldQ: string; ask: string | null; notes: string; expiresAt: string; state: string; reason: string | null; version: number; assisted: boolean; offers: { id: string; state: string; rate: string; qtyQ: string; buyer: { nameEn: string; nameMr: string } | null }[] };
type Sale = { id: string; offer: string; listing: string; product: string; qtyQ: string; rate: string; gross: string; soldAt: string; state: string };

export default function MyLots() {
  return <Gate roles={['farmer']}><Lots /></Gate>;
}

function Lots() {
  const { f, fail, toast, bump } = useApp();
  const [filter, setFilter] = useState('all');
  const { data, loading, reload } = useData<{ data: Lot[] }>(`/listings?status=${filter}`);
  const sales = useData<{ data: Sale[] }>('/sales');
  const [wd, setWd] = useState<Lot | null>(null);
  const [reason, setReason] = useState('');
  const [corr, setCorr] = useState<Sale | null>(null);
  const withdraw = async () => {
    if (!wd) return;
    try { await api(`/listings/${wd.id}`, { method: 'PATCH', body: { action: 'withdraw', reason }, ifMatch: wd.version }); toast(`${wd.id} · ${f.t('withdrawn')}`); setWd(null); setReason(''); reload(); bump(); }
    catch (e) { fail(e); }
  };
  const correct = async () => {
    if (!corr) return;
    try { await api('/reviews', { method: 'POST', body: { kind: 'correction', target: corr.id, reason } }); toast(f.L('Correction sent to the GP for review.', 'दुरुस्ती ग्रामपंचायतीकडे तपासणीसाठी पाठवली.')); setCorr(null); setReason(''); sales.reload(); }
    catch (e) { fail(e); }
  };
  return (
    <div className="enter">
      <Hero kicker={f.t('My lots')} title={f.L('Your produce on the board', 'फलकावरील तुमचा माल')} right={<Link className="btn" href="/sell"><Icon k="plus" />{f.t('List produce')}</Link>} />
      <div className="filters">
        {['all', 'open', 'sold', 'withdrawn', 'hidden'].map((s) => <button key={s} className={`chip ${filter === s ? 'on' : ''}`} aria-pressed={filter === s} onClick={() => setFilter(s)}>{f.t(s === 'all' ? 'All' : s)}</button>)}
      </div>
      {loading && !data && <Loading />}
      {data && !data.data.length && <Empty title={f.t('No matching records')}>{f.L('Nothing in this status.', 'या स्थितीत काही नाही.')}</Empty>}
      <div className="grid g2">
        {data?.data.map((l) => {
          const pct = (Number(l.openQ) / Number(l.totalQ)) * 100;
          const quotes = l.offers.filter((o) => o.state === 'quoted');
          return (
            <Card key={l.id} className="lot" tilt={7} style={{ ['--c' as string]: PRODUCTS[l.product]?.c }}>
              <div className="top"><b>{PRODUCTS[l.product]?.emoji} {f.pn(l.product)} · <span className="code">{l.id}</span></b><Pill s={l.state} /></div>
              <div className="row" style={{ alignItems: 'baseline' }}><span className="big num pop">{f.nf(l.openQ, 4)}</span><span className="unit">/ {f.q(l.totalQ)} {f.L('open', 'उघडे')}</span></div>
              <div className="range" style={{ margin: '6px 0' }}><b style={{ left: 0, right: `${100 - pct}%`, background: 'var(--sup)' }} /></div>
              <dl className="meta">
                <dt>{f.t('Available day')}</dt><dd>{f.dl(l.day)} · {f.t('Expires')} {f.tm(l.expiresAt)}</dd>
                {l.ask && <><dt>{f.t('Asking price (optional)')}</dt><dd>{f.rs(l.ask)}</dd></>}
                <dt>{f.t('Sold')}</dt><dd>{f.q(l.soldQ)}</dd>
                {l.reason && <><dt>{f.t('Reason')}</dt><dd>{l.reason}</dd></>}
                {l.assisted && <><dt>{f.L('Helper', 'मदतनीस')}</dt><dd>{f.L('Listed with GP assistance', 'ग्रामपंचायतीच्या मदतीने नोंद')}</dd></>}
              </dl>
              {quotes.length > 0 && <Link className="banner ok" href="/offers" style={{ margin: 0 }}>{f.dig(quotes.length)} {f.t('Quotes')} → {quotes.map((o) => `${f.nm(o.buyer)} ${f.rs(o.rate)}`).join(', ')}</Link>}
              {l.state === 'open' && <div className="row"><button className="btn sm bad" onClick={() => setWd(l)}>{f.t('Withdraw')}</button></div>}
            </Card>
          );
        })}
      </div>
      <h2 className="mt2" style={{ marginBottom: 14 }}>{f.t('Sales')}</h2>
      {sales.data && !sales.data.data.length && <Empty title={f.L('No sales yet', 'अजून विक्री नाही')}>{f.L('Record a sale from a buyer quote under Offers.', 'ऑफरमधील दरावरून विक्री नोंदवा.')}</Empty>}
      <div className="q">
        {sales.data?.data.map((s) => (
          <div key={s.id} className="qi">
            <span><span className="code">{s.id}</span> · {f.pn(s.product)} · {f.q(s.qtyQ)} × {f.rs(s.rate)} = <b>{f.rs(s.gross)}</b></span>
            <span className="row"><Pill s={s.state === 'recorded' ? 'synced' : s.state === 'reversed' ? 'withdrawn' : 'pending'}>{f.t(s.state === 'recorded' ? 'Recorded' : s.state === 'reversed' ? 'Reversed' : 'Pending')}</Pill>
              {s.state === 'recorded' && <button className="btn sm alt" onClick={() => setCorr(s)}>{f.t('Request correction')}</button>}</span>
          </div>
        ))}
      </div>
      <Modal open={!!wd} onClose={() => setWd(null)} title={`${f.t('Withdraw')} ${wd?.id ?? ''}`}>
        <p>{f.L(`Withdrawing removes ${f.q(wd?.openQ ?? 0)} from village supply and closes open quotes.`, `मागे घेतल्यास गावाच्या पुरवठ्यातून ${f.q(wd?.openQ ?? 0)} कमी होईल व उघडे दर बंद होतील.`)}</p>
        <label className="f mt">{f.t('Reason')}<input className="inp" value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        <div className="row mt"><button className="btn bad" disabled={!reason.trim()} onClick={withdraw}>{f.t('Confirm')}</button><button className="btn alt" onClick={() => setWd(null)}>{f.t('Cancel')}</button></div>
      </Modal>
      <Modal open={!!corr} onClose={() => setCorr(null)} title={`${f.t('Request correction')} ${corr?.id ?? ''}`}>
        <p>{f.L('A GP reviewer records a linked reversal. The original stays in the audit trail.', 'ग्रामपंचायत तपासणीस जोडलेली उलट नोंद करतात. मूळ नोंद लेखापरीक्षणात राहते.')}</p>
        <label className="f mt">{f.t('Reason')}<input className="inp" value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        <div className="row mt"><button className="btn" disabled={reason.trim().length < 3} onClick={correct}>{f.t('Confirm')}</button><button className="btn alt" onClick={() => setCorr(null)}>{f.t('Cancel')}</button></div>
      </Modal>
    </div>
  );
}
