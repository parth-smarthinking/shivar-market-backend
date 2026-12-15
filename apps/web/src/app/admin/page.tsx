'use client';
import { useState } from 'react';
import { Card, Gate, Hero, Icon, Loading, Pill } from '@/components/ui';
import { api } from '@/lib/api';
import { ROLES } from '@/lib/fmt';
import { useApp, useData } from '@/lib/store';

type Feeds = { feeds: { market: string; nameEn: string; nameMr: string; status: string; checkedAt: string }[]; batches: { id: string; market: string; checksum: string; state: string; accepted: number; rejected: number; receivedAt: string; rejectedRows: { row: number; reason: string; raw: string }[] }[]; rejectedTotal: number };
type Grant = { id: string; user: string; nameEn: string; nameMr: string; role: string; village: string; state: string };
type Audit = { seq: number; actor: string; action: string; target: string; villageCode: string | null; reason: string | null; at: string };

const SAMPLE = { market: 'PUN', rows: [
  { product: 'ON', date: '2026-12-15', min: 2120, modal: 2360, max: 2560, unit: 'INR/q', source: 'PUN-1215-ON-r2' },
  { product: 'TO', date: '2026-12-15', min: 1900, modal: 1600, max: 1750, unit: 'INR/q', source: 'PUN-1215-TO-bad' },
] };

export default function Admin() {
  return <Gate roles={['admin']}><Console /></Gate>;
}

function Console() {
  const { f, fail, toast, bump } = useApp();
  const feeds = useData<{ data: Feeds }>('/admin/feeds');
  const grants = useData<{ data: Grant[] }>('/admin/grants');
  const audit = useData<{ data: Audit[] }>('/audit?limit=40');
  const [last, setLast] = useState<{ id: string; accepted: number; rejected: number; duplicate: boolean; state: string } | null>(null);
  const [g, setG] = useState({ user: 'B03', role: 'buyer', village: 'DOR', reason: '' });
  const refresh = () => { feeds.reload(); grants.reload(); audit.reload(); bump(); };
  const run = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); toast(ok); refresh(); } catch (e) { fail(e); } };

  return (
    <div className="enter">
      <Hero kicker={f.t('Admin')} title={f.L('Data, roles and audit', 'माहिती, भूमिका व लेखापरीक्षण')}>
        {f.L('Sensitive actions need a reason and leave an audit event. Admins have no default access to private negotiations.', 'संवेदनशील कृतीसाठी कारण लागते व लेखापरीक्षण नोंद होते. प्रशासकांना खाजगी वाटाघाटी दिसत नाहीत.')}
      </Hero>
      {!feeds.data && <Loading />}
      {feeds.data && (
        <div className="stack3">
          <div className="split">
            <Card tilt={6}>
              <h2>{f.t('Feeds')}</h2>
              <div className="q mt">
                {feeds.data.data.feeds.map((x) => (
                  <div key={x.market} className="qi">
                    <span><b>{f.lang === 'mr' ? x.nameMr : x.nameEn}</b><br /><span className="small muted">{f.t('Last checked')} {f.tm(x.checkedAt)} · {f.t('Trade date')} {f.dl('2026-12-15')}</span></span>
                    <span className="row"><Pill s={x.status} />
                      {x.status === 'fresh'
                        ? <button className="btn sm bad" onClick={() => run(() => api(`/admin/feeds/${x.market}`, { method: 'PATCH', body: { status: 'delayed' } }), `${x.market} · ${f.t('delayed')}`)}>{f.t('Simulate delay')}</button>
                        : <button className="btn sm" onClick={() => run(() => api(`/admin/feeds/${x.market}`, { method: 'PATCH', body: { status: 'fresh' } }), `${x.market} · ${f.t('fresh')}`)}>{f.t('Restore feed')}</button>}
                    </span>
                  </div>
                ))}
              </div>
              <p className="small muted mt">{f.L('A delayed feed keeps the last good price with its original trade date.', 'उशिरा स्रोतात शेवटचा योग्य भाव त्याच्या मूळ दिनांकासह राहतो.')}</p>
            </Card>
            <Card tilt={6}>
              <h2>{f.t('Import batches')}</h2>
              <p className="small muted">{f.L('Sample file: 2 Pune rows. One is valid; one has min > modal and is quarantined. Importing the same file again is a replay and adds nothing.', 'नमुना फाइल: पुण्याच्या २ ओळी. एक योग्य; एकीत किमान > सरासरी, ती वेगळी ठेवली जाते. तीच फाइल पुन्हा आयात केल्यास काहीही जोडले जात नाही.')}</p>
              <div className="row mt">
                <button className="btn gold" onClick={async () => { try { const r = await api<{ data: typeof last }>('/imports', { method: 'POST', body: SAMPLE }); setLast(r.data); toast(r.data!.duplicate ? f.L('Replay detected. No duplicate rows.', 'पुनरावृत्ती ओळखली. डुप्लिकेट ओळी नाहीत.') : f.L('Validated: 1 accepted, 1 quarantined', 'तपासले: १ स्वीकारली, १ वेगळी')); refresh(); } catch (e) { fail(e); } }}>
                  <Icon k="download" />{last ? f.t('Replay batch') : f.t('Import sample file')}</button>
                {last && last.state === 'validated' && !last.duplicate && <button className="btn" onClick={() => run(async () => { await api(`/imports/${last.id}/publish`, { method: 'POST' }); setLast({ ...last, state: 'published' }); }, f.L('Published as a new revision.', 'नवीन आवृत्ती म्हणून प्रकाशित.'))}>{f.t('Publish batch')}</button>}
              </div>
              {last && <div className={`banner ${last.duplicate ? 'warn' : 'ok'} mt`}>{last.id}: {f.dig(last.accepted)} ✓ · {f.dig(last.rejected)} ✗ {last.duplicate ? f.L('· replay, nothing added', '· पुनरावृत्ती, काही जोडले नाही') : ''}</div>}
              <div className="scroll mt">
                <table className="stack">
                  <thead><tr><th>ID</th><th>{f.t('Status')}</th><th className="r">✓</th><th className="r">✗</th><th>{f.t('Quarantined rows')}</th></tr></thead>
                  <tbody>{feeds.data.data.batches.map((b) => (
                    <tr key={b.id}><td><span className="code">{b.id}</span><div className="small muted">{b.checksum}…</div></td><td><Pill s={b.state === 'published' ? 'synced' : 'pending'}>{b.state}</Pill></td><td className="r">{f.dig(b.accepted)}</td><td className="r">{f.dig(b.rejected)}</td>
                      <td className="small">{b.rejectedRows.map((r) => `#${r.row} ${r.reason}`).join(', ') || '—'}</td></tr>))}</tbody>
                </table>
              </div>
            </Card>
          </div>
          <div className="split">
            <Card tilt={0}>
              <h2>{f.t('Role grants')}</h2>
              <div className="scroll mt">
                <table className="stack">
                  <thead><tr><th>{f.L('User', 'वापरकर्ता')}</th><th>{f.L('Role', 'भूमिका')}</th><th>{f.t('Village')}</th><th>{f.t('Status')}</th><th /></tr></thead>
                  <tbody>{grants.data?.data.map((x) => (
                    <tr key={x.id}><td><b>{x.user}</b> {f.nm(x)}</td><td>{f.t(ROLES[x.role])}</td><td>{x.village === '*' ? f.L('All', 'सर्व') : f.vn(x.village)}</td><td><Pill s={x.state === 'active' ? 'verified' : x.state === 'pending' ? 'pending' : 'withdrawn'}>{x.state}</Pill></td>
                      <td>{x.user !== 'A01' && <button className="btn sm alt" onClick={() => { const reason = prompt(f.t('Reason')) ?? ''; if (reason.trim().length >= 3) void run(() => api(`/admin/grants/${x.id}`, { method: 'PATCH', body: { state: x.state === 'active' ? 'revoked' : 'active', reason } }), `${x.user} · ${x.state === 'active' ? f.t('Revoke') : f.t('Restore')}`); }}>{x.state === 'active' ? f.t('Revoke') : f.t('Restore')}</button>}</td></tr>))}</tbody>
                </table>
              </div>
              <h3 className="mt2">{f.t('Grant role')}</h3>
              <div className="fgrid mt">
                <label className="f">{f.L('User code', 'वापरकर्ता कोड')}<input className="inp" value={g.user} onChange={(e) => setG({ ...g, user: e.target.value })} /></label>
                <label className="f">{f.L('Role', 'भूमिका')}<select className="inp" value={g.role} onChange={(e) => setG({ ...g, role: e.target.value })}>{['farmer', 'buyer', 'gp'].map((r) => <option key={r} value={r}>{f.t(ROLES[r])}</option>)}</select></label>
                <label className="f">{f.t('Village')}<select className="inp" value={g.village} onChange={(e) => setG({ ...g, village: e.target.value })}><option value="PIM">{f.vn('PIM')}</option><option value="DOR">{f.vn('DOR')}</option></select></label>
                <label className="f">{f.t('Reason')}<input className="inp" value={g.reason} onChange={(e) => setG({ ...g, reason: e.target.value })} /></label>
              </div>
              <button className="btn mt" disabled={g.reason.trim().length < 3} onClick={() => run(() => api('/admin/grants', { method: 'POST', body: g }), `${g.user} · ${f.t(ROLES[g.role])}`)}>{f.t('Grant role')}</button>
            </Card>
            <Card tilt={0}>
              <h2>{f.t('Audit history')}</h2>
              <div className="log mt">
                {audit.data?.data.map((a) => (
                  <div key={a.seq}><b>{f.tm(a.at)}</b> · {a.actor} · <span className="code">{a.action}</span> {a.target}{a.villageCode ? ` @${a.villageCode}` : ''}{a.reason ? ` — ${a.reason}` : ''}</div>
                ))}
              </div>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
