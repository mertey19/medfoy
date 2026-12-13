import '@fontsource-variable/dm-sans'
import './style.css'
import './study.css'
import type { ReactNode } from 'react'
export const metadata = {
  title: 'MedFöy · Çalışma alanı',
  description: 'Ders notlarında ara, kaynağı sayfasında gör.',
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
