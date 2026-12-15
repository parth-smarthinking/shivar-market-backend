'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Card, Empty, Gate, Hero, Icon, Pill } from '@/components/ui';
import { api } from '@/lib/api';
import { ROLES } from '@/lib/fmt';
import { useApp, type Me } from '@/lib/store';

export default function Account() {
  return <Gate roles={['farmer', 'buyer', 'gp', 'admin']}><Acc /></Gate>;
}

function Acc() {
  const app = useApp();
  const { f, me, drafts, personal, online, theme } = app;
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  if (!me) return null;
  const roles = [...new Set(me.grants.map((g) => g.role))];
  const sync = async (id: string) => {
    const d = drafts.find((x) => x.id === id)!;
    setBusy(id);
    try {
      const r = await api<{ data: { id: string } }>('/listings', { method: 'POST', key: d.key, body: { product: d.product, day: d.day, quantity: d.quantity, unit: d.unit, ask: d.ask || null, notes: d.notes } });
      app.dropDraft(id); app.toast(`${f.t('Published')} · ${r.data.id}`); app.bump(); app.celebrate('sack');
    } catch (e) { app.fail(e); } finally { setBusy(null); }
  };
  return (
    <div className="enter">
      <Hero kicker={f.t('Account')} title={f.nm(me.user)}>{me.user.phoneMasked} · {f.t(ROLES[me.role])} · {f.vn(me.village)}</Hero>
      <div className="split">
        <Card tilt={8}>
          <div className="row"><span className="av lg pop" style={{ background: me.user.color }}>{me.user.code}</span><div><h3>{f.nm(me.user)}</h3><div className="small muted">{me.user.phoneMasked}</div></div></div>
          {roles.length > 1 && (
            <label className="f mt">{f.L('Active role', 'सक्रिय भूमिका')}
              <select className="inp" value={me.role} onChange={async (e) => { try { const r = await api<{ data: Me }>('/me', { method: 'PATCH', body: { role: e.target.value } }); app.setMe(r.data); } catch (err) { app.fail(err); } }}>
                {roles.map((r) => <option key={r} value={r}>{f.t(ROLES[r])}</option>)}
              </select>
            </label>
          )}
          <div className="row mt">
            <Link className="btn alt" href="/sign-in"><Icon k="account" />{f.L('Switch demo account', 'डेमो खाते बदला')}</Link>
            <button className="btn bad" onClick={async () => { await app.signOut(); router.push('/markets'); }}><Icon k="out" />{f.t('Sign out')}</button>
          </div>
        </Card>
        <Card tilt={8}>
          <h3>{f.t('Language')} & {f.t('Theme')}</h3>
          <div className="seg mt">{(['mr', 'en'] as const).map((l) => <button key={l} className={f.lang === l ? 'on' : ''} onClick={() => app.setLang(l)}>{l === 'mr' ? 'मराठी' : 'English'}</button>)}</div>
          <div className="seg mt">{(['light', 'dark', 'system'] as const).map((t) => <button key={t} className={theme === t ? 'on' : ''} onClick={() => app.setTheme(t)}>{f.t(t === 'light' ? 'Light' : t === 'dark' ? 'Dark' : 'Device')}</button>)}</div>
          <h3 className="mt2">{f.t('Device')}</h3>
          <div className="seg mt">
            <button className={!personal ? 'on' : ''} onClick={() => app.setPersonal(false)}>{f.t('Shared device')}</button>
            <button className={personal ? 'on' : ''} onClick={() => app.setPersonal(true)}>{f.t('Personal device')}</button>
          </div>
          <p className="small muted mt">{personal ? f.L('Drafts are kept in this browser for 48 hours. Not suitable for sensitive data.', 'मसुदे या ब्राउझरमध्ये ४८ तास राहतात. संवेदनशील माहितीसाठी योग्य नाही.') : f.L('Drafts stay in memory only and are cleared when you sign out.', 'मसुदे फक्त मेमरीत राहतात व साइन आउट केल्यावर पुसले जातात.')}</p>
          <div className="row mt"><button className={`btn sm ${online ? 'bad' : ''}`} onClick={() => app.setOffline(online)}><Icon k={online ? 'wifioff' : 'wifi'} />{online ? f.L('Go offline', 'ऑफलाइन जा') : f.L('Reconnect', 'पुन्हा जोडा')}</button></div>
        </Card>
      </div>
      <h2 className="mt2" style={{ marginBottom: 14 }}>{f.t('Saved drafts')} <Pill s={drafts.length ? 'pending' : 'synced'}>{f.dig(drafts.length)}</Pill></h2>
      {!drafts.length && <Empty title={f.L('No unsent drafts', 'न पाठवलेले मसुदे नाहीत')}>{f.L('Go offline and list produce to try the pending queue.', 'प्रलंबित रांग पाहण्यासाठी ऑफलाइन जाऊन माल नोंदवा.')}</Empty>}
      <div className="grid g3">
        {drafts.map((d) => (
          <Card key={d.id} className="lot" tilt={6}>
            <div className="top"><b>{f.pn(d.product)}</b><Pill s="pending">{f.L('Private · pending', 'खाजगी · प्रलंबित')}</Pill></div>
            <div className="mid num">{f.nf(d.quantity, 4)} {f.t(d.unit)}</div>
            <div className="small muted">{f.dl(d.day)} · {f.L('Not counted in totals', 'एकूणात मोजले नाही')}</div>
            <div className="row">
              <button className="btn sm" disabled={!online || busy === d.id} onClick={() => sync(d.id)}>{f.t('Sync and publish')}</button>
              <button className="btn sm bad" onClick={() => app.dropDraft(d.id)}>{f.t('Discard')}</button>
            </div>
            {!online && <span className="small muted">{f.L('Reconnect to publish.', 'प्रकाशनासाठी पुन्हा जोडा.')}</span>}
          </Card>
        ))}
      </div>
    </div>
  );
}
