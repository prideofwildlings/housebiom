/* Jeem account saving.
   Your logs live in your account, so every device you sign in on shows the same journal.
   You can add and remove; everyone else who opens the site only looks.
   - On GitHub Pages: Supabase, with an email sign-in link.
   - Inside Claude: the Claude account's storage.
   - With neither: this browser's storage, as before. */
(() => {
const SUPABASE_URL = 'https://xjyjijhfoiyazhbuqanr.supabase.co';
const SUPABASE_KEY = 'sb_publishable_WWWTmDY15czEpXKJxsYldw_75NSWJBN'; // public by design; Supabase's row rules decide who may write
const LIB = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js';
const onClaude = !!(window.claude && window.claude.use);

/* ---- Supabase client, shared by every page ---- */
let cloudP = null;
function cloud() {
  if (onClaude) return Promise.resolve(null);
  return cloudP || (cloudP = new Promise(res => {
    const go = () => { try { res(window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {auth: {persistSession: true, detectSessionInUrl: true, autoRefreshToken: true}})); } catch (e) { res(null); } };
    if (window.supabase) return go();
    const s = document.createElement('script'); s.src = LIB; s.onload = go; s.onerror = () => res(null);
    document.head.appendChild(s);
  }));
}
async function session(sb) { try { const {data} = await sb.auth.getSession(); return data.session; } catch (e) { return null; } }

/* ---- small sign-in control, bottom-left on every page ---- */
const css = `.hb-auth{position:fixed;left:12px;bottom:12px;z-index:40;font:12px/1.3 Silkscreen,monospace;color:#fff3dc}
.hb-auth button,.hb-auth input{font:inherit;color:#fff3dc;background:#2a0a12;border:3px solid #fff3dc;box-shadow:2px 2px 0 #120306;padding:5px 8px;cursor:pointer}
.hb-auth input{cursor:text;width:min(220px,60vw);background:#1c0d0c}
.hb-auth button:focus-visible,.hb-auth input:focus-visible{outline:3px solid #8ff0c8;outline-offset:2px}
.hb-auth form{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.hb-auth p{background:#2a0a12;border:3px solid #fff3dc;padding:5px 8px;margin:0;max-width:min(320px,80vw)}
.visitor .viewtag{pointer-events:none}`;
async function authUI() {
  if (onClaude) return;
  const sb = await cloud(); if (!sb) return;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  const box = document.createElement('div'); box.className = 'hb-auth'; document.body.appendChild(box);
  const signedOut = () => {
    box.innerHTML = '<button type="button">Sign in</button>';
    box.firstChild.onclick = () => {
      box.innerHTML = '<form><input type="email" required placeholder="your email" aria-label="Email" autocomplete="email"><button type="submit">Send link</button><button type="button" aria-label="Cancel">x</button></form>';
      const f = box.querySelector('form'), inp = f.querySelector('input');
      f.querySelector('[aria-label=Cancel]').onclick = signedOut;
      inp.focus();
      f.onsubmit = async e => {
        e.preventDefault();
        const b = f.querySelector('[type=submit]'); b.disabled = true; b.textContent = 'Sending...';
        const {error} = await sb.auth.signInWithOtp({email: inp.value.trim(), options: {emailRedirectTo: location.origin + location.pathname, shouldCreateUser: true}});
        box.innerHTML = '<p></p>';
        box.firstChild.textContent = error ? 'Could not send: ' + error.message : 'Check your email and tap the link. It brings you right back here, signed in.';
        setTimeout(signedOut, error ? 6000 : 15000);
      };
    };
  };
  const signedIn = () => {
    box.innerHTML = '<button type="button" title="Signed in. Tap to sign out.">Signed in · out</button>';
    box.firstChild.onclick = async () => { await sb.auth.signOut(); location.reload(); };
  };
  (await session(sb)) ? signedIn() : signedOut();
  sb.auth.onAuthStateChange((ev, s) => { if (ev === 'SIGNED_IN' || ev === 'SIGNED_OUT') s ? signedIn() : signedOut(); });
}
if (document.body) authUI(); else addEventListener('DOMContentLoaded', authUI);

/* ---- one log, kept in sync ---- */
window.HBSync = function ({path, key, empty, clean, apply, onMode}) {
  const readLocal = () => { try { return clean(JSON.parse(localStorage.getItem(key) || 'null')); } catch (e) { return null; } };
  const writeLocal = v => { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) {} };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  let mode = 'local', latest = readLocal() || empty(), push = null, busy = false, pending = null;
  function setMode(m) { mode = m; document.documentElement.classList.toggle('visitor', m === 'visitor'); onMode && onMode(m); }
  function show(v) { if (!same(v, latest)) { latest = v; apply(v); } }
  async function flush() {
    if (busy || !pending || !push) return;
    busy = true; const v = pending; pending = null;
    const r = await push(v).catch(e => ({denied: false}));
    if (r && r.denied) { pending = null; setMode('visitor'); }
    busy = false;
    if (pending) flush();
  }

  if (onClaude) (async () => {
    const use = window.claude.use;
    const [db, user] = await Promise.all([use('db'), use('user')]);
    if (!db) return;
    let owner = true;
    if (user) { try { if ((await user.isOwner()) === false) owner = false; } catch (e) {} }
    const ref = db.doc(path);
    if (!owner) { setMode('visitor'); show(empty()); } else setMode('owner');
    push = v => ref.set({v, t: Date.now()}).then(() => ({}), e => ({denied: e && e.code === 'invalid_argument'}));
    let migrated = false;
    ref.onSnapshot(snap => {
      if (snap.metadata.hasPendingWrites) return;
      const v = snap.exists ? clean((snap.data() || {}).v) : null;
      if (v) { show(v); if (mode === 'owner') writeLocal(v); }
      else if (!snap.metadata.fromCache && mode === 'owner' && !migrated) { migrated = true; if (!same(latest, empty())) { pending = latest; flush(); } }
    }, () => {});
  })();
  else (async () => {
    const sb = await cloud(); if (!sb) return;
    const name = path.split('/').pop();
    const me = await session(sb);
    if (!me) setMode('visitor'); else setMode('owner');
    const pull = async () => {
      const {data, error} = await sb.from('logs').select('data').eq('name', name).maybeSingle();
      if (error) return undefined;
      return data ? clean(data.data) : null;
    };
    push = async v => {
      const {error} = await sb.from('logs').upsert({name, data: v, updated_at: new Date().toISOString()});
      return {denied: !!error && (error.code === '42501' || /row-level security|permission/i.test(error.message || ''))};
    };
    const v = await pull();
    if (v) { show(v); if (mode === 'owner') writeLocal(v); }
    else if (v === null) {
      if (mode === 'owner' && !same(latest, empty())) { pending = latest; flush(); } // first sign-in: move this device's log up
      else if (mode === 'visitor') show(empty());
    } else if (mode === 'visitor') show(empty());
    // pick up changes made on another device when you come back to this tab
    addEventListener('visibilitychange', async () => {
      if (document.visibilityState !== 'visible' || busy || pending) return;
      const nv = await pull(); if (nv) { show(nv); if (mode === 'owner') writeLocal(nv); }
    });
  })();

  return {
    initial: latest,
    get mode() { return mode; },
    save(v) {
      if (mode === 'visitor') return;
      latest = JSON.parse(JSON.stringify(v));
      writeLocal(latest);
      if (push) { pending = latest; flush(); }
    }
  };
};
})();
