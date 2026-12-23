import type { Metadata, Viewport } from 'next';
import { Providers } from '@/components/providers';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'ReadLoop - Read more. Remember more.',
    template: '%s · ReadLoop',
  },
  description:
    'Keep a shelf of books, save notes, turn a note into a five-slide concept lesson with AI, and review it on Day 1, 7 and 30.',
  applicationName: 'ReadLoop',
};

export const viewport: Viewport = {
  themeColor: '#0B0B0C',
  colorScheme: 'dark',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-background font-sans text-foreground">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
