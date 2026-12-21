// ==UserScript==
// @name         qBittorrent Batch Magnet Import
// @namespace    local.qbt.batch
// @version      1.0.2
// @description  Add multiple magnet links to a single category in the qBittorrent WebUI.
// @match        http://*/*
// @match        https://*/*
// @noframes
// @run-at       document-end
// @inject-into  content
// @grant        none
// @updateURL    https://raw.githubusercontent.com/TonyLeung47/qbtutil/main/scripts/qbt-magnet-batch.user.js
// @downloadURL  https://raw.githubusercontent.com/TonyLeung47/qbtutil/main/scripts/qbt-magnet-batch.user.js
// ==/UserScript==
(() => {
  'use strict';
  const toolbar = document.querySelector('a#downloadButton');
  if (!toolbar || !document.querySelector('a#downloadLink') ||
      !document.querySelector('meta[name="application-name"][content="qBittorrent"]')) return;

  function hashKey(xt) {
    const key = xt.toLowerCase();
    if (/^urn:btih:[0-9a-f]{40}$/.test(key) || /^urn:btmh:1220[0-9a-f]{64}$/.test(key)) return key;
    if (!/^urn:btih:[a-z2-7]{32}$/.test(key)) return null;
    const bits = [...key.slice(9)].map(c =>
      'abcdefghijklmnopqrstuvwxyz234567'.indexOf(c).toString(2).padStart(5,'0')).join('');
    return 'urn:btih:' + bits.match(/..../g).map(b => parseInt(b,2).toString(16)).join('');
  }

  function parse(text) {
    const seen = new Set(), urls = [];
    let duplicates = 0, invalid = 0;
    for (const raw of text.match(/magnet:\?[^\s<>"`\u300c-\u300f\u3001\u3002]+/gi) || []) {
      const url = raw.replace(/&amp;/gi, '&').replace(/[),.\]\uff09]+$/, '');
      const keys = new URL(url).searchParams.getAll('xt').map(hashKey).filter(Boolean);
      if (!keys.length) { invalid++; continue; }
      if (keys.some(k => seen.has(k))) { duplicates++; continue; }
      keys.forEach(k => seen.add(k));
      urls.push(url);
    }
    return {urls, duplicates, invalid};
  }

  const host = document.createElement('div');
  const root = host.attachShadow({mode:'open'});
  root.innerHTML = `
    <style>
      dialog{color-scheme:light dark;--accent:light-dark(#135ea5,#91cbff);background:Canvas;color:CanvasText;
        border:1px solid #8886;border-radius:16px;width:min(590px,94vw);max-height:90dvh;
        padding:0;box-shadow:0 18px 70px #0004;font:14px/1.5 system-ui,sans-serif;box-sizing:border-box}
      dialog::backdrop{background:#07192d70}
      main{padding:clamp(14px,4vw,24px);display:grid;gap:12px;grid-template-columns:minmax(0,1fr)}
      header,footer,section{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
      h2{margin:0;font-size:19px}
      textarea,button{font:inherit;color:inherit;background:transparent;border:1px solid #8887;border-radius:8px;padding:8px 12px}
      textarea{resize:vertical;min-height:64px;font-size:14px;overflow-wrap:anywhere}
      button{cursor:pointer}button:disabled{opacity:.55;cursor:default}
      button:enabled:hover,button:focus-visible{background:#4899ed20;border-color:var(--accent)}
      #list{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(210px,100%),1fr));gap:8px;max-height:34dvh;overflow:auto}
      #list button{text-align:left;overflow-wrap:anywhere;padding:12px}
      b,#count{color:var(--accent)}small{display:block;opacity:.8;margin-top:3px}
      #status:empty{display:none}#status{overflow-wrap:anywhere}
      footer{border-top:1px solid #8885;padding-top:14px}
    </style>
    <dialog aria-labelledby="heading"><main>
      <header><h2 id="heading">Add magnet links</h2><button id="close" aria-label="Close">×</button></header>
      <textarea rows="4" autofocus aria-label="Magnet links" placeholder="Paste magnet links here, one per line"></textarea>
      <section><span id="count"></span><label><input type="checkbox" checked> Start immediately</label></section>
      <strong>Select a category to add all links</strong>
      <div id="list"></div>
      <div id="status" role="status"></div>
      <footer><button id="original">Open standard dialog</button><button id="cancel">Cancel</button></footer>
    </main></dialog>`;
  document.body.append(host);
  const $ = selector => root.querySelector(selector);
  const dialog = $('dialog'), field = $('textarea'), list = $('#list'), status = $('#status');
  let busy = false, bypass = false, request;
  const api = (method, options) => fetch(new URL('api/v2/torrents/' + method, location.href),
    {cache:'no-store', mode:'same-origin', ...options});

  function update() {
    const {urls, duplicates, invalid} = parse(field.value);
    $('#count').textContent = [urls.length+' ready', duplicates && duplicates+' duplicate'+(duplicates===1?'':'s'),
      invalid && invalid+' invalid'].filter(Boolean).join(' · ');
    for (const button of list.children) button.disabled = busy || !urls.length;
  }
  field.oninput = update;
  async function open(value = '') {
    if (dialog.open) return;
    field.value = value;
    list.replaceChildren();
    update();
    dialog.showModal();
    status.textContent = 'Loading categories...';
    request = new AbortController();
    const {signal} = request;
    try {
      const res = await api('categories', {signal});
      if (!res.ok) throw Error();
      const categories = Object.values(await res.json()).sort((a,b) => a.name.localeCompare(b.name,undefined,{numeric:true}));
      if (signal.aborted) return;
      status.textContent = categories.length ? '' : 'Create a category in the WebUI first.';
      for (const {name, savePath} of categories) {
        const button = document.createElement('button');
        const title = document.createElement('b'), path = document.createElement('small');
        title.textContent = name;
        path.textContent = savePath || 'Managed by qBittorrent';
        button.append(title,path);
        button.onclick = () => submit(name);
        list.append(button);
      }
      update();
    } catch {
      if (!signal.aborted) status.textContent = 'Could not load categories. Check your session and reopen this dialog.';
    }
  }

  async function submit(category) {
    const {urls} = parse(field.value);
    if (busy || !urls.length) return;
    busy = true;
    const body = new FormData();
    body.set('urls',urls.join('\n'));
    body.set('category',category);
    body.set('autoTMM','true');
    body.set('stopped',String(!$('input').checked));
    const controls = root.querySelectorAll('button,input,textarea');
    controls.forEach(el => el.disabled = true);
    status.textContent = 'Adding to '+category+'...';
    try {
      const res = await api('add',{method:'POST',body, signal:AbortSignal.timeout(60000)});
      if (!res.ok) {
        status.textContent = res.status === 409 ? 'No links added. Check for existing torrents or invalid links.'
          : 'Request failed (HTTP '+res.status+'). Check your session and torrent list.';
        return;
      }
      const result = await res.json();
      if (result.success_count === urls.length && !result.failure_count && !result.pending_count) {
        dialog.close();
        return;
      }
      status.textContent = `Added ${result.success_count ?? '?'}, failed ${result.failure_count ?? '?'}, pending ${result.pending_count ?? '?'}. All links are still in the input. Check your torrents before retrying.`;
    } catch {
      status.textContent = 'Could not confirm the result. Check your torrents before retrying.';
    } finally {
      busy = false;
      controls.forEach(el => el.disabled = false);
      update();
    }
  }

  dialog.oncancel = e => { if (busy) e.preventDefault(); };
  dialog.onclose = () => { if (dialog.open) return; request?.abort(); field.value = ''; };
  $('#cancel').onclick = $('#close').onclick = () => dialog.close();
  $('#original').onclick = () => {
    dialog.close();
    bypass = true;
    try { toolbar.click(); } finally { bypass = false; }
  };
  document.addEventListener('click', e => {
    if (bypass || !e.target.closest?.('#downloadButton,#downloadLink')) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    open();
  },true);
  document.addEventListener('paste', e => {
    if (dialog.open || e.defaultPrevented || e.target.isContentEditable ||
        e.target.closest?.('input,textarea,select,[role=textbox]')) return;
    const value = e.clipboardData?.getData('text/plain') || '';
    const {urls} = parse(value);
    if (!urls.length) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    open(value);
  },true);
})();
