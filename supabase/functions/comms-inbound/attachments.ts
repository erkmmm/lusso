// Never persist a provider's expiring URL or expose its credentials to a browser.
export interface IncomingAttachment {
  id: string
  filename: string
  contentType: string
  url: string
  size?: number
  authorization?: string
}

const MAX_BYTES = 20 * 1024 * 1024
const TYPES: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif',
  'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heif',
  'application/pdf': 'pdf',
}

export async function storeAttachments(admin, providerId: string, files: IncomingAttachment[]) {
  const stored = []
  for (const [index, file] of files.entries()) {
    const type = file.contentType.toLowerCase().split(';')[0].trim()
    const name = (file.filename || `Photo ${index + 1}`).replace(/[\x00-\x1f]/g, '').slice(0, 200)
    const base = { filename: name, content_type: type }
    const reason = index >= 20 ? 'Too many attachments (maximum 20 per message).'
      : !TYPES[type] ? 'This file type is not supported.'
      : (file.size ?? 0) > MAX_BYTES ? 'This file is larger than 20 MB.' : null
    if (reason) { stored.push({ ...base, error: reason }); continue }
    const url = new URL(file.url)
    if (url.protocol !== 'https:') throw new Error('Invalid attachment download URL')
    // Only Twilio's API receives Basic auth. Redirects (CDN downloads) never do.
    if (file.authorization && url.hostname !== 'api.twilio.com') throw new Error('Invalid media origin')
    let response = await fetch(url, {
      headers: file.authorization ? { Authorization: file.authorization } : {},
      redirect: file.authorization ? 'manual' : 'follow', signal: AbortSignal.timeout(30000),
    })
    if (file.authorization && response.status >= 300 && response.status < 400) {
      const location = new URL(response.headers.get('location') || '', url)
      if (location.protocol !== 'https:' || !/\.(twiliocdn\.com|amazonaws\.com|cloudfront\.net)$/.test(location.hostname)) {
        throw new Error('Invalid media redirect')
      }
      response = await fetch(location, { signal: AbortSignal.timeout(30000), redirect: 'error' })
    }
    if (!response.ok) throw new Error(`Attachment download failed (${response.status})`)
    if (Number(response.headers.get('content-length')) > MAX_BYTES) {
      await response.body?.cancel()
      stored.push({ ...base, error: 'This file is larger than 20 MB.' }); continue
    }
    const reader = response.body?.getReader()
    if (!reader) throw new Error('Empty attachment response')
    const chunks: Uint8Array[] = []
    let size = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > MAX_BYTES) { await reader.cancel(); break }
      chunks.push(value)
    }
    if (size > MAX_BYTES) { stored.push({ ...base, error: 'This file is larger than 20 MB.' }); continue }
    if (!size) throw new Error('Empty attachment')
    const bytes = new Uint8Array(size)
    let offset = 0
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length }
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${providerId}/${file.id}`))
    const key = Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('')
    const path = `${key.slice(0, 2)}/${key}.${TYPES[type]}`
    const { error } = await admin.storage.from('communication-attachments').upload(path, bytes, { contentType: type, upsert: true })
    if (error) throw new Error('Attachment storage failed')
    stored.push({ ...base, path, size })
  }
  return stored
}

export function twilioAttachments(params: URLSearchParams, account: string, token: string): IncomingAttachment[] {
  const count = Number(params.get('NumMedia') || 0)
  if (!Number.isInteger(count) || count < 0 || count > 20) throw new Error('Invalid media count')
  const sid = params.get('MessageSid') || params.get('SmsSid') || ''
  if (count && (!/^(SM|MM)[a-f0-9]{32}$/i.test(sid) || !/^AC[a-f0-9]{32}$/i.test(account) || !token)) throw new Error('Missing media credentials')
  return Array.from({ length: count }, (_, i) => {
    const url = new URL(params.get(`MediaUrl${i}`) || '')
    const prefix = `/2010-04-01/Accounts/${account}/Messages/${sid}/Media/`
    if (url.origin !== 'https://api.twilio.com' || !url.pathname.startsWith(prefix) || !/^ME[a-f0-9]{32}$/i.test(url.pathname.slice(prefix.length))) throw new Error('Invalid Twilio media URL')
    const type = params.get(`MediaContentType${i}`) || 'application/octet-stream'
    return { id: url.pathname, filename: `Photo ${i + 1}.${TYPES[type] || 'bin'}`, contentType: type, url: url.href,
      authorization: `Basic ${btoa(`${account}:${token}`)}` }
  })
}
