import type { Metadata, Viewport } from 'next';
import { Noto_Sans, Noto_Sans_Devanagari, Unbounded } from 'next/font/google';
import { Shell } from '@/components/Shell';
import { AppProvider } from '@/lib/store';
import './globals.css';

const unbounded = Unbounded({ subsets: ['latin'], weight: ['700', '900'], variable: '--font-unbounded', display: 'swap' });
const noto = Noto_Sans({ subsets: ['latin'], variable: '--font-noto', display: 'swap' });
const deva = Noto_Sans_Devanagari({ subsets: ['devanagari'], variable: '--font-deva', display: 'swap' });

export const metadata: Metadata = {
  title: 'Shivar · शिवार — village market board',
  description: 'Bilingual village market dashboard and portal (BRD A-09b). Demo build with simulated data.',
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#13463E' };

// Apply the saved theme before paint to avoid a flash.
const themeInit = `try{var t=localStorage.getItem('shivar-theme');if(t)document.documentElement.dataset.theme=t;var l=localStorage.getItem('shivar-lang');document.documentElement.lang=l==='en'?'en-IN':'mr-IN'}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="mr-IN" suppressHydrationWarning className={`${unbounded.variable} ${noto.variable} ${deva.variable}`}>
      <head><script dangerouslySetInnerHTML={{ __html: themeInit }} /></head>
      <body>
        <AppProvider>
          <Shell>{children}</Shell>
        </AppProvider>
      </body>
    </html>
  );
}
