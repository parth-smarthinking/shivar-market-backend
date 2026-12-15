'use client';
import { useRef, useState } from 'react';
import { Card, Empty, Gate, Hero, Icon, Loading, Modal, Pill } from '@/components/ui';
import { api, newKey } from '@/lib/api';
import { PRODUCTS, normDigits } from '@/lib/fmt';
import { useApp, useData } from '@/lib/store';

type Lot = { id: string; product: string; day: string; openQ: string; ask: string | null; notes: string; expiresAt: string; state: string; myQuote: { id: string; state: string; rate: string; qtyQ: string } | null };
type Req = { id: string; product: string; day: string; totalQ: string; openQ: string; target: string | null; expiresAt: string; state: string; version: number };

export default function Buy() {
  return <Gate roles={['buyer']}><BuyDesk /></Gate>;
}

function BuyDesk() {
  const { f, village, fail, toast, bump, online } = useApp();
  const lots = useData<{ data: Lot[] }>('/listings');
  const reqs = useData<{ data: Req[] }>('/requests');
  const [quote, setQuote] = useState<Lot | null>(null);
  const [flag, setFlag] = useState<Lot | null>(null);
  const [newReq, setNewReq] = useState(false);
  const [reason, setReason] = useState('');
  const open = (reqs.data?.data ?? []).filter((r) => r.state === 'open');
  const close = async (r: Req) => {
    try { await api(`/requests/${r.id}`, { method: 'PATCH', body: { action: 'close' }, ifMatch: r.version }); toast(`${r.id} · ${f.t('closed')}`); reqs.reload(); bump(); }
    catch (e) { fail(e); }
  };
  return (
    <div className="enter">
      <Hero kicker={`${f.t('Buy')} · ${f.vn(village)}`} title={f.t('Open lots')} right={<button className="btn dem" onClick={() => setNewReq(true)}><Icon k="plus" />{f.t('New request')}</button>}>
        {f.L('Lots are anonymised. Quote against one of your own requests for the same crop and day. Other buyers never see your terms.', 'लॉट निनावी आहेत. त्याच पीक व दिवसासाठी तुमच्या मागणीवर दर द्या. इतर खरेदीदारांना तुमच्या अटी दिसत नाहीत.')}
      </Hero>
      {lots.loading && !lots.data && <Loading />}
      {lots.data && !lots.data.data.length && <Empty title={f.t('No matching records')} />}
      <div className="grid g3">
        {lots.data?.data.map((l) => (
          <Card key={l.id} className="lot" tilt={9} style={{ ['--c' as string]: PRODUCTS[l.product]?.c }}>
            <div className="top"><b>{PRODUCTS[l.product]?.emoji} {f.pn(l.product)}</b><span className="code">{l.id}</span></div>
            <div className="big num pop">{f.q(l.openQ)}</div>
            <dl className="meta">
              <dt>{f.t('Available day')}</dt><dd>{f.dl(l.day)}</dd>
              <dt>{f.t('Expires')}</dt><dd>{f.tm(l.expiresAt)} IST</dd>
              {l.ask && <><dt>{f.L('Ask', 'अपेक्षा')}</dt><dd>{f.rs(l.ask)}/{f.t('q')}</dd></>}
            </dl>
            {l.notes && <p className="small">“{l.notes}”</p>}
            {l.myQuote && <div><Pill s={l.myQuote.state}>{f.t('Quote')} {l.myQuote.id} · {f.rs(l.myQuote.rate)} · {f.t(l.myQuote.state)}</Pill></div>}
            <div className="row">
              <button className="btn sm dem" disabled={!online} onClick={() => setQuote(l)}>{l.myQuote?.state === 'quoted' ? f.L('Revise quote', 'दर बदला') : f.t('Send quote')}</button>
              <button className="btn sm alt" onClick={() => setFlag(l)}>{f.t('Flag')}</button>
            </div>
          </Card>
        ))}
      </div>
      <h2 className="mt2" style={{ marginBottom: 14 }}>{f.t('My requests')}</h2>
      <div className="grid g3">
        {reqs.data?.data.map((r) => (
          <Card key={r.id} className="lot" tilt={5} style={{ ['--c' as string]: 'var(--dem)' }}>
            <div className="top"><b>{f.pn(r.product)} · <span className="code">{r.id}</span></b><Pill s={r.state} /></div>
            <div className="mid num">{f.nf(r.openQ, 4)} <span className="unit">/ {f.q(r.totalQ)}</span></div>
            <div className="small muted">{f.dl(r.day)} · {f.t('Expires')} {f.tm(r.expiresAt)}{r.target ? ` · ${f.rs(r.target)}/${f.t('q')}` : ''}</div>
            {r.state === 'open' && <button className="btn sm alt" onClick={() => close(r)}>{f.t('Close request')}</button>}
          </Card>
        ))}
      </div>
      {quote && <QuoteModal lot={quote} reqs={open.filter((r) => r.product === quote.product && r.day === quote.day)} onClose={() => setQuote(null)} onDone={() => { setQuote(null); lots.reload(); bump(); }} />}
      {newReq && <RequestModal onClose={() => setNewReq(false)} onDone={() => { setNewReq(false); reqs.reload(); bump(); }} />}
      <Modal open={!!flag} onClose={() => setFlag(null)} title={`${f.t('Flag')} ${flag?.id ?? ''}`}>
        <p>{f.L('A GP operator reviews flags. A hidden lot leaves public totals immediately.', 'ग्रामपंचायत ऑपरेटर तक्रार तपासतात. लपवलेला लॉट लगेच एकूणातून वगळला जातो.')}</p>
        <label className="f mt">{f.t('Reason')}<input className="inp" value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        <div className="row mt"><button className="btn" disabled={reason.trim().length < 3} onClick={async () => {
          try { await api('/reviews', { method: 'POST', body: { kind: 'flag', target: flag!.id, reason } }); toast(f.L('Flag sent for review.', 'तक्रार तपासणीसाठी पाठवली.')); setFlag(null); setReason(''); } catch (e) { fail(e); }
        }}>{f.t('Confirm')}</button></div>
      </Modal>
    </div>
  );
}

function QuoteModal({ lot, reqs, onClose, onDone }: { lot: Lot; reqs: Req[]; onClose: () => void; onDone: () => void }) {
  const { f, fail, toast } = useApp();
  const [req, setReq] = useState(reqs[0]?.id ?? '');
  const [qty, setQty] = useState('12');
  const [rate, setRate] = useState('2300');
  const [pickup, setPickup] = useState('farm_pickup');
  const [exp, setExp] = useState('16:00');
  const [busy, setBusy] = useState(false);
  const key = useRef(newKey());
  const r = reqs.find((x) => x.id === req);
  const send = async () => {
    setBusy(true);
    try {
      const res = await api<{ data: { id: string; replaces: string | null } }>('/offers', { method: 'POST', key: key.current, body: { listingId: lot.id, requestId: req, quantity: normDigits(qty), rate: normDigits(rate), pickup, expiresAt: exp } });
      toast(`${f.t('Quote')} ${res.data.id} ${f.L('sent privately', 'खाजगीरित्या पाठवला')}${res.data.replaces ? ` · ${res.data.replaces} ${f.t('superseded')}` : ''}`);
      onDone();
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={`${f.t('Send quote')} · ${lot.id}`}>
      {!reqs.length ? (
        <Empty title={f.L('No matching request', 'जुळणारी मागणी नाही')}>{f.L('Create a request for this crop and day first.', 'आधी या पीक व दिवसासाठी मागणी तयार करा.')}</Empty>
      ) : (
        <>
          <div className="fgrid">
            <label className="f">{f.t('Your request')}<select className="inp" value={req} onChange={(e) => setReq(e.target.value)}>{reqs.map((x) => <option key={x.id} value={x.id}>{x.id} · {f.q(x.openQ)}</option>)}</select></label>
            <label className="f">{f.t('Quantity')} ({f.t('q')})<input className="inp" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} /></label>
            <label className="f">{f.t('Rate')} (₹/{f.t('q')})<input className="inp" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} /></label>
            <label className="f">{f.t('Pickup')}<select className="inp" value={pickup} onChange={(e) => setPickup(e.target.value)}><option value="farm_pickup">{f.t('Farm pickup')}</option><option value="delivered">{f.t('Delivered to market')}</option></select></label>
            <label className="f">{f.t('Expiry time')}<input className="inp" type="time" value={exp} onChange={(e) => setExp(e.target.value)} /></label>
          </div>
          <div className="banner info mt">{f.L('Available', 'उपलब्ध')}: {f.t('Lot')} {f.q(lot.openQ)} · {f.t('Request')} {f.q(r?.openQ ?? 0)} · {f.t('Gross')} <b>{f.rs((Number(normDigits(qty)) || 0) * (Number(normDigits(rate)) || 0))}</b></div>
          <p className="small muted">{f.L('A quote does not reserve produce or change demand totals.', 'दरामुळे माल राखीव होत नाही व मागणीचे आकडे बदलत नाहीत.')}</p>
          <div className="row mt"><button className="btn dem" disabled={busy} onClick={send}>{f.t('Send quote')}</button><button className="btn alt" onClick={onClose}>{f.t('Cancel')}</button></div>
        </>
      )}
    </Modal>
  );
}

function RequestModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { f, fail, toast } = useApp();
  const [product, setProduct] = useState('ON');
  const [qty, setQty] = useState('');
  const [day, setDay] = useState('2026-12-15');
  const [target, setTarget] = useState('');
  const [exp, setExp] = useState('20:00');
  const key = useRef(newKey());
  return (
    <Modal open onClose={onClose} title={f.t('New request')}>
      <div className="fgrid">
        <label className="f">{f.t('Crop')}<select className="inp" value={product} onChange={(e) => setProduct(e.target.value)}>{['ON', 'TO', 'MZ'].map((c) => <option key={c} value={c}>{f.pn(c)}</option>)}</select></label>
        <label className="f">{f.t('Quantity')} ({f.t('q')})<input className="inp" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} /></label>
        <label className="f">{f.t('Trading day')}<select className="inp" value={day} onChange={(e) => setDay(e.target.value)}><option value="2026-12-15">{f.t('Today')}</option><option value="2026-12-16">{f.t('Tomorrow')}</option></select></label>
        <label className="f">{f.t('Target rate (optional)')}<input className="inp" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} /></label>
        <label className="f">{f.t('Expiry time')}<input className="inp" type="time" value={exp} onChange={(e) => setExp(e.target.value)} /></label>
      </div>
      <div className="row mt"><button className="btn dem" disabled={!qty} onClick={async () => {
        try { const r = await api<{ data: { id: string } }>('/requests', { method: 'POST', key: key.current, body: { product, day, quantity: normDigits(qty), unit: 'q', target: target ? normDigits(target) : null, expiresAt: exp } }); toast(`${r.data.id} · ${f.t('open')}`); onDone(); }
        catch (e) { fail(e); }
      }}>{f.t('Publish')}</button></div>
    </Modal>
  );
}
