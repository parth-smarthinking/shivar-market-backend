'use client';
import { useEffect, useRef, useState } from 'react';
import { Card, Empty, Gate, Hero, Icon, Loading, Modal, Pill } from '@/components/ui';
import { api, newKey } from '@/lib/api';
import { PRODUCTS, normDigits } from '@/lib/fmt';
import { useApp, useData } from '@/lib/store';

type Offer = {
  id: string; listing: string; request: string; product: string; day: string; qtyQ: string; rate: string; gross: string; pickup: string;
  expiresAt: string; state: string; version: number; sale: string | null; buyer: { code: string; nameEn: string; nameMr: string } | null;
};
type CmpRow = { key: string; kind: string; labelEn: string; labelMr: string; pickup: string; rate: string; gross: string; costs: string | null; net: string | null };
type Cmp = { qtyQ: string; ranked: boolean; best: string | null; leadOverNext: string | null; rows: CmpRow[]; missing: string[]; referenceDate: string };

export default function Offers() {
  return <Gate roles={['farmer', 'buyer']}><OfferList /></Gate>;
}

function OfferList() {
  const { f, me, fail, toast, bump } = useApp();
  const { data, loading, reload } = useData<{ data: Offer[] }>('/offers');
  const [cmp, setCmp] = useState<Offer | null>(null);
  const [sell, setSell] = useState<Offer | null>(null);
  const farmer = me?.role === 'farmer';
  const act = async (o: Offer, action: 'decline' | 'withdraw') => {
    try { await api(`/offers/${o.id}`, { method: 'PATCH', body: { action } }); toast(f.t(action === 'decline' ? 'declined' : 'withdrawn')); reload(); bump(); }
    catch (e) { fail(e); }
  };
  const list = data?.data ?? [];
  return (
    <div className="enter">
      <Hero kicker={f.t('Offers')} title={farmer ? f.t('Buyer quotes') : f.L('Quotes you sent', 'तुम्ही पाठवलेले दर')}>
        {f.L('Only you and the other party can see these terms. Quotes are indicative and do not reserve produce.', 'या अटी फक्त तुम्हाला व समोरच्या पक्षाला दिसतात. दर सूचक आहेत; माल राखीव होत नाही.')}
      </Hero>
      {loading && !data && <Loading />}
      {data && !list.length && <Empty title={f.t('No quotes yet')}>{farmer ? f.L('When a buyer quotes on your lot it appears here.', 'खरेदीदाराने तुमच्या लॉटवर दर दिल्यास तो येथे दिसेल.') : f.L('Quote on an open lot from Buy.', 'खरेदी पानावरून उघड्या लॉटवर दर द्या.')}</Empty>}
      <div className="grid g2">
        {list.map((o) => {
          const live = o.state === 'quoted';
          return (
            <Card key={o.id} className="lot" tilt={live ? 7 : 0} style={{ ['--c' as string]: PRODUCTS[o.product]?.c, opacity: live ? 1 : 0.75 }}>
              <div className="top">
                <b>{PRODUCTS[o.product]?.emoji} {f.pn(o.product)} · <span className="code">{o.id}</span></b>
                <Pill s={o.state} />
              </div>
              <div className="row" style={{ alignItems: 'baseline', gap: 6 }}>
                <span className="big num pop">{f.rs(o.rate)}</span><span className="unit">/{f.t('q')}</span>
              </div>
              <dl className="meta">
                <dt>{f.t('Quantity')}</dt><dd>{f.q(o.qtyQ)} · {f.t('Gross')} {f.rs(o.gross)}</dd>
                <dt>{f.t('Pickup')}</dt><dd>{f.t(o.pickup === 'farm_pickup' ? 'Farm pickup' : 'Delivered to market')}</dd>
                <dt>{f.t('Expires')}</dt><dd>{f.tm(o.expiresAt)} IST</dd>
                <dt>{farmer ? f.t('Buyer') : f.t('Lot')}</dt><dd>{farmer ? f.nm(o.buyer) : <span className="code">{o.listing}</span>} · {f.t('Request')} <span className="code">{o.request}</span></dd>
                {o.sale && <><dt>{f.t('Receipt')}</dt><dd><span className="code">{o.sale}</span></dd></>}
              </dl>
              {live && (
                <div className="row">
                  {farmer ? (
                    <>
                      <button className="btn sm gold" onClick={() => setCmp(o)}>{f.t('Compare what you keep')}</button>
                      <button className="btn sm" onClick={() => setSell(o)}>{f.t('Record sale')}</button>
                      <button className="btn sm bad" onClick={() => act(o, 'decline')}>{f.t('Decline')}</button>
                    </>
                  ) : <button className="btn sm bad" onClick={() => act(o, 'withdraw')}>{f.t('Withdraw')}</button>}
                </div>
              )}
              {!live && !o.sale && <p className="small muted">{f.L('Expired or closed quotes cannot be changed.', 'मुदत संपलेले किंवा बंद दर बदलता येत नाहीत.')}</p>}
            </Card>
          );
        })}
      </div>
      {cmp && <Compare o={cmp} onClose={() => setCmp(null)} onSell={() => { setSell(cmp); setCmp(null); }} />}
      {sell && <SellModal o={sell} onClose={() => setSell(null)} onDone={() => { setSell(null); reload(); bump(); }} />}
    </div>
  );
}

function Compare({ o, onClose, onSell }: { o: Offer; onClose: () => void; onSell: () => void }) {
  const { f, fail } = useApp();
  const [costs, setCosts] = useState<Record<string, string>>({ BAR: '', PUN: '', quote: '' });
  const [res, setRes] = useState<Cmp | null>(null);
  const run = async (c = costs) => {
    try {
      const body = { offerId: o.id, costs: Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v.trim() === '' ? null : normDigits(v)])) };
      const r = await api<{ data: Cmp }>('/compare', { method: 'POST', body });
      setRes(r.data);
    } catch (e) { fail(e); }
  };
  useEffect(() => { void run(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: string, v: string) => { const c = { ...costs, [k]: v }; setCosts(c); void run(c); };
  return (
    <Modal open onClose={onClose} title={f.t('Compare what you keep')}>
      <p className="muted small">{f.L(`Every option uses the same ${f.q(o.qtyQ)}. Net = gross − seller-paid costs. Enter every cost, including zero, to rank.`, `प्रत्येक पर्यायासाठी तेच ${f.q(o.qtyQ)}. निव्वळ = एकूण − विक्रेत्याचा खर्च. क्रम लावण्यासाठी प्रत्येक खर्च (शून्यसुद्धा) भरा.`)}</p>
      <button className="btn sm gold mt" onClick={() => { const c = { BAR: '600', PUN: '1680', quote: '0' }; setCosts(c); void run(c); }}>{f.t('Fill demo costs')}</button>
      <div className="cmp mt">
        <div className="cr hd small muted"><span>{f.L('Option', 'पर्याय')}</span><span>{f.t('Rate')}</span><span>{f.t('Gross')}</span><span>{f.t('Seller costs')}</span><span>{f.t('Estimated net')}</span></div>
        {res?.rows.map((r) => (
          <div key={r.key} className={`cr ${res.ranked && res.best === r.key ? 'best' : ''}`}>
            <span className="lab">{r.kind === 'quote' ? '🤝 ' : '🏛️ '}{f.lang === 'mr' ? r.labelMr : r.labelEn}<br /><span className="small muted">{f.t(r.pickup === 'farm_pickup' ? 'Farm pickup' : 'Delivered to market')}</span></span>
            <span className="num"><span className="k">{f.t('Rate')}</span>{f.rs(r.rate)}</span>
            <span className="num"><span className="k">{f.t('Gross')}</span>{f.rs(r.gross)}</span>
            <label><span className="k">{f.t('Seller costs')}</span><input className="inp" inputMode="decimal" value={costs[r.key] ?? ''} onChange={(e) => set(r.key, e.target.value)} aria-label={`${f.t('Seller costs')} ${r.labelEn}`} style={{ minHeight: 44 }} /></label>
            <b className="num mid" style={{ fontSize: 20 }}><span className="k">{f.t('Estimated net')}</span>{r.net ? f.rs(r.net) : '—'}</b>
          </div>
        ))}
      </div>
      {res && (res.ranked ? (
        <div className="banner ok mt">{res.best === 'quote'
          ? f.L(`The pickup quote leaves ${f.rs(res.leadOverNext)} more than the next option after costs. The highest market price is not the best net.`, `खर्च वजा करून पिकअप दरात पुढील पर्यायापेक्षा ${f.rs(res.leadOverNext)} जास्त राहतात. सर्वाधिक बाजारभाव म्हणजे सर्वाधिक निव्वळ नव्हे.`)
          : f.L(`${res.best} leads by ${f.rs(res.leadOverNext)} after costs.`, `खर्चानंतर ${res.best} ${f.rs(res.leadOverNext)} ने पुढे.`)}</div>
      ) : <div className="banner warn mt">{f.L('Ranking is off until every cost is entered.', 'सर्व खर्च भरेपर्यंत क्रम लावला जात नाही.')}</div>)}
      <p className="small muted">{f.L(`Estimate only, reference date ${res ? f.dl(res.referenceDate) : ''}. Not a guaranteed price. No payment happens in the portal.`, `फक्त अंदाज. संदर्भ दिनांक ${res ? f.dl(res.referenceDate) : ''}. हमी भाव नाही. पोर्टलमध्ये पैसे व्यवहार होत नाहीत.`)}</p>
      <div className="row mt"><button className="btn" onClick={onSell}>{f.t('Record sale')} →</button></div>
    </Modal>
  );
}

function SellModal({ o, onClose, onDone }: { o: Offer; onClose: () => void; onDone: () => void }) {
  const { f, fail, celebrate, toast } = useApp();
  const [qty, setQty] = useState('5');
  const [rate, setRate] = useState(o.rate.replace(/\.00$/, ''));
  const [busy, setBusy] = useState(false);
  const [rcpt, setRcpt] = useState<null | { data: { id: string; gross: string; qtyQ: string; listing: { id: string; openQ: string }; request: { id: string; openQ: string } }; balance: { supplyQ: string; demandQ: string }; replayed?: boolean }>(null);
  const key = useRef(newKey());
  const q = Number(normDigits(qty)) || 0;
  const r = Number(normDigits(rate)) || 0;
  const submit = async () => {
    setBusy(true);
    try {
      const res = await api<NonNullable<typeof rcpt>>('/sales', { method: 'POST', key: key.current, body: { offerId: o.id, quantity: normDigits(qty), rate: normDigits(rate) } });
      setRcpt(res); celebrate('coin');
      if (res.replayed) toast(f.L('Same receipt returned. No second sale was recorded.', 'तीच पावती परत आली. दुसरी विक्री नोंदली नाही.'));
    } catch (e) { fail(e); }
    finally { setBusy(false); }
  };
  return (
    <Modal open onClose={rcpt ? onDone : onClose} title={rcpt ? f.t('Receipt') : f.t('Record sale')}>
      {rcpt ? (
        <div className="receipt">
          <span className="stamp">{f.t('Recorded')} ✓</span>
          <div className="big num">{f.rs(rcpt.data.gross)}</div>
          <p>{f.q(rcpt.data.qtyQ)} × {f.rs(rate)} · <span className="code">{rcpt.data.id}</span> · {f.L('farmer-reported', 'शेतकऱ्याने नोंदवलेले')}</p>
          <dl className="meta">
            <dt>{f.t('Lot')} {rcpt.data.listing.id}</dt><dd>{f.q(rcpt.data.listing.openQ)} {f.L('left', 'शिल्लक')}</dd>
            <dt>{f.t('Request')} {rcpt.data.request.id}</dt><dd>{f.q(rcpt.data.request.openQ)} {f.L('left', 'शिल्लक')}</dd>
            <dt>{f.t('Balance')}</dt><dd>{f.t('Supply')} {f.q(rcpt.balance.supplyQ)} · {f.t('Demand')} {f.q(rcpt.balance.demandQ)}</dd>
          </dl>
          <div className="row mt">
            <button className="btn alt sm" onClick={submit} disabled={busy}>{f.L('Retry (same key)', 'पुन्हा पाठवा (तीच की)')}</button>
            <button className="btn" onClick={onDone}>{f.t('Close')}</button>
          </div>
        </div>
      ) : (
        <>
          <p className="muted">{f.L('Record only after the goods are actually sold. This is confirmed once and cannot be deleted; a correction goes to the GP for review.', 'माल प्रत्यक्ष विकल्यानंतरच नोंदवा. एकदाच खात्री होते, हटवता येत नाही; दुरुस्ती ग्रामपंचायतीकडे तपासणीसाठी जाते.')}</p>
          <div className="fgrid mt">
            <label className="f">{f.L('Actual quantity (q)', 'प्रत्यक्ष प्रमाण (क्विं)')}<input className="inp" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} /></label>
            <label className="f">{f.L('Realised rate (₹/q)', 'मिळालेला दर (₹/क्विं)')}<input className="inp" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} /></label>
          </div>
          <div className="banner info mt">{f.L('You will receive', 'तुम्हाला मिळतील')} <b className="mid">{f.rs(Math.round(q * r * 100) / 100)}</b> · {f.t('Quote')} <span className="code">{o.id}</span> · {f.L('max', 'कमाल')} {f.q(o.qtyQ)}</div>
          <div className="row mt">
            <button className="btn" disabled={busy || !q || !r} onClick={submit}><Icon k="check" />{f.t('Confirm')}</button>
            <button className="btn alt" onClick={onClose}>{f.t('Cancel')}</button>
          </div>
        </>
      )}
    </Modal>
  );
}
