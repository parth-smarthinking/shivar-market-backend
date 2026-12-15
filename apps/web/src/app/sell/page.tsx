'use client';
import Link from 'next/link';
import { useMemo, useRef, useState } from 'react';
import { Card, Gate, Hero, Icon, Pill } from '@/components/ui';
import { ApiFail, api, newKey } from '@/lib/api';
import { PRODUCTS, normDigits } from '@/lib/fmt';
import { useApp, useData } from '@/lib/store';

type Receipt = { data: { id: string; openKg: string; totalQ: string; product: string; day: string; expiresAt: string; assisted?: boolean }; balance: { supplyQ: string; demandQ: string; gapQ: string }; replayed?: boolean };

function previewKg(q: string, unit: string) {
  const s = normDigits(q);
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const dec = (s.split('.')[1] ?? '').length;
  if ((unit === 'q' && dec > 4) || (unit === 'kg' && dec > 2)) return 'dec';
  const n = Number(s);
  if (n <= 0) return null;
  return unit === 'q' ? n * 100 : n;
}

export default function Sell() {
  return <Gate roles={['farmer', 'gp']}><SellForm /></Gate>;
}

function SellForm() {
  const { f, me, village, online, saveDraft, toast, fail, celebrate } = useApp();
  const [product, setProduct] = useState('ON');
  const [day, setDay] = useState('2026-12-15');
  const [qty, setQty] = useState('');
  const [unit, setUnit] = useState('q');
  const [ask, setAsk] = useState('');
  const [notes, setNotes] = useState('');
  const [exp, setExp] = useState('18:00');
  const [step, setStep] = useState<'edit' | 'review' | 'done'>('edit');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<Record<string, string>>({});
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [consent, setConsent] = useState<{ id: string; farmer: { code: string; nameEn: string; nameMr: string } } | null>(null);
  const key = useRef(newKey()); // one retry key per user action (BRD API-01)
  const { data: prices } = useData<{ data: { rows: { market: string; modal: string | null; comparable: boolean; nameEn: string; nameMr: string }[] } }>(
    `/prices?village=${village}&crop=${product === 'ONB' ? 'ON' : product}&grade=${product === 'ONB' ? 'B' : 'A'}&days=1`, { cache: true });
  const kg = useMemo(() => previewKg(qty, unit), [qty, unit]);
  const isGp = me?.role === 'gp';

  const validate = () => {
    const e: Record<string, string> = {};
    if (kg === null) e.quantity = f.L('Enter a positive number, for example 12 or 12.5.', 'धन अंक लिहा, उदा. १२ किंवा १२.५.');
    else if (kg === 'dec') e.quantity = f.L(unit === 'q' ? 'Up to 4 decimal places in q.' : 'Up to 2 decimal places in kg.', unit === 'q' ? 'क्विंटलमध्ये जास्तीत जास्त ४ दशांश.' : 'किलोमध्ये जास्तीत जास्त २ दशांश.');
    else if ((kg as number) > 50000) e.quantity = f.L('Above the village limit of 500 q.', 'गावाची ५०० क्विं मर्यादा ओलांडली.');
    if (ask && !/^\d+(\.\d{1,2})?$/.test(normDigits(ask))) e.ask = f.L('Use a rate like 2300 or 2300.50.', '२३०० किंवा २३००.५० असा दर लिहा.');
    if (/(\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}/.test(normDigits(notes))) e.notes = f.L('Remove phone numbers from the note.', 'टीपेतून फोन नंबर काढा.');
    if (isGp && !consent) e.consent = f.t('Start an assisted session with the farmer first.');
    setErr(e);
    return !Object.keys(e).length;
  };
  const body = { product, day, quantity: normDigits(qty), unit, ask: ask ? normDigits(ask) : null, notes, expiresAt: exp, ...(consent ? { consent: consent.id } : {}) };

  const publish = async () => {
    if (!online) {
      saveDraft({ id: key.current, key: key.current, product, day, quantity: normDigits(qty), unit, ask, notes, savedAt: Date.now() });
      toast(f.L('Saved as a pending draft. It does not count in totals until you sync.', 'प्रलंबित मसुदा जतन केला. सिंक होईपर्यंत तो एकूणात मोजला जात नाही.'));
      setStep('edit'); setQty(''); key.current = newKey();
      return;
    }
    setBusy(true);
    try {
      const r = await api<Receipt>('/listings', { method: 'POST', body, key: key.current });
      setReceipt(r); setStep('done'); celebrate('sack');
    } catch (e) {
      if (e instanceof ApiFail && e.info.field) setErr({ [String(e.info.field)]: fail(e) }); else fail(e);
    } finally { setBusy(false); }
  };

  if (step === 'done' && receipt) {
    const r = receipt.data;
    return (
      <div className="enter">
        <Hero kicker={f.t('Receipt')} title={`${f.t('Published')} · ${r.id}`} />
        <Card className="receipt" tilt={6} style={{ maxWidth: 640 }}>
          <span className="stamp">{f.t('Published')} ✓</span>
          <dl className="meta" style={{ fontSize: 16 }}>
            <dt>{f.t('Lot')}</dt><dd><span className="code">{r.id}</span></dd>
            <dt>{f.t('Crop')}</dt><dd>{f.pn(r.product)}</dd>
            <dt>{f.t('Quantity')}</dt><dd>{f.q(r.totalQ)} = {f.nf(r.openKg)} {f.t('kg')}</dd>
            <dt>{f.t('Available day')}</dt><dd>{f.dl(r.day)}</dd>
            <dt>{f.t('Expires')}</dt><dd>{f.tm(r.expiresAt)} IST</dd>
          </dl>
          <div className="vs mt2">
            <div className="d"><div className="small">{f.t('Demand')}</div><div className="mid num">{f.q(receipt.balance.demandQ)}</div></div>
            <div className="x">VS</div>
            <div className="s"><div className="small">{f.t('Supply')}</div><div className="mid num">{f.q(receipt.balance.supplyQ)}</div></div>
          </div>
          <div className="row mt2">
            <Link className="btn" href={`/balance?crop=${r.product}`}><Icon k="balance" />{f.L('Watch the sacks drop', 'पोती पडताना पाहा')}</Link>
            <button className="btn alt" onClick={() => { setStep('edit'); setQty(''); setReceipt(null); key.current = newKey(); }}><Icon k="plus" />{f.L('List another', 'आणखी नोंदवा')}</button>
          </div>
        </Card>
      </div>
    );
  }

  const ref = prices?.data.rows ?? [];
  return (
    <div className="enter">
      <Hero kicker={`${f.t('List produce')} · ${f.vn(village)}`} title={isGp && consent ? `${f.t('Assist a farmer')}: ${f.nm(consent.farmer)}` : f.t('List produce')}>
        {f.L('Enter the quantity, check the reference price and review before publishing. A published lot adds to the village supply.', 'प्रमाण लिहा, संदर्भ भाव पाहा आणि प्रकाशित करण्यापूर्वी तपासा. प्रकाशित लॉट गावाच्या पुरवठ्यात जोडला जातो.')}
      </Hero>
      {isGp && <AssistBox consent={consent} setConsent={setConsent} error={err.consent} />}
      <div className="grid g75">
        <Card tilt={0}>
          {step === 'edit' ? (
            <form onSubmit={(e) => { e.preventDefault(); if (validate()) setStep('review'); }} noValidate>
              <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
                <legend className="small muted" style={{ fontWeight: 700 }}>{f.t('Crop')}</legend>
                <div className="filters" style={{ marginBottom: 16 }}>
                  {['ON', 'TO', 'MZ'].map((c) => <button type="button" key={c} className={`chip ${product === c ? 'on' : ''}`} aria-pressed={product === c} onClick={() => setProduct(c)}><i style={{ background: PRODUCTS[c].c }} />{PRODUCTS[c].emoji} {f.pn(c)}</button>)}
                </div>
              </fieldset>
              <div className="fgrid">
                <label className="f">{f.t('Quantity')}
                  <div className="uq">
                    <input className="inp" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} aria-invalid={!!err.quantity} placeholder="12" />
                    <select className="inp" value={unit} onChange={(e) => setUnit(e.target.value)} aria-label={f.t('Unit')}><option value="q">{f.t('q')}</option><option value="kg">{f.t('kg')}</option></select>
                  </div>
                  <span className="small muted" aria-live="polite">{typeof kg === 'number' ? `= ${f.nf(kg)} ${f.t('kg')} = ${f.q(kg / 100)}` : f.L('1 q = 100 kg', '१ क्विं = १०० किलो')}</span>
                  {err.quantity && <span className="err">{err.quantity}</span>}
                </label>
                <label className="f">{f.t('Available day')}
                  <select className="inp" value={day} onChange={(e) => setDay(e.target.value)}>
                    <option value="2026-12-15">{f.t('Today')} · {f.dl('2026-12-15')}</option><option value="2026-12-16">{f.t('Tomorrow')} · {f.dl('2026-12-16')}</option>
                  </select>
                </label>
                <label className="f">{f.t('Expiry time')}
                  <input className="inp" type="time" value={exp} onChange={(e) => setExp(e.target.value)} />
                </label>
                <label className="f">{f.t('Asking price (optional)')} (₹/{f.t('q')})
                  <input className="inp" inputMode="decimal" value={ask} onChange={(e) => setAsk(e.target.value)} aria-invalid={!!err.ask} />
                  {err.ask && <span className="err">{err.ask}</span>}
                </label>
              </div>
              <label className="f mt">{f.t('Notes (optional)')}
                <textarea className="inp" maxLength={250} value={notes} onChange={(e) => setNotes(e.target.value)} aria-invalid={!!err.notes} />
                <span className="small muted">{f.dig(notes.length)}/{f.dig(250)} · {f.L('No phone numbers. Buyers never see your contact.', 'फोन नंबर नको. खरेदीदारांना तुमचा संपर्क दिसत नाही.')}</span>
                {err.notes && <span className="err">{err.notes}</span>}
              </label>
              {err.consent && <p className="err">{err.consent}</p>}
              <button className="btn mt" type="submit"><Icon k="check" />{f.t('Review')}</button>
            </form>
          ) : (
            <div>
              <h2>{f.t('Preview')}</h2>
              <Card className="lot mt" tilt={10} style={{ ['--c' as string]: PRODUCTS[product].c }}>
                <div className="top"><b className="mid">{PRODUCTS[product].emoji} {f.pn(product)}</b><Pill s={online ? 'open' : 'pending'}>{online ? f.L('Ready to publish', 'प्रकाशनास तयार') : f.t('Pending')}</Pill></div>
                <div className="big num pop">{f.q(Number(normDigits(qty)) * (unit === 'kg' ? 0.01 : 1))}</div>
                <div className="muted">= {f.nf(kg as number)} {f.t('kg')} · {f.dl(day)} · {f.t('Expires')} {f.dig(exp)} IST</div>
                {ask && <div>{f.t('Asking price (optional)')}: <b>{f.rs(normDigits(ask))}</b>/{f.t('q')}</div>}
                {notes && <div className="small">“{notes}”</div>}
                <div className="small muted">{f.vn(village)} · {isGp && consent ? `${consent.farmer.code} (${f.L('assisted', 'मदतीने')})` : me?.user.code}</div>
              </Card>
              {!online && <div className="banner warn mt">{f.L('You are offline. This will be saved as a pending draft and will not count until you sync from Account.', 'तुम्ही ऑफलाइन आहात. हा प्रलंबित मसुदा म्हणून जतन होईल व खात्यातून सिंक होईपर्यंत मोजला जाणार नाही.')}</div>}
              <div className="row mt2">
                <button className="btn" disabled={busy} onClick={publish}><Icon k="sell" />{online ? f.t('Publish') : f.t('Save draft')}</button>
                <button className="btn alt" disabled={busy} onClick={() => setStep('edit')}>{f.t('Edit')}</button>
              </div>
            </div>
          )}
        </Card>
        <Card tilt={6}>
          <h2>{f.t('Reference price')}</h2>
          <p className="muted small">{f.pn(product)} · {f.dl('2026-12-15')}</p>
          <div className="stack3 mt">
            {ref.map((r) => (
              <div key={r.market} className="qi">
                <span>{f.lang === 'mr' ? r.nameMr : r.nameEn}</span>
                <b className="mid num">{r.comparable ? f.rs(r.modal) : <span className="small muted">{f.t('Price unavailable')}</span>}</b>
              </div>
            ))}
          </div>
          {typeof kg === 'number' && ref.some((r) => r.comparable) && (
            <p className="mt">{f.L('At these rates your lot is worth about', 'या भावाने तुमच्या लॉटची किंमत साधारण')}{' '}
              <b>{ref.filter((r) => r.comparable).map((r) => f.rs(Math.round((kg / 100) * Number(r.modal)))).join(' – ')}</b>
              {f.lang === 'mr' ? ' होईल.' : '.'}</p>
          )}
          <p className="muted small mt">{f.t('Reference only. A rate carries no guarantee of sale.')}</p>
        </Card>
      </div>
    </div>
  );
}

function AssistBox({ consent, setConsent, error }: { consent: unknown; setConsent: (c: never) => void; error?: string }) {
  const { f, fail, toast } = useApp();
  const [farmer, setFarmer] = useState('F01');
  const [code, setCode] = useState('');
  if (consent) return <div className="banner ok"><Icon k="check" />{f.t('Consent active')} · {f.L('The farmer stays the owner. You are recorded as the helper.', 'शेतकरी मालक राहतो. तुमची नोंद मदतनीस म्हणून होते.')}</div>;
  return (
    <Card tilt={0} style={{ marginBottom: 22 }}>
      <h3>{f.t('Assist a farmer')}</h3>
      <p className="small muted">{f.L('The farmer confirms with the code on their phone (demo: 123456). The session ends after 15 minutes.', 'शेतकरी त्यांच्या फोनवरील कोडने खात्री करतात (डेमो: 123456). सत्र १५ मिनिटांनी संपते.')}</p>
      <div className="row mt">
        <label className="f">{f.t('Farmer code')}<input className="inp" value={farmer} onChange={(e) => setFarmer(e.target.value)} style={{ width: 120 }} /></label>
        <label className="f">{f.t('Farmer OTP')}<input className="inp" value={code} inputMode="numeric" onChange={(e) => setCode(e.target.value)} style={{ width: 140 }} /></label>
        <button className="btn dem" style={{ alignSelf: 'end' }} onClick={async () => {
          try { const r = await api<{ data: never }>('/consents', { method: 'POST', body: { farmer, code } }); setConsent(r.data); toast(f.t('Consent active')); }
          catch (e) { fail(e); }
        }}>{f.t('Start assisted session')}</button>
      </div>
      {error && <p className="err">{error}</p>}
    </Card>
  );
}
