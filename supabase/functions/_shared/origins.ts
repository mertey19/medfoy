// Browsers serialize www.medföy.com.tr as an ASCII host in the Origin header.
export const siteOrigin = 'https://www.xn--medfy-mua.com.tr'

// Keep existing installations and their pending scans usable on the previous host.
export function isScanOrigin(origin: string) {
  return (
    origin === siteOrigin ||
    origin === 'https://medfoy.vercel.app' ||
    origin === 'http://127.0.0.1:3110'
  )
}
