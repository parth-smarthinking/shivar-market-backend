'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ApiFail, ERR, api, setCsrf } from './api';
import { makeFmt, type Fmt, type Lang } from './fmt';

export interface Me {
  user: { code: string; nameEn: string; nameMr: string; phoneMasked: string; color: string };
  role: 'farmer' | 'buyer' | 'gp' | 'admin';
  village: string;
  csrf: string;
  grants: { role: string; village: string }[];
}
export interface Draft { id: string; key: string; product: string; day: string; quantity: string; unit: string; ask: string; notes: string; savedAt: number }
type Theme = 'light' | 'dark' | 'system';

interface Ctx {
  f: Fmt; lang: Lang; setLang: (l: Lang) => void;
  theme: Theme; setTheme: (t: Theme) => void; dark: boolean;
  me: Me | null; ready: boolean; setMe: (m: Me | null) => void; signOut: () => Promise<void>;
  village: string; setVillage: (v: string) => Promise<void>;
  online: boolean; setOffline: (off: boolean) => void;
  personal: boolean; setPersonal: (p: boolean) => void;
  drafts: Draft[]; saveDraft: (d: Draft) => void; dropDraft: (id: string) => void;
  toast: (msg: string, kind?: 'ok' | 'err') => void;
  fail: (e: unknown) => string;
  tick: number; bump: () => void;
  reset: () => Promise<void>;
  celebrate: (kind: 'sack' | 'coin') => void; fx: { kind: string; n: number } | null;
}
const C = createContext<Ctx | null>(null);
export const useApp = () => useContext(C)!;

const DRAFT_TTL = 48 * 3600 * 1000;

export function AppProvider({ children }: { children: ReactNode }) {
  const [lang, setLangS] = useState<Lang>('mr');
  const [theme, setThemeS] = useState<Theme>('system');
  const [sysDark, setSysDark] = useState(false);
  const [me, setMeS] = useState<Me | null>(null);
  const [ready, setReady] = useState(false);
  const [pubVillage, setPubVillage] = useState('PIM');
  const [simOffline, setSimOffline] = useState(false);
  const [netOnline, setNetOnline] = useState(true);
  const [personal, setPersonalS] = useState(false);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [toasts, setToasts] = useState<{ id: number; msg: string; kind: string }[]>([]);
  const [tick, setTick] = useState(0);
  const [fx, setFx] = useState<{ kind: string; n: number } | null>(null);
  const f = useMemo(() => makeFmt(lang), [lang]);

  useEffect(() => {
    try {
      const l = localStorage.getItem('shivar-lang') as Lang | null;
      if (l === 'en' || l === 'mr') setLangS(l);
      const t = localStorage.getItem('shivar-theme') as Theme | null;
      if (t) setThemeS(t);
      const v = localStorage.getItem('shivar-village');
      if (v) setPubVillage(v);
    } catch {}
    const mq = matchMedia('(prefers-color-scheme: dark)');
    setSysDark(mq.matches);
    const on = () => setSysDark(mq.matches);
    mq.addEventListener('change', on);
    const net = () => setNetOnline(navigator.onLine);
    net();
    addEventListener('online', net); addEventListener('offline', net);
    api<{ data: Me }>('/me').then((r) => { setCsrf(r.data.csrf); setMeS(r.data); }).catch(() => {}).finally(() => setReady(true));
    return () => { mq.removeEventListener('change', on); removeEventListener('online', net); removeEventListener('offline', net); };
  }, []);

  useEffect(() => { document.documentElement.lang = lang === 'mr' ? 'mr-IN' : 'en-IN'; }, [lang]);
  useEffect(() => {
    if (theme === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
  }, [theme]);

  // device-scoped drafts: persistent only on an opted-in personal device (BRD OFF-01)
  const draftKey = me ? `shivar-drafts:${me.user.code}` : null;
  useEffect(() => {
    if (!draftKey) { setDrafts([]); return; }
    try {
      const p = localStorage.getItem(draftKey + ':personal') === '1';
      setPersonalS(p);
      if (p) {
        const raw = JSON.parse(localStorage.getItem(draftKey) ?? '[]') as Draft[];
        setDrafts(raw.filter((d) => Date.now() - d.savedAt < DRAFT_TTL));
      }
    } catch {}
  }, [draftKey]);
  const persist = useCallback((list: Draft[]) => {
    setDrafts(list);
    if (draftKey && personal) localStorage.setItem(draftKey, JSON.stringify(list));
  }, [draftKey, personal]);

  const toastId = useRef(0);
  const toast = useCallback((msg: string, kind = 'ok') => {
    const id = ++toastId.current;
    setToasts((t) => [...t.slice(-2), { id, msg, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
    const live = document.getElementById('live');
    if (live) live.textContent = msg;
  }, []);
  const fail = useCallback((e: unknown) => {
    const code = e instanceof ApiFail ? e.code : 'NETWORK';
    const pair = ERR[code];
    let msg = pair ? (lang === 'mr' ? pair[1] : pair[0]) : `${lang === 'mr' ? 'त्रुटी' : 'Error'}: ${code}`;
    if (e instanceof ApiFail && e.info.availableQ) msg += ` (${f.q(e.info.availableQ as string)})`;
    toast(msg, 'err');
    return msg;
  }, [lang, toast, f]);

  const setMe = useCallback((m: Me | null) => { if (m) setCsrf(m.csrf); setMeS(m); setTick((x) => x + 1); }, []);
  const village = me ? me.village : pubVillage;

  const value: Ctx = {
    f, lang, theme, me, ready, village, tick, drafts, personal, fx, toast, fail,
    dark: theme === 'dark' || (theme === 'system' && sysDark),
    online: netOnline && !simOffline,
    setLang: (l) => { setLangS(l); localStorage.setItem('shivar-lang', l); },
    setTheme: (t) => { setThemeS(t); if (t === 'system') localStorage.removeItem('shivar-theme'); else localStorage.setItem('shivar-theme', t); },
    setMe,
    signOut: async () => {
      try { await api('/auth/logout', { method: 'POST' }); } catch {}
      if (draftKey && !personal) localStorage.removeItem(draftKey);
      setDrafts([]); setMeS(null); setTick((x) => x + 1);
    },
    setVillage: async (v) => {
      if (me) {
        try { const r = await api<{ data: Me }>('/me', { method: 'PATCH', body: { village: v } }); setMe(r.data); }
        catch (e) { fail(e); }
      } else { setPubVillage(v); localStorage.setItem('shivar-village', v); setTick((x) => x + 1); }
    },
    setOffline: (off) => { setSimOffline(off); if (!off) setTick((x) => x + 1); },
    setPersonal: (p) => {
      setPersonalS(p);
      if (!draftKey) return;
      if (p) { localStorage.setItem(draftKey + ':personal', '1'); localStorage.setItem(draftKey, JSON.stringify(drafts)); }
      else { localStorage.removeItem(draftKey + ':personal'); localStorage.removeItem(draftKey); }
    },
    saveDraft: (d) => persist([...drafts.filter((x) => x.id !== d.id), d]),
    dropDraft: (id) => persist(drafts.filter((x) => x.id !== id)),
    bump: () => setTick((x) => x + 1),
    reset: async () => {
      await fetch('/api/v1/demo/reset', { method: 'POST' });
      Object.keys(localStorage).filter((k) => k.startsWith('shivar-drafts') || k.startsWith('shivar-cache')).forEach((k) => localStorage.removeItem(k));
      setDrafts([]); setMeS(null); setSimOffline(false); setTick((x) => x + 1);
      toast(lang === 'mr' ? 'डेमो रीसेट झाला. घड्याळ १०:०० IST.' : 'Demo reset. Clock is back to 10:00 IST.');
    },
    celebrate: (kind) => setFx({ kind, n: Date.now() }),
  };
  return (
    <C.Provider value={value}>
      {children}
      <div className="toasts" role="status">
        {toasts.map((t) => <div key={t.id} className={`toast ${t.kind}`}>{t.msg}</div>)}
      </div>
    </C.Provider>
  );
}

/** Fetch with a public offline cache. Private responses are never cached (BRD OFF-01). */
export function useData<T = any>(path: string | null, opts: { cache?: boolean } = {}) {
  const { tick, online } = useApp();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiFail | null>(null);
  const [loading, setLoading] = useState(false);
  const [stale, setStale] = useState(false);
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!path) { setData(null); return; }
    let live = true;
    const key = 'shivar-cache:' + path;
    if (!online) {
      const c = opts.cache ? localStorage.getItem(key) : null;
      if (c) { setData(JSON.parse(c)); setStale(true); setError(null); }
      else { setError(new ApiFail(0, 'NETWORK')); }
      return;
    }
    setLoading(true);
    api<T>(path)
      .then((r) => {
        if (!live) return;
        setData(r); setError(null); setStale(false);
        if (opts.cache) try { localStorage.setItem(key, JSON.stringify(r)); } catch {}
      })
      .catch((e) => { if (live) setError(e); })
      .finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [path, tick, n, online]); // eslint-disable-line react-hooks/exhaustive-deps
  return { data, error, loading, stale, reload: () => setN((x) => x + 1), setData };
}
