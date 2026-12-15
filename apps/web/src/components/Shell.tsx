'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { ROLES } from '@/lib/fmt';
import { useApp, useData } from '@/lib/store';
import { Fx } from './Fx';
import { Icon } from './ui';

const NAMES: Record<string, string> = {
  markets: 'Market prices', balance: 'Balance', 'sign-in': 'Sign in', sell: 'List produce', 'my-lots': 'My lots',
  buy: 'Buy', offers: 'Offers', gp: 'GP desk', admin: 'Admin', account: 'Account',
};
const NAV: Record<string, string[]> = {
  visitor: ['markets', 'balance', 'sign-in'],
  farmer: ['markets', 'balance', 'sell', 'my-lots', 'offers', 'account'],
  buyer: ['markets', 'balance', 'buy', 'offers', 'account'],
  gp: ['markets', 'balance', 'gp', 'sell', 'account'],
  admin: ['markets', 'balance', 'admin', 'gp', 'account'],
};
const MAIN: Record<string, string> = { visitor: 'sign-in', farmer: 'sell', buyer: 'buy', gp: 'gp', admin: 'admin' };

function Ticker() {
  const { f } = useApp();
  const { data } = useData<{ data: { crop: string; market: string; modal: string; change: number }[] }>('/ticker', { cache: true });
  const items = data?.data ?? [];
  const one = items.map((x, i) => (
    <span key={i}>
      {f.pn(x.crop)} · {f.mn(x.market).split(' ')[0]} <em>{f.rs(x.modal)}</em>{' '}
      <span className={x.change > 0 ? 'up' : x.change < 0 ? 'dn' : ''}>{x.change > 0 ? '▲' : x.change < 0 ? '▼' : '■'} {f.nf(Math.abs(x.change))}</span>
    </span>
  ));
  return (
    <div className="tick" aria-label="Market price ticker">
      <div>{one}{one.length ? <span>★ {f.t('Simulated data')} ★</span> : null}{one}{one.length ? <span>★ {f.t('Simulated data')} ★</span> : null}</div>
    </div>
  );
}

function Badge() {
  const { f } = useApp();
  const txt = f.lang === 'mr' ? 'नमुना माहिती • नमुना माहिती • ' : 'SIMULATED DATA • DEMO ONLY • ';
  return (
    <div className="badge" title={f.t('Simulated data')}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <defs><path id="bc" d="M50 50m-36 0a36 36 0 1 1 72 0a36 36 0 1 1-72 0" /></defs>
        <circle cx="50" cy="50" r="48" fill="#F6C45D" stroke="#122F2B" strokeWidth="3" />
        <text fontSize="10.5" fontWeight="800" fill="#122F2B" letterSpacing="1"><textPath href="#bc">{txt}</textPath></text>
      </svg>
      <span>{f.lang === 'mr' ? 'डेमो' : 'DEMO'}</span>
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const app = useApp();
  const { f, me, village, online, dark } = app;
  const path = usePathname();
  const route = path.split('/')[1] || 'markets';
  const role = me?.role ?? 'visitor';
  const nav = NAV[role];
  const [flies, setFlies] = useState<{ l: number; t: number; d: number }[]>([]);
  useEffect(() => setFlies(Array.from({ length: 14 }, (_, i) => ({ l: (i * 37) % 97, t: (i * 53) % 90, d: -(i % 9) }))), []);
  const villages = me ? [...new Set(me.grants.flatMap((g) => (g.village === '*' ? ['PIM', 'DOR'] : [g.village])))] : ['PIM', 'DOR'];
  const bn = ['markets', 'balance', MAIN[role], me ? 'account' : 'sign-in'].filter((x, i, a) => a.indexOf(x) === i);

  return (
    <>
      <a className="skip" href="#main">{f.L('Skip to content', 'मुख्य मजकुराकडे जा')}</a>
      <div className="flies" aria-hidden="true">{flies.map((x, i) => <i key={i} style={{ left: `${x.l}%`, top: `${x.t}%`, animationDelay: `${x.d}s` }} />)}</div>
      <div className="app">
        <header className="top">
          <svg className="sun" viewBox="0 0 200 200" aria-hidden="true">
            <g fill="#F6C45D"><circle cx="100" cy="100" r="34" />
              {Array.from({ length: 16 }, (_, i) => <rect key={i} x="96" y="6" width="8" height="40" rx="4" transform={`rotate(${i * 22.5} 100 100)`} />)}
            </g>
          </svg>
          <div className="topin">
            <Link className="brand" href="/markets">
              <svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18" fill="#F6C45D" stroke="#fff" strokeWidth="2" /><path d="M20 31V17M20 17c0-5-4-7-8-7 0 5 4 7 8 7zM20 22c0-5 4-7 8-7 0 5-4 7-8 7z" fill="#13463E" stroke="#13463E" strokeWidth="1.5" /></svg>
              <span><b>{f.lang === 'mr' ? 'शिवार' : 'Shivar'}</b><small>{f.L('Village market board', 'गावचा बाजार फलक')}</small></span>
            </Link>
            <label className="sr" htmlFor="gpsel">{f.t('Village')}</label>
            <select id="gpsel" className="tb" value={village} onChange={(e) => app.setVillage(e.target.value)}>
              {villages.map((v) => <option key={v} value={v}>{f.vn(v)}</option>)}
            </select>
            <button className="tb" onClick={() => app.setLang(f.lang === 'mr' ? 'en' : 'mr')} aria-label={f.t('Language')}>
              <Icon k="lang" /><span>{f.lang === 'mr' ? 'English' : 'मराठी'}</span>
            </button>
            <button className="tb" onClick={() => app.setTheme(dark ? 'light' : 'dark')} aria-label={f.t('Theme')} title={f.t(dark ? 'Light' : 'Dark')}>
              <Icon k={dark ? 'sun' : 'moon'} /><span className="lbl">{f.t(dark ? 'Light' : 'Dark')}</span>
            </button>
            <button className={`tb ${online ? '' : 'off'}`} onClick={() => app.setOffline(online)} aria-pressed={!online}>
              <Icon k={online ? 'wifi' : 'wifioff'} /><span className="lbl">{f.t(online ? 'Online' : 'Offline')}</span>
            </button>
            {me ? (
              <Link className="tb on" href="/account"><span className="av" style={{ background: me.user.color, width: 28, height: 28, fontSize: 11 }}>{me.user.code}</span><span className="lbl">{f.nm(me.user)} · {f.t(ROLES[me.role])}</span></Link>
            ) : (
              <Link className="tb" href="/sign-in"><Icon k="account" /><span className="lbl">{f.t('Sign in')}</span></Link>
            )}
            <Badge />
          </div>
        </header>
        <Ticker />
        <nav className="side" aria-label="Main">
          {nav.map((k) => (
            <Link key={k} href={'/' + k} className={k === route ? 'act' : ''} aria-current={k === route ? 'page' : undefined}>
              <Icon k={k} />{f.t(NAMES[k])}
            </Link>
          ))}
          <div className="clock">
            {f.t('Demo clock')}<b>{f.dig('10:00')} IST</b>{f.dl('2026-12-15')} {f.dig(2026)}
          </div>
          <button className="btn alt sm" style={{ margin: '14px 6px', width: 'calc(100% - 12px)' }} onClick={app.reset}><Icon k="reset" />{f.t('Reset demo')}</button>
        </nav>
        <main id="main" tabIndex={-1} key={route + f.lang}>
          {!online && <div className="banner warn" role="status"><Icon k="wifioff" size={20} />{f.t('Offline, showing saved data')} · {f.L('Quotes and sales need a connection.', 'दर व विक्रीसाठी कनेक्शन लागते.')}</div>}
          {children}
        </main>
      </div>
      <nav className="bnav" aria-label="Quick">
        {bn.map((k) => (
          <Link key={k} href={'/' + k} className={k === route ? 'act' : ''}><Icon k={k} />{f.t(k === 'markets' ? 'Prices' : NAMES[k])}</Link>
        ))}
      </nav>
      <div className="sr" id="live" aria-live="polite" />
      <Fx />
    </>
  );
}
