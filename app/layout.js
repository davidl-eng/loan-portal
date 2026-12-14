import './globals.css';
import { COMPANY } from '@/lib/config';

export const metadata = { title: COMPANY + ' · Client Portal', robots: { index: false, follow: false } };

export default function RootLayout({ children }) {
  return <html lang="en"><body>{children}</body></html>;
}
