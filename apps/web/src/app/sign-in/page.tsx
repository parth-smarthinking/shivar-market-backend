'use client';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { Card, Hero, Icon, Loading, Pill } from '@/components/ui';
import { ROLES, normDigits } from '@/lib/fmt';
import { api } from '@/lib/api';
import { useApp, useData, type Me } from '@/lib/store';

type Ident = { code: string; nameEn: string; nameMr: string; phoneMasked: string; color: string; roles: string[]; villages: string[] };
const HOME: Record<string, string> = { farmer: '/sell', buyer: '/buy', gp: '/gp', admin: '/admin' };
const TASK: Record<string, [string, string]> = {
  F01: ['List 12 q of red onion and compare quotes', '१२ क्विं लाल कांदा नोंदवा व दरांची तुलना करा'],
  B01: ['Quote on lot L09 against request R01', 'मागणी R01 साठी लॉट L09 वर दर द्या'],
  B02: ['Check that B01’s private quote is hidden', 'B01 चा खाजगी दर दिसत नाही हे तपासा'],
  O01: ['Export Pimpali totals and review queues', 'पिंपळीचे आकडे निर्यात करा व रांगा तपासा'],
  A01: ['Replay imports, check feeds, grant roles', 'आयात, स्रोत व भूमिका व्यवस्थापन'],
};

export default function SignIn() {
  const { f, setMe, me, signOut, toast, fail } = useApp();
  const router = useRouter();
  const { data } = useData<{ data: Ident[] }>('/auth/identities');
  const [pick, setPick] = useState<Ident | null>(null);
  const [challenge, setChallenge] = useState<string | null>(null);
  const [otp, setOtp] = useState(['', '', '', '', '', '']);
  const [terms, setTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const boxes = useRef<(HTMLInputElement | null)[]>([]);

  const send = async (u: Ident) => {
    setPick(u); setErr(''); setOtp(['', '', '', '', '', '']);
    try {
      const r = await api<{ data: { challengeId: string } }>('/auth/challenges', { method: 'POST', body: { user: u.code } });
      setChallenge(r.data.challengeId);
      setTimeout(() => boxes.current[0]?.focus(), 60);
    } catch (e) { fail(e); }
  };
  const setDigit = (i: number, v: string) => {
    const clean = normDigits(v).replace(/\D/g, '');
    if (clean.length > 1) { // paste
      const all = clean.slice(0, 6).split('');
      setOtp((o) => o.map((_, k) => all[k] ?? ''));
      boxes.current[Math.min(5, all.length)]?.focus();
      return;
    }
    setOtp((o) => o.map((x, k) => (k === i ? clean : x)));
    if (clean && i < 5) boxes.current[i + 1]?.focus();
  };
  const verify = async () => {
    if (!challenge) return;
    setBusy(true); setErr('');
    try {
      if (me) await signOut();
      const r = await api<{ data: Me }>('/auth/verify', { method: 'POST', body: { challengeId: challenge, code: otp.join(''), acceptTerms: terms } });
      setMe(r.data);
      toast(`${f.t('Signed in as')} ${f.nm(r.data.user)} · ${f.t(ROLES[r.data.role])}`);
      router.push(HOME[r.data.role] ?? '/markets');
    } catch (e) { setErr(fail(e)); setOtp(['', '', '', '', '', '']); boxes.current[0]?.focus(); }
    finally { setBusy(false); }
  };

  return (
    <div className="enter">
      <Hero kicker={f.t('Sign in')} title={pick ? f.t('Phone verification') : f.t('Choose a test identity')}>
        {f.L('These are fictional demo accounts. The code is always 123456. Do not enter real personal information.',
          'ही काल्पनिक डेमो खाती आहेत. कोड नेहमी 123456. खरी वैयक्तिक माहिती टाकू नका.')}
      </Hero>
      {me && !pick && <div className="banner info">{f.t('Signed in as')} <b>{f.nm(me.user)}</b> · {f.t(ROLES[me.role])}. {f.L('Pick another identity to switch.', 'बदलण्यासाठी दुसरी ओळख निवडा.')}</div>}
      {!data && <Loading />}
      {!pick && data && (
        <div className="ids">
          {data.data.map((u) => (
            <IdentityCard key={u.code} u={u} onPick={() => send(u)} />
          ))}
        </div>
      )}
      {pick && (
        <Card tilt={0} style={{ maxWidth: 560 }}>
          <div className="row">
            <span className="av lg" style={{ background: pick.color }}>{pick.code}</span>
            <div><h3>{f.nm(pick)}</h3><div className="muted small">{pick.phoneMasked}</div></div>
          </div>
          <p className="mt">{f.L('We sent a 6-digit code to this phone (simulated).', 'या फोनवर ६ अंकी कोड पाठवला आहे (नमुना).')}</p>
          <div className="otp mt" role="group" aria-label={f.t('Verification code')}>
            {otp.map((d, i) => (
              <input key={i} ref={(r) => { boxes.current[i] = r; }} className={d ? 'filled' : ''} inputMode="numeric" autoComplete={i === 0 ? 'one-time-code' : 'off'}
                aria-label={`${f.t('Verification code')} ${i + 1}`} value={d} maxLength={6}
                onChange={(e) => setDigit(i, e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Backspace' && !d && i) boxes.current[i - 1]?.focus(); if (e.key === 'Enter') verify(); }} />
            ))}
          </div>
          <button className="btn sm alt mt" onClick={() => { setOtp('123456'.split('')); }}>{f.L('Fill demo code', 'नमुना कोड भरा')}</button>
          <label className="row mt" style={{ fontWeight: 600, gap: 10, alignItems: 'flex-start' }}>
            <input type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} style={{ width: 22, height: 22, marginTop: 2 }} />
            <span>{f.t('I accept the demo terms and privacy notice')}<br /><span className="small muted">{f.L('All data in this demo is fictional and resets on demand.', 'या डेमोतील सर्व माहिती काल्पनिक आहे व रीसेट करता येते.')}</span></span>
          </label>
          {err && <p className="err" role="alert">{err}</p>}
          <div className="row mt">
            <button className="btn" disabled={busy || otp.join('').length !== 6 || !terms} onClick={verify}><Icon k="check" />{f.t('Verify and continue')}</button>
            <button className="btn alt" onClick={() => { setPick(null); setChallenge(null); }}>{f.t('Back')}</button>
          </div>
        </Card>
      )}
    </div>
  );
}

function IdentityCard({ u, onPick }: { u: Ident; onPick: () => void }) {
  const { f } = useApp();
  const [flip, setFlip] = useState(false);
  return (
    <div className={`flip idf ${flip ? 'on' : ''}`} onMouseEnter={() => setFlip(true)} onMouseLeave={() => setFlip(false)}>
      <div className="fi">
        <Card className="id ff" tilt={10}>
          <span className="av lg pop" style={{ background: u.color }}>{u.code}</span>
          <h3 className="pop2">{f.nm(u)}</h3>
          <div>{u.roles.map((r) => <Pill key={r} s="verified">{f.t(ROLES[r])}</Pill>)}</div>
          <p className="small muted">{f.L(...TASK[u.code])}</p>
          <button className="btn sm" onClick={onPick} onFocus={() => setFlip(false)}>{f.t('Sign in')} →</button>
        </Card>
        <Card className="id fb" tilt={0} style={{ background: u.color, color: '#122F2B' }}>
          <span className="av lg" style={{ background: '#fff' }}>{u.code}</span>
          <h3>{f.nm(u)}</h3>
          <div className="small"><b>{u.phoneMasked}</b></div>
          <div className="small">{f.t('Village')}: {u.villages.map((v) => (v === '*' ? f.L('All', 'सर्व') : f.vn(v))).join(', ')}</div>
          <button className="btn sm gold" onClick={onPick}>{f.t('Send code')} →</button>
        </Card>
      </div>
    </div>
  );
}
