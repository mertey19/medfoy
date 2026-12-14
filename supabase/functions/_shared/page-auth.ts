const encode = (text: string) => new TextEncoder().encode(text)
export const credential: string | undefined =
  JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}').default ||
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
async function pageKey() {
  if (!credential) throw Error('credential')
  return crypto.subtle.importKey(
    'raw',
    encode('medfoy-page-v1:' + credential),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  )
}
async function challenge(at: string, body: Uint8Array<ArrayBuffer>) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', body))
  return encode(at + '.' + btoa(String.fromCharCode(...digest)))
}
export async function signPage(body: Uint8Array<ArrayBuffer>) {
  const at = String(Date.now())
  const signature = await crypto.subtle.sign('HMAC', await pageKey(), await challenge(at, body))
  return at + '.' + btoa(String.fromCharCode(...new Uint8Array(signature)))
}
export async function verifyPage(auth: string, body: Uint8Array<ArrayBuffer>) {
  if (!/^\d{13}\.[\w+/]{43}=$/.test(auth)) return false
  const [at, mac] = auth.split('.')
  if (Math.abs(Date.now() - Number(at)) > 60_000) return false
  return crypto.subtle.verify(
    'HMAC',
    await pageKey(),
    Uint8Array.from(atob(mac), (s) => s.charCodeAt(0)),
    await challenge(at, body),
  )
}
