import '@fontsource-variable/dm-sans'
import './style.css'
import './study.css'
import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { siteOrigin } from '@/supabase/functions/_shared/origins'

const shareTitle = 'MedFöy · Tıp öğrencileri için ders notlarında arama'
const description =
  'Bir şıkkı yaz veya fotoğrafını ekle. İlgili satırı kendi PDF’inde bul, işaretli sayfayı aç ve tekrar yap.'
const cover = {
  url: '/medfoy-linkedin.png',
  type: 'image/png',
  width: 1200,
  height: 627,
  alt: 'MedFöy logosu, kitaplar, stetoskop ve “Bu şık hangi sayfadaydı?” başlığı.',
}

export const metadata: Metadata = {
  metadataBase: new URL(siteOrigin),
  title: 'MedFöy · Çalışma alanı',
  description,
  alternates: { canonical: '/' },
  openGraph: {
    type: 'website',
    locale: 'tr_TR',
    siteName: 'MedFöy',
    url: '/',
    title: shareTitle,
    description,
    images: [cover],
  },
  twitter: { card: 'summary_large_image', title: shareTitle, description, images: [cover] },
}
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="tr" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{if(localStorage.getItem('medfoy-theme')==='night')document.documentElement.dataset.theme='night'}catch{}",
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  )
}
