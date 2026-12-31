import { QuickXorHash } from './quickxorhash.js'
import { KEY } from './config.js'
const API = 'https://ukfzrnipjgmzgiricucu.supabase.co', PIECE = 10485760
const $ = (id) => document.getElementById(id)
if (top !== self) { document.body.replaceChildren(); throw new Error('Not allowed inside another site') }
let token = sessionStorage.getItem('t'), renew = sessionStorage.getItem('r'), renewing = null, paused = false, wake = null
const say = (t, bad) => { $('msg').textContent = t; $('msg').className = bad ? 'bad' : '' }
const mb = (n) => n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(1) + ' MB'

function show() { $('in').hidden = !!token; $('app').hidden = $('out').hidden = !token }
function keep(d) { token = d.access_token; renew = d.refresh_token; sessionStorage.setItem('t', token); sessionStorage.setItem('r', renew) }
const auth = (path, body, extra = {}) => fetch(API + '/auth/v1/' + path, { method: 'POST', headers: { apikey: KEY, 'content-type': 'application/json', ...extra }, body: JSON.stringify(body) })
// A login lasts an hour; a big upload can take longer. Renew it when under 5 minutes are left.
async function fresh() {
  const left = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp - Date.now() / 1000
  if (left > 300 || !renew) return
  renewing ??= auth('token?grant_type=refresh_token', { refresh_token: renew }).then(async (r) => { if (r.ok) keep(await r.json()) }).catch(() => {}).finally(() => { renewing = null })
  await renewing
}
function signOut(t) { token = renew = null; sessionStorage.clear(); $('list').replaceChildren(); show(); if (t) say(t, true) }
async function call(action, body = {}) {
  await fresh()
  const r = await fetch(API + '/functions/v1/storage', { method: 'POST', headers: { apikey: KEY, authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: JSON.stringify({ action, ...body }) })
  const d = await r.json().catch(() => ({}))
  if (r.status === 401) signOut()
  if (!r.ok) throw new Error(d.error?.message || 'The server did not answer (' + r.status + ').')
  return d
}
async function list() {
  await fresh()
  const r = await fetch(API + '/rest/v1/phase0_files?select=id,name,size_bytes,state,created_at&state=neq.removed&order=created_at.desc&limit=25', { headers: { apikey: KEY, authorization: 'Bearer ' + token } })
  if (r.status === 401) return signOut('Please sign in again.')
  if (!r.ok) return say('Could not load the list.', true)
  $('list').replaceChildren(...(await r.json()).map((f) => {
    const tr = document.createElement('tr')
    for (const v of [f.name, mb(f.size_bytes), f.state, new Date(f.created_at).toLocaleString('en-GB', { timeZone: 'Africa/Cairo' })]) tr.insertCell().textContent = v
    const td = tr.insertCell(), add = (t, fn) => { const b = document.createElement('button'); b.textContent = t; b.onclick = () => run(b, () => fn(f)); td.append(b) }
    if (f.state === 'ready') { add('Download', download); add('Verify', verify) }
    add('Delete', async (x) => { if (!confirm('Delete ' + x.name + '?')) return; await call('remove', { id: x.id }); say('Deleted.'); await list() })
    return tr
  }))
}
async function run(b, fn) { b.disabled = true; try { await fn() } catch (e) { say(e.message, true) } finally { b.disabled = false } }
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const resumed = () => paused ? new Promise((r) => { wake = r }) : null

async function upload() {
  const f = $('file').files[0]; if (!f) throw new Error('Choose a file first.')
  say('Starting…'); const t = Date.now(), s = await call('begin', { name: f.name, size: f.size })
  const hash = new QuickXorHash(); let at = 0, hashed = 0, tries = 0
  $('bar').value = 0; $('pct').textContent = '0%'; $('job').hidden = false; paused = false; $('pause').textContent = 'Pause'
  try {
    while (at < f.size) {
      await resumed()
      const end = Math.min(at + PIECE, f.size), buf = new Uint8Array(await f.slice(at, end).arrayBuffer())
      if (at === hashed) { hash.update(buf); hashed = end }
      let r = null
      try { r = await fetch(s.uploadUrl, { method: 'PUT', headers: { 'Content-Range': `bytes ${at}-${end - 1}/${f.size}` }, body: buf }) } catch { /* connection lost: handled below */ }
      if (r?.ok) { at = end; tries = 0 }
      else {
        if (r?.status === 404) throw new Error('The upload expired. Start it again.')
        if (++tries > 5) { paused = true; $('pause').textContent = 'Resume'; say('Connection lost. Press Resume to continue.', true); await resumed(); tries = 0; say('Continuing…') } else { say('Connection problem, trying again…', true); await wait(1000 * 2 ** (tries - 1)) }
        const q = await fetch(s.uploadUrl).catch(() => null)
        if (q?.status === 404) throw new Error('The upload expired. Start it again.')
        if (q?.ok) { const next = (await q.json()).nextExpectedRanges?.[0]; if (next) at = Math.min(Number(next.split('-')[0]), hashed) }
      }
      $('bar').value = at / f.size; $('pct').textContent = Math.floor(100 * at / f.size) + '%'
      if (r?.ok) say('Uploading…')
    }
    say('Checking…'); await call('complete', { id: s.id, hash: hash.digest() })
    say(`Uploaded and checked: ${f.name}, ${mb(f.size)} in ${((Date.now() - t) / 1000).toFixed(1)} s.`)
  } finally { $('job').hidden = true; if (token) await list() }
}
async function download(f) {
  const l = await call('link', { id: f.id }), r = await fetch(l.url); if (!r.ok) throw new Error('Download failed (' + r.status + ').')
  const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = l.name; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000); say('Downloaded ' + l.name + '.')
}
async function verify(f) {
  say('Reading the file back…'); const t = Date.now(), l = await call('link', { id: f.id }), r = await fetch(l.url)
  if (!r.ok) throw new Error('Read failed (' + r.status + ').')
  const h = new QuickXorHash(), rd = r.body.getReader(); for (;;) { const { done, value } = await rd.read(); if (done) break; h.update(value) }
  if (h.n !== f.size_bytes || h.digest() !== l.hash) throw new Error('NOT identical: ' + f.name)
  say(`Identical: ${f.name}, ${mb(h.n)} read in ${((Date.now() - t) / 1000).toFixed(1)} s.`)
}
$('in').onsubmit = async (e) => {
  e.preventDefault(); say('')
  const r = await auth('token?grant_type=password', { email: $('email').value, password: $('pass').value }).catch(() => null)
  $('pass').value = ''; const d = await r?.json().catch(() => ({}))
  if (!r?.ok) return say('Sign-in failed. Check the email and password.', true)
  keep(d); show(); await list()
}
$('out').onclick = async () => { const t = token; signOut(); say('Signed out.'); await auth('logout?scope=local', {}, { authorization: 'Bearer ' + t }).catch(() => {}) }
$('up').onclick = (e) => run(e.target, upload)
$('health').onclick = (e) => run(e.target, async () => { const h = await call('health'); say(h.ok ? 'Storage works.' + (h.free ? ' Free: ' + (h.free / 1099511627776).toFixed(2) + ' TB.' : '') : 'Storage does not answer.', !h.ok) })
$('pause').onclick = () => { paused = !paused; $('pause').textContent = paused ? 'Resume' : 'Pause'; if (!paused && wake) { wake(); wake = null } }
show(); if (token) list()
