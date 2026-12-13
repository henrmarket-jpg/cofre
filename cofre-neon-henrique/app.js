/* Cofre de Comprovantes — núcleo compartilhado pelos dois apps.
   Tudo fica salvo no próprio celular (IndexedDB). Sincronização opcional com o Google Drive. */
'use strict';

const SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbzPtoH8tpysDEmRybTfvgzvPqQQyVVchMv5knBv_QMYIG5oBDCxtqug_StPSxImuYL7/exec';
const PROFILES = {
  Henrique: { id: 'henrique', owner: 'Henrique', name: 'Cofre Neon', db: 'cofre-henrique', theme: 'neon', folder: 'cofre-neon-henrique', color: '#04070a' },
  Paula: { id: 'paula', owner: 'Paula', name: 'Cofrinho Sakura', db: 'cofre-paula', theme: 'sakura', folder: 'cofrinho-sakura-paula', color: '#ffe4ee' },
};
let CFG = { ...window.APP_CONFIG };
const SESSION = { user: null };
const gset = (k, v) => { const key = 'cofre:' + k; if (v === undefined) return localStorage.getItem(key); if (v === null) localStorage.removeItem(key); else localStorage.setItem(key, v); };
const LIMITE_IR_MES = 500000;      // R$ 5.000,00 em centavos (isenção mensal do IR, rendimentos tributáveis)
const LIMITE_NANO_ANO = 5500000;   // R$ 55.000,00 em centavos (teto do nanoempreendedor em 2027)

/* ---------- Regras: de onde veio o dinheiro → natureza fiscal ---------- */
const NATUREZAS = {
  trib:      { label: 'Renda tributável', short: 'Tributável' },
  isento:    { label: 'Isento de IR', short: 'Isento' },
  reembolso: { label: 'Reembolso / racha', short: 'Reembolso' },
  naoRenda:  { label: 'Não é renda', short: 'Não é renda' },
  revisar:   { label: 'Revisar com contador', short: 'Revisar' },
  gasto:     { label: 'Gasto', short: 'Gasto' },
};

const ORIGENS = [
  { k: 'salario',   label: 'Salário', nat: 'trib', hint: 'Renda tributável. O imposto, se houver, já sai no contracheque.' },
  { k: 'reforco',   label: 'Aluno do reforço', nat: 'trib', nano: true, hint: 'Renda tributável. Conta no limite de R$ 5 mil/mês do IR e no teto anual do nanoempreendedor.' },
  { k: 'bico',      label: 'Bico ou serviço que fiz', nat: 'trib', hint: 'Renda tributável (entra no carnê-leão se veio de pessoa física).' },
  { k: 'negocio',   label: 'Venda do meu negócio', nat: 'trib', hint: 'Renda de atividade própria. Guarde o comprovante e o que foi vendido.' },
  { k: 'pensao',    label: 'Pensão alimentícia', nat: 'isento', hint: 'Isenta de IR quando há decisão judicial ou acordo formal. Guarde o documento na aba Documentos.' },
  { k: 'racha',     label: 'Racha / vaquinha', nat: 'reembolso', hint: 'Não é renda: é dinheiro para pagar algo do grupo. Ligue a um evento e guarde as notas do que foi comprado.' },
  { k: 'reembolso', label: 'Reembolso de algo que paguei', nat: 'reembolso', hint: 'Não é renda. Guarde o comprovante do gasto original.' },
  { k: 'transfer',  label: 'Transferência entre nós dois', nat: 'naoRenda', hint: 'Não é renda e não conta duas vezes.' },
  { k: 'emprestimo',label: 'Empréstimo que recebi', nat: 'naoRenda', hint: 'Não é renda, mas precisa de prova (contrato, conversa salva, comprovantes de devolução).' },
  { k: 'usado',     label: 'Venda de algo usado', nat: 'isento', hint: 'Normalmente sem imposto. Guarde o comprovante e descreva o que foi vendido.' },
  { k: 'presente',  label: 'Presente / ajuda da família', nat: 'isento', hint: 'Sem Imposto de Renda. Valores altos podem ter imposto estadual (ITCMD): confira com contador.' },
  { k: 'premio',    label: 'Prêmio ou sorteio', nat: 'revisar', hint: 'Prêmios costumam ter imposto na fonte. Marque para revisar com contador.' },
  { k: 'naosei',    label: 'Não sei', nat: 'revisar', hint: 'Fica marcado para revisar com contador.' },
];

const CATEGORIAS = [
  { k: 'mercado',   label: 'Mercado' },
  { k: 'contas',    label: 'Contas da casa' },
  { k: 'saude',     label: 'Saúde', cpf: true },
  { k: 'educacao',  label: 'Educação', cpf: true },
  { k: 'transporte',label: 'Moto / transporte' },
  { k: 'casa',      label: 'Casa' },
  { k: 'lazer',     label: 'Lazer' },
  { k: 'evento',    label: 'Evento / churrasco' },
  { k: 'reforco',   label: 'Gasto do reforço' },
  { k: 'transfer',  label: 'Transferência entre nós', nat: 'naoRenda' },
  { k: 'emprestimo',label: 'Devolução de empréstimo', nat: 'naoRenda' },
  { k: 'outros',    label: 'Outros' },
];

const DOC_CATS = [
  { k: 'pensao',   label: 'Pensão (decisão / acordo)', forever: true },
  { k: 'ir',       label: 'Declarações de IR', forever: true },
  { k: 'contratos',label: 'Contratos' },
  { k: 'veiculos', label: 'Moto / veículos' },
  { k: 'reforco',  label: 'Reforço escolar' },
  { k: 'pessoais', label: 'Documentos pessoais', forever: true },
  { k: 'outros',   label: 'Outros' },
];

const origemDe = k => ORIGENS.find(o => o.k === k);
const categoriaDe = k => CATEGORIAS.find(c => c.k === k);
const natDe = e => e.type === 'in' ? (origemDe(e.origin)?.nat || 'revisar') : (categoriaDe(e.category)?.nat || 'gasto');
const tituloDe = e => e.motivo || (e.type === 'in' ? origemDe(e.origin)?.label : categoriaDe(e.category)?.label) || 'Lançamento';

/* ---------- Utilidades ---------- */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const money = c => BRL.format((c || 0) / 100);
function parseMoney(str) {
  let s = String(str || '').trim().replace(/[R$\s]/g, '');
  if (!s) return 0;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s);
  return isFinite(n) ? Math.round(n * 100) : NaN;
}
const pad = n => String(n).padStart(2, '0');
const isoDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => isoDate(new Date());
const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const fmtDate = s => { if (!s) return ''; const [y, m, d] = s.split('-'); return `${d}/${m}/${y}`; };
const fmtDateLong = s => { const [y, m, d] = s.split('-').map(Number); const w = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'][new Date(y, m - 1, d).getDay()]; return `${w[0].toUpperCase() + w.slice(1)}, ${d} de ${MESES[m - 1].toLowerCase()}`; };
const monthKey = s => s.slice(0, 7);
const descarteDe = dateStr => `${Number(dateStr.slice(0, 4)) + 6}-12-31`;
const fmtBytes = b => b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';

function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), ms);
}

/* ---------- Banco de dados local (IndexedDB) ---------- */
let DB;
function openDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(CFG.db, 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      for (const s of ['entries', 'events', 'docs', 'files']) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, { keyPath: 'id' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
const tx = (store, mode, fn) => new Promise((res, rej) => {
  const t = DB.transaction(store, mode); const st = t.objectStore(store);
  const out = fn(st); t.oncomplete = () => res(out instanceof IDBRequest ? out.result : out); t.onerror = () => rej(t.error);
});
const dbAll = s => tx(s, 'readonly', st => st.getAll());
const dbGet = (s, id) => tx(s, 'readonly', st => st.get(id));
const dbPut = (s, o) => tx(s, 'readwrite', st => st.put(o));
const dbDel = (s, id) => tx(s, 'readwrite', st => st.delete(id));

const S = { entries: [], events: [], docs: [], month: today().slice(0, 7), filter: 'all', q: '', calMonth: today().slice(0, 7), calDay: today(), repMode: 'mes', repYear: Number(today().slice(0, 4)) };
async function loadAll() {
  S.entries = await dbAll('entries');
  S.events = await dbAll('events');
  S.docs = await dbAll('docs');
}
const setting = (k, v) => { const key = CFG.db + ':' + k; if (v === undefined) return localStorage.getItem(key); if (v === null) localStorage.removeItem(key); else localStorage.setItem(key, v); };

/* ---------- Arquivos (comprovantes) ---------- */
async function compressImage(file) {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return file;
  try {
    const bmp = await createImageBitmap(file);
    const max = 1600, sc = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.72));
    return blob && blob.size < file.size ? blob : file;
  } catch { return file; }
}
async function saveFile(blob, name) {
  const id = uid();
  const rec = { id, blob, name: name || 'arquivo', mime: blob.type || 'application/octet-stream', size: blob.size, driveId: null };
  await dbPut('files', rec);
  return { id, name: rec.name, mime: rec.mime, size: rec.size };
}
function attMeta(id) {
  for (const it of [...S.entries, ...S.docs]) { const a = (it.attachments || []).find(x => x.id === id); if (a) return { att: a, owner: it }; }
  return null;
}
async function deleteFile(id) {
  const f = await dbGet('files', id);
  const driveId = f?.driveId || attMeta(id)?.att.driveId;
  if (driveId) { const q = JSON.parse(setting('driveDeletes') || '[]'); q.push(driveId); setting('driveDeletes', JSON.stringify(q)); }
  await dbDel('files', id);
}
const urlCache = new Map(), fullCache = new Map();
// Miniatura (ou o arquivo, se ainda estiver inteiro no celular)
async function fileURL(id) {
  if (urlCache.has(id)) return urlCache.get(id);
  const f = await dbGet('files', id); if (!f || !f.blob) return null;
  const u = URL.createObjectURL(f.blob); urlCache.set(id, u); return u;
}
// Arquivo em tamanho real: do celular, ou baixado do Drive
async function fullBlob(id) {
  const f = await dbGet('files', id);
  if (f?.blob && !f.thumbOnly) return f.blob;
  if (fullCache.has(id)) return fullCache.get(id);
  const driveId = f?.driveId || attMeta(id)?.att.driveId;
  if (!driveId || !driveReady()) return f?.blob || null;
  try {
    const r = await scriptCall('get', { driveId });
    const b = b64ToBlob(r.data, r.mime); fullCache.set(id, b); return b;
  } catch { return f?.blob || null; }
}
async function fullURL(id) { const b = await fullBlob(id); return b ? URL.createObjectURL(b) : null; }
async function openFile(id) {
  const meta = attMeta(id)?.att || {}; const f = await dbGet('files', id);
  const mime = f?.mime || meta.mime || '', name = f?.name || meta.name || 'arquivo';
  const needDrive = !f || f.thumbOnly || !f.blob;
  if (needDrive) toast('Buscando no Google Drive…', 6000);
  const b = await fullBlob(id);
  if (!b) return toast(navigator.onLine ? 'Não achei esse arquivo.' : 'Sem internet: o original está no Drive.');
  const u = URL.createObjectURL(b);
  if (mime.startsWith('image/')) {
    $('#viewer').innerHTML = `<img src="${u}" alt="${esc(name)}"><div class="viewer-bar"><span>${esc(name)} · ${fmtBytes(b.size)}${needDrive && f?.thumbOnly && b === f.blob ? ' · miniatura (sem internet)' : ''}</span><button class="btn" data-action="close-viewer">Fechar</button></div>`;
    $('#viewer').classList.add('open');
  } else {
    const a = document.createElement('a'); a.href = u; a.target = '_blank'; a.download = name; a.click();
  }
}

/* ---------- Navegação ---------- */
const VIEWS = { inicio: renderHome, lancamentos: renderList, calendario: renderCalendar, eventos: renderEvents, mais: renderMore, documentos: renderDocs, relatorios: renderReports, config: renderConfig };
function route() {
  if (!DB || !SESSION.user) return;
  const v = (location.hash.slice(1) || 'inicio').split('/')[0];
  const fn = VIEWS[v] || renderHome;
  $$('.nav a').forEach(a => a.classList.toggle('active', a.dataset.view === v || (a.dataset.view === 'mais' && ['documentos', 'relatorios', 'config', 'mais'].includes(v))));
  $('#view').innerHTML = fn();
  $('#view').scrollTop = 0; window.scrollTo(0, 0);
  hydrateThumbs();
}
function rerender() { route(); }

function monthNav(key, action) {
  const [y, m] = key.split('-').map(Number);
  return `<div class="month-nav"><button class="icon-btn" data-action="${action}" data-d="-1" aria-label="Mês anterior">‹</button><b>${MESES[m - 1]} ${y}</b><button class="icon-btn" data-action="${action}" data-d="1" aria-label="Próximo mês">›</button></div>`;
}
const shiftMonth = (key, d) => { const [y, m] = key.split('-').map(Number); const dt = new Date(y, m - 1 + d, 1); return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}`; };

/* ---------- Cálculos ---------- */
function resumo(list) {
  const r = { in: 0, out: 0, trib: 0, isento: 0, reembolso: 0, naoRenda: 0, revisar: 0, nRevisar: 0 };
  for (const e of list) {
    if (e.type === 'in') { r.in += e.amount; const n = natDe(e); r[n] = (r[n] || 0) + e.amount; if (n === 'revisar') r.nRevisar++; }
    else r.out += e.amount;
  }
  return r;
}
function faltando(e) {
  const slots = (e.attachments || []).map(a => a.slot);
  if (e.type === 'in') return slots.includes('comprovante') ? [] : ['comprovante'];
  const f = [];
  if (!slots.includes('nota') && !e.nfce) f.push('nota');
  if (!slots.includes('pagamento')) f.push('pagamento');
  return f;
}
const pendentes = () => S.entries.filter(e => faltando(e).length);
const vencidos = () => [...S.entries.filter(e => e.discardAfter && e.discardAfter < today()), ...S.docs.filter(d => !d.keepForever && d.discardAfter && d.discardAfter < today())];

/* ---------- Telas ---------- */
function bar(label, value, limit) {
  const p = Math.min(100, Math.round(value / limit * 100));
  const cls = value > limit ? 'over' : p >= 80 ? 'warn' : '';
  return `<div class="limit ${cls}"><div class="limit-top"><span>${label}</span><b>${money(value)} <small>de ${money(limit)}</small></b></div><div class="bar"><i style="width:${p}%"></i></div></div>`;
}

function renderHome() {
  const mes = S.entries.filter(e => monthKey(e.date) === S.month);
  const r = resumo(mes);
  const ano = S.month.slice(0, 4);
  const reforcoAno = S.entries.filter(e => e.type === 'in' && e.date.startsWith(ano) && origemDe(e.origin)?.nano).reduce((s, e) => s + e.amount, 0);
  const pend = pendentes().length, venc = vencidos().length;
  const last = setting('lastSync');
  const days = last ? Math.floor((Date.now() - Number(last)) / 86400000) : null;
  return `
  <header class="hero">
    <div class="hero-deco"></div>
    <p class="hello">Olá, ${esc(CFG.owner)}</p>
    <h1>${esc(CFG.name)}</h1>
  </header>
  ${monthNav(S.month, 'home-month')}
  <section class="cards3">
    <div class="card stat in"><span>Entrou</span><b>${money(r.in)}</b></div>
    <div class="card stat out"><span>Saiu</span><b>${money(r.out)}</b></div>
    <div class="card stat"><span>Saldo</span><b>${money(r.in - r.out)}</b></div>
  </section>
  <section class="card">
    <h3>Natureza do que entrou</h3>
    <ul class="nat-list">
      ${['trib', 'isento', 'reembolso', 'naoRenda', 'revisar'].map(k => `<li><span class="badge nat-${k}">${NATUREZAS[k].short}</span><b>${money(r[k])}</b></li>`).join('')}
    </ul>
  </section>
  <section class="card">
    <h3>Limites</h3>
    ${bar('Renda tributável no mês (isenção do IR)', r.trib, LIMITE_IR_MES)}
    ${reforcoAno ? bar(`Reforço em ${ano} (teto do nanoempreendedor)`, reforcoAno, LIMITE_NANO_ANO) : ''}
    <p class="muted small">Valores de referência para 2027. Na dúvida, confirme com um contador.</p>
  </section>
  ${pend ? `<button class="card alert" data-action="go-pend"><b>${pend} lançamento${pend > 1 ? 's' : ''} sem comprovante</b><span>Toque para ver e anexar</span></button>` : ''}
  ${r.nRevisar ? `<div class="card alert soft"><b>${r.nRevisar} entrada${r.nRevisar > 1 ? 's' : ''} para revisar com contador neste mês</b></div>` : ''}
  ${venc ? `<button class="card alert soft" data-action="review-discard"><b>${venc} item${venc > 1 ? 's' : ''} já pode${venc > 1 ? 'm' : ''} ser descartado${venc > 1 ? 's' : ''}</b><span>Revisar com calma</span></button>` : ''}
  ${driveCard(days)}
  ${!S.entries.length ? emptyState('Nenhum lançamento ainda. Toque no + para começar.') : ''}
  `;
}

function emptyState(msg) { return `<div class="empty"><div class="empty-art"></div><p>${esc(msg)}</p></div>`; }

function entryRow(e) {
  const nat = natDe(e), f = faltando(e).length, n = (e.attachments || []).length + (e.nfce ? 1 : 0);
  return `<button class="row" data-action="edit-entry" data-id="${e.id}">
    <span class="dir ${e.type}">${e.type === 'in' ? '▲' : '▼'}</span>
    <span class="row-main"><b>${esc(tituloDe(e))}</b><small>${fmtDate(e.date)} · <span class="badge nat-${nat}">${NATUREZAS[nat].short}</span>${e.eventId ? ' · ' + esc(S.events.find(v => v.id === e.eventId)?.name || '') : ''}</small></span>
    <span class="row-end"><b class="${e.type}">${e.type === 'in' ? '+' : '−'}${money(e.amount)}</b><small class="${f ? 'miss' : 'ok'}">${f ? 'falta comprovante' : '📎 ' + n}</small></span>
  </button>`;
}

function renderList() {
  const pendMode = location.hash === '#lancamentos/pendentes';
  let list = pendMode ? pendentes() : S.entries.filter(e => monthKey(e.date) === S.month);
  if (S.filter !== 'all') list = list.filter(e => e.type === S.filter);
  if (S.q) { const q = S.q.toLowerCase(); list = list.filter(e => [tituloDe(e), e.paraQue, origemDe(e.origin)?.label, categoriaDe(e.category)?.label].join(' ').toLowerCase().includes(q)); }
  list.sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || 0) - (a.createdAt || 0));
  const groups = {};
  for (const e of list) (groups[e.date] ||= []).push(e);
  return `
  <h2 class="title">${pendMode ? 'Sem comprovante' : 'Lançamentos'}</h2>
  ${pendMode ? `<a class="link" href="#lancamentos">← ver todos</a>` : monthNav(S.month, 'list-month')}
  <div class="chips">
    ${[['all', 'Tudo'], ['in', 'Entradas'], ['out', 'Saídas']].map(([k, l]) => `<button class="chip ${S.filter === k ? 'on' : ''}" data-action="filter" data-f="${k}">${l}</button>`).join('')}
  </div>
  <input class="search" type="search" placeholder="Buscar por motivo, categoria…" value="${esc(S.q)}" data-input="search">
  ${list.length ? Object.entries(groups).map(([d, es]) => `<div class="day-head">${fmtDateLong(d)}</div>${es.map(entryRow).join('')}`).join('') : emptyState(pendMode ? 'Tudo com comprovante. 👏' : 'Nada por aqui neste mês.')}
  `;
}

function renderCalendar() {
  const [y, m] = S.calMonth.split('-').map(Number);
  const first = new Date(y, m - 1, 1), daysIn = new Date(y, m, 0).getDate();
  const byDay = {};
  for (const e of S.entries) if (monthKey(e.date) === S.calMonth) (byDay[e.date] ||= []).push(e);
  for (const v of S.events) if (v.date && monthKey(v.date) === S.calMonth) (byDay[v.date] ||= []).push({ ev: v });
  let cells = '';
  for (let i = 0; i < first.getDay(); i++) cells += '<span></span>';
  for (let d = 1; d <= daysIn; d++) {
    const ds = `${S.calMonth}-${pad(d)}`, items = byDay[ds] || [];
    const hasIn = items.some(i => i.type === 'in'), hasOut = items.some(i => i.type === 'out'), hasEv = items.some(i => i.ev);
    cells += `<button class="cal-day ${ds === S.calDay ? 'sel' : ''} ${ds === today() ? 'today' : ''}" data-action="cal-day" data-d="${ds}"><span>${d}</span><i>${hasIn ? '<em class="in"></em>' : ''}${hasOut ? '<em class="out"></em>' : ''}${hasEv ? '<em class="ev"></em>' : ''}</i></button>`;
  }
  const dayEntries = S.entries.filter(e => e.date === S.calDay);
  const dayEvents = S.events.filter(v => v.date === S.calDay);
  const r = resumo(dayEntries);
  return `
  <h2 class="title">Calendário</h2>
  ${monthNav(S.calMonth, 'cal-month')}
  <div class="card cal">
    <div class="cal-week">${['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map(d => `<span>${d}</span>`).join('')}</div>
    <div class="cal-grid">${cells}</div>
    <div class="cal-legend"><span><em class="in"></em>entrada</span><span><em class="out"></em>saída</span><span><em class="ev"></em>evento</span></div>
  </div>
  <div class="day-head big">${fmtDateLong(S.calDay)}</div>
  ${dayEntries.length ? `<div class="mini-sum"><span class="in">+${money(r.in)}</span><span class="out">−${money(r.out)}</span></div>` : ''}
  ${dayEvents.map(v => `<button class="row" data-action="open-event" data-id="${v.id}"><span class="dir ev">★</span><span class="row-main"><b>${esc(v.name)}</b><small>Evento</small></span></button>`).join('')}
  ${dayEntries.map(entryRow).join('') || (dayEvents.length ? '' : `<p class="muted center">Nada registrado neste dia.</p>`)}
  <button class="btn ghost full" data-action="new-entry" data-date="${S.calDay}">+ Lançar neste dia</button>
  `;
}

function eventTotals(id) {
  const es = S.entries.filter(e => e.eventId === id);
  const r = resumo(es); return { es, ...r };
}
function renderEvents() {
  const list = [...S.events].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  return `
  <h2 class="title">Eventos</h2>
  <p class="muted">Junte num evento tudo que entrou e saiu para a mesma coisa (um churrasco, uma vaquinha, uma viagem). Assim fica provado que foi rateio, não renda.</p>
  <button class="btn full" data-action="new-event">+ Novo evento</button>
  ${list.length ? list.map(v => { const t = eventTotals(v.id); return `<button class="row" data-action="open-event" data-id="${v.id}"><span class="dir ev">★</span><span class="row-main"><b>${esc(v.name)}</b><small>${v.date ? fmtDate(v.date) + ' · ' : ''}${t.es.length} lançamento${t.es.length === 1 ? '' : 's'}</small></span><span class="row-end"><b>${money(t.in - t.out)}</b><small>saldo</small></span></button>`; }).join('') : emptyState('Nenhum evento ainda.')}
  `;
}

function renderMore() {
  return `
  <h2 class="title">Mais</h2>
  <a class="row" href="#documentos"><span class="dir doc">▤</span><span class="row-main"><b>Documentos</b><small>Pensão, IR, contratos, moto…</small></span></a>
  <a class="row" href="#relatorios"><span class="dir doc">▥</span><span class="row-main"><b>Relatórios</b><small>Resumo, planilha e pacote para o contador</small></span></a>
  <a class="row" href="#config"><span class="dir doc">⚙</span><span class="row-main"><b>Configurações</b><small>Senha, Google Drive, backup, descarte</small></span></a>
  <div class="card note"><b>Importante</b><p>Este app organiza e guarda provas. Ele não substitui um contador: entradas marcadas como “Revisar” e casos fora do comum devem ser conferidos com um profissional.</p></div>
  `;
}

function renderDocs() {
  const by = {};
  for (const d of S.docs) (by[d.category] ||= []).push(d);
  return `
  <h2 class="title">Documentos</h2>
  <p class="muted">Papéis que não pertencem a um lançamento: decisão da pensão, declarações de IR, contratos, documentos da moto.</p>
  <button class="btn full" data-action="new-doc">+ Novo documento</button>
  ${S.docs.length ? DOC_CATS.filter(c => by[c.k]).map(c => `<div class="day-head">${c.label}</div>${by[c.k].map(d => `<button class="row" data-action="edit-doc" data-id="${d.id}"><span class="dir doc">▤</span><span class="row-main"><b>${esc(d.name)}</b><small>${d.date ? fmtDate(d.date) + ' · ' : ''}${d.keepForever ? 'guardar sempre' : d.discardAfter ? 'descartar após ' + fmtDate(d.discardAfter) : ''}</small></span><span class="row-end"><small class="${(d.attachments || []).length ? 'ok' : 'miss'}">📎 ${(d.attachments || []).length}</small></span></button>`).join('')}`).join('') : emptyState('Nenhum documento guardado ainda.')}
  `;
}

function periodEntries() {
  if (S.repMode === 'tudo') return [...S.entries];
  return S.entries.filter(e => S.repMode === 'mes' ? monthKey(e.date) === S.month : e.date.startsWith(String(S.repYear)));
}
function periodLabel() {
  if (S.repMode === 'mes') return MESES[+S.month.slice(5) - 1] + ' de ' + S.month.slice(0, 4);
  if (S.repMode === 'ano') return 'Ano de ' + S.repYear;
  const ds = S.entries.map(e => e.date).sort();
  return ds.length ? `Todo o histórico (${fmtDate(ds[0])} a ${fmtDate(ds[ds.length - 1])})` : 'Todo o histórico';
}
function renderReports() {
  const list = periodEntries(), r = resumo(list);
  const byOrig = {}, byCat = {};
  for (const e of list) {
    if (e.type === 'in') byOrig[e.origin] = (byOrig[e.origin] || 0) + e.amount; else byCat[e.category] = (byCat[e.category] || 0) + e.amount;
  }
  const nav = S.repMode === 'tudo' ? `<p class="center"><b>${esc(periodLabel())}</b></p>` : S.repMode === 'mes' ? monthNav(S.month, 'rep-month') : `<div class="month-nav"><button class="icon-btn" data-action="rep-year" data-d="-1">‹</button><b>${S.repYear}</b><button class="icon-btn" data-action="rep-year" data-d="1">›</button></div>`;
  return `
  <h2 class="title">Relatórios</h2>
  <div class="chips"><button class="chip ${S.repMode === 'mes' ? 'on' : ''}" data-action="rep-mode" data-m="mes">Mês</button><button class="chip ${S.repMode === 'ano' ? 'on' : ''}" data-action="rep-mode" data-m="ano">Ano</button><button class="chip ${S.repMode === 'tudo' ? 'on' : ''}" data-action="rep-mode" data-m="tudo">Tudo</button></div>
  ${nav}
  <section class="cards3">
    <div class="card stat in"><span>Entrou</span><b>${money(r.in)}</b></div>
    <div class="card stat out"><span>Saiu</span><b>${money(r.out)}</b></div>
    <div class="card stat"><span>Saldo</span><b>${money(r.in - r.out)}</b></div>
  </section>
  <section class="card"><h3>Entradas por natureza</h3><ul class="nat-list">${['trib', 'isento', 'reembolso', 'naoRenda', 'revisar'].map(k => `<li><span class="badge nat-${k}">${NATUREZAS[k].label}</span><b>${money(r[k])}</b></li>`).join('')}</ul></section>
  <section class="card"><h3>De onde veio</h3><ul class="nat-list">${Object.entries(byOrig).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<li><span>${esc(origemDe(k)?.label || k)}</span><b>${money(v)}</b></li>`).join('') || '<li class="muted">Sem entradas</li>'}</ul></section>
  <section class="card"><h3>Para onde foi</h3><ul class="nat-list">${Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<li><span>${esc(categoriaDe(k)?.label || k)}</span><b>${money(v)}</b></li>`).join('') || '<li class="muted">Sem saídas</li>'}</ul></section>
  <button class="btn full" data-action="print-full">Relatório completo para o contador (PDF)</button>
  <button class="btn ghost full" data-action="export-csv">Exportar planilha (CSV)</button>
  <p class="muted small">O relatório traz explicações, resumo mês a mês, pontos de atenção, eventos, documentos, a lista de todos os lançamentos e as fotos dos comprovantes. Na tela que abrir, escolha “Salvar como PDF” e depois mande o arquivo para o contador. Comprovantes em PDF não entram nas páginas: mande junto o backup (Configurações).</p>
  `;
}

function renderConfig() {

  const pend = pendingUploads();
  const last = setting('lastSync');
  return `
  <h2 class="title">Configurações</h2>
  <section class="card">
    <h3>Segurança</h3>
    <p class="muted small">Você entrou como <b>${esc(CFG.owner)}</b>. O app pede a senha sempre que abre e depois de 2 minutos fora dele. A senha não pode ser trocada pelo app.</p>
    <button class="btn ghost full" data-action="logout">Sair / trocar de usuário</button>
  </section>
  <section class="card">
    <h3>Google Drive</h3>
    <p class="muted small">Tudo que você lança fica guardado no celular e sobe sozinho para o Drive assim que tiver internet, organizado em “Comprovantes - ${esc(CFG.owner)} / Ano / Mês”, com uma planilha de todos os lançamentos.</p>
    <label class="check"><input type="checkbox" data-input="delete-local" ${setting('deleteLocal') !== '0' ? 'checked' : ''}> Depois que subir, apagar a foto do celular (fica só uma miniatura)</label>
    <button class="btn full" data-action="drive-test" ${driveReady() ? '' : 'disabled'}>Testar conexão</button>
    <button class="btn ghost full" data-action="drive-sync" ${driveReady() ? '' : 'disabled'}>Enviar agora${pend ? ` (${pend} pendente${pend > 1 ? 's' : ''})` : ''}</button>
    <button class="btn ghost full" data-action="drive-restore" ${driveReady() ? '' : 'disabled'}>Buscar lançamentos do Drive</button>
    <p class="muted small" id="drive-info">${last ? 'Último envio: ' + new Date(Number(last)).toLocaleString('pt-BR') : 'Ainda não enviado.'}</p>
  </section>
  <section class="card">
    <h3>Backup em arquivo</h3>
    <p class="muted small">Gera um arquivo com tudo (inclusive comprovantes) para guardar ou mandar pelo WhatsApp.</p>
    <button class="btn full" data-action="export-backup">Gerar backup</button>
    <label class="btn ghost full file-btn">Importar backup<input type="file" accept=".json,application/json" data-input="import-backup" hidden></label>
  </section>
  <section class="card">
    <h3>Armazenamento</h3>
    <p class="muted small" id="storage-info">Calculando…</p>
    <button class="btn ghost full" data-action="review-discard">Revisar o que já pode ser descartado</button>
  </section>
  <p class="muted small center">${esc(CFG.name)} · dados salvos neste celular${driveReady() ? ' e no Google Drive' : ''}.</p>
  `;
}

/* ---------- Folha (formulário em tela cheia) ---------- */
function openSheet(html) {
  const sh = $('#sheet');
  sh.innerHTML = `<div class="sheet-inner">${html}</div>`;
  sh.classList.add('open'); document.body.classList.add('locked');
  hydrateThumbs(sh);
}
function closeSheet() { $('#sheet').classList.remove('open'); document.body.classList.remove('locked'); F = null; }

/* ---------- Formulário de lançamento ---------- */
let F = null; // estado do formulário aberto

function newEntryState(over = {}) {
  return { id: null, type: 'in', amount: '', date: today(), origin: '', category: '', motivo: '', paraQue: '', eventId: '', nfce: null, attachments: [], pending: [], removed: [], ...over };
}
function openEntry(id, preset = {}) {
  if (id) {
    const e = S.entries.find(x => x.id === id);
    F = { ...newEntryState(), ...structuredClone(e), amount: (e.amount / 100).toFixed(2).replace('.', ','), pending: [], removed: [] };
  } else F = newEntryState(preset);
  F.kind = 'entry';
  drawEntry();
}
function slotFiles(slot) {
  return [
    ...F.attachments.filter(a => a.slot === slot && !F.removed.includes(a.id)).map(a => ({ ...a, saved: true })),
    ...F.pending.filter(p => p.slot === slot).map(p => ({ id: p.tmp, name: p.name, mime: p.blob.type, url: p.url, saved: false })),
  ];
}
function slotHTML(slot, label, extra = '') {
  const files = slotFiles(slot);
  return `<div class="slot">
    <div class="slot-head"><b>${label}</b>${files.length ? '<span class="ok">✓</span>' : '<span class="miss">faltando</span>'}</div>
    <div class="thumbs">${files.map(f => thumbHTML(f)).join('')}</div>
    <div class="slot-actions">
      <label class="btn small">📷 Foto<input type="file" accept="image/*" capture="environment" data-input="attach" data-slot="${slot}" hidden></label>
      <label class="btn small ghost">Arquivo / PDF<input type="file" accept="image/*,application/pdf" multiple data-input="attach" data-slot="${slot}" hidden></label>
      ${extra}
    </div>
  </div>`;
}
function thumbHTML(f) {
  const isImg = (f.mime || '').startsWith('image/');
  const src = f.url ? `src="${f.url}"` : `data-thumb="${f.id}"`;
  return `<div class="thumb">${isImg ? `<img ${src} alt="" data-action="${f.saved ? 'open-file' : ''}" data-id="${f.id}">` : `<button class="pdf" data-action="${f.saved ? 'open-file' : ''}" data-id="${f.id}">PDF<small>${esc(f.name.slice(0, 18))}</small></button>`}<button class="x" data-action="rm-attach" data-id="${f.id}" aria-label="Remover">×</button></div>`;
}
async function hydrateThumbs(root = document) {
  for (const img of $$('img[data-thumb]', root)) { const u = await fileURL(img.dataset.thumb); if (u) img.src = u; else img.replaceWith(Object.assign(document.createElement('button'), { className: 'pdf', textContent: '☁', title: 'No Drive', onclick: () => openFile(img.dataset.id) })); img.removeAttribute('data-thumb'); }
}

function entryWarnings() {
  const w = [];
  const amt = parseMoney(F.amount);
  if (F.type === 'in') {
    const o = origemDe(F.origin);
    if (o) w.push(['info', o.hint]);
    if (F.origin === 'pensao' && !S.docs.some(d => d.category === 'pensao' && (d.attachments || []).length)) w.push(['warn', 'Ainda não há decisão judicial ou acordo da pensão na aba Documentos. Sem ele, a pensão pode não ser aceita como isenta.']);
    if (F.origin === 'racha' && !F.eventId) w.push(['warn', 'Ligue este racha a um evento, junto com as notas do que foi comprado.']);
    if (F.origin === 'presente' && amt >= 1000000) w.push(['warn', 'Valor alto de doação: confira com um contador se há imposto estadual (ITCMD).']);
  } else {
    const c = categoriaDe(F.category);
    if (c?.cpf) w.push(['warn', 'Saúde e educação abatem no IR: confira se a nota/recibo está no CPF de quem foi atendido.']);
    if (F.category === 'reforco') w.push(['info', 'Gastos do reforço ficam separados nos relatórios (material, impressões…).']);
  }
  return w;
}

function drawEntry() {
  const isIn = F.type === 'in';
  const opts = isIn ? ORIGENS : CATEGORIAS;
  const sel = isIn ? F.origin : F.category;
  openSheet(`
  <div class="sheet-head"><button class="icon-btn" data-action="close-sheet" aria-label="Fechar">✕</button><h2>${F.id ? 'Editar lançamento' : 'Novo lançamento'}</h2><span></span></div>
  <div class="seg"><button class="${isIn ? 'on in' : ''}" data-action="f-type" data-t="in">▲ Entrada</button><button class="${!isIn ? 'on out' : ''}" data-action="f-type" data-t="out">▼ Saída</button></div>
  <label class="field big"><span>Valor</span><input inputmode="decimal" placeholder="0,00" value="${esc(F.amount)}" data-input="f" data-k="amount"></label>
  <label class="field"><span>Data</span><input type="date" value="${esc(F.date)}" data-input="f" data-k="date"></label>
  <div class="field"><span>${isIn ? 'De onde veio esse dinheiro?' : 'Com o que foi?'}</span>
    <div class="chips wrap">${opts.map(o => `<button class="chip ${sel === o.k ? 'on' : ''}" data-action="f-pick" data-k="${o.k}">${esc(o.label)}</button>`).join('')}</div>
  </div>
  <div id="warns">${entryWarnings().map(([t, m]) => `<p class="hint ${t}">${esc(m)}</p>`).join('')}</div>
  <label class="field"><span>Motivo</span><input placeholder="${isIn ? 'Ex.: mensalidade do João' : 'Ex.: carne do churrasco'}" value="${esc(F.motivo)}" data-input="f" data-k="motivo"></label>
  <label class="field"><span>Para que foi / observações</span><textarea rows="2" placeholder="Ex.: dinheiro para comprar a carne do churrasco de domingo" data-input="f" data-k="paraQue">${esc(F.paraQue)}</textarea></label>
  <label class="field"><span>Evento</span><select data-input="f" data-k="eventId"><option value="">Nenhum</option>${S.events.map(v => `<option value="${v.id}" ${F.eventId === v.id ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}<option value="__new">+ Criar novo evento…</option></select></label>
  <h3 class="section">Comprovantes</h3>
  ${isIn ? slotHTML('comprovante', 'Comprovante do recebimento') : `
    ${slotHTML('nota', 'Nota fiscal / cupom', `<button class="btn small ghost" data-action="scan-qr">▦ QR do cupom</button>`)}
    ${F.nfce ? `<div class="nfce"><b>Nota eletrônica registrada</b><small>Chave ${esc(F.nfce.chave || '')}</small>${F.nfce.url ? `<a href="${esc(F.nfce.url)}" target="_blank" rel="noopener">Consultar na Sefaz</a>` : ''}<button class="link" data-action="rm-nfce">remover</button></div>` : ''}
    ${slotHTML('pagamento', 'Comprovante do pagamento')}
  `}
  <p class="muted small">Pode descartar a partir de ${fmtDate(descarteDe(F.date || today()))} (regra de 5 anos da Receita, com folga).</p>
  <div class="sheet-actions">
    ${F.id ? '<button class="btn danger" data-action="del-entry">Excluir</button>' : ''}
    <button class="btn primary grow" data-action="save-entry">Salvar</button>
  </div>
  `);
}

async function saveEntry() {
  const amount = parseMoney(F.amount);
  if (!amount || isNaN(amount) || amount <= 0) return toast('Informe o valor.');
  if (!F.date) return toast('Informe a data.');
  if (F.type === 'in' && !F.origin) return toast('Escolha de onde veio o dinheiro.');
  if (F.type === 'out' && !F.category) return toast('Escolha com o que foi.');
  for (const id of F.removed) await deleteFile(id);
  const atts = F.attachments.filter(a => !F.removed.includes(a.id));
  for (const p of F.pending) { const meta = await saveFile(p.blob, p.name); atts.push({ ...meta, slot: p.slot }); URL.revokeObjectURL(p.url); }
  const old = F.id ? S.entries.find(e => e.id === F.id) : null;
  const rec = {
    id: F.id || uid(), type: F.type, amount, date: F.date,
    origin: F.type === 'in' ? F.origin : null, category: F.type === 'out' ? F.category : null,
    motivo: F.motivo.trim(), paraQue: F.paraQue.trim(), eventId: F.eventId || null,
    nfce: F.type === 'out' ? F.nfce : null, attachments: atts,
    discardAfter: descarteDe(F.date), createdAt: old?.createdAt || Date.now(), updatedAt: Date.now(),
  };
  await dbPut('entries', rec);
  await loadAll(); markDirty(); closeSheet(); rerender();
  toast(faltando(rec).length ? 'Salvo. Ainda falta comprovante.' : 'Salvo com comprovante ✓');
}
async function deleteEntry() {
  if (!confirm('Excluir este lançamento e os comprovantes dele? Não dá para desfazer.')) return;
  const e = S.entries.find(x => x.id === F.id);
  for (const a of e.attachments || []) await deleteFile(a.id);
  await dbDel('entries', e.id); await loadAll(); markDirty(); closeSheet(); rerender(); toast('Excluído.');
}

/* ---------- Leitura do QR Code do cupom (NFC-e) ---------- */
let qrStream = null;
function parseNFCe(raw) {
  const m = String(raw).match(/\d{44}/);
  return { chave: m ? m[0] : '', url: /^https?:\/\//i.test(raw) ? raw : '' };
}
async function scanQR() {
  if (!('BarcodeDetector' in window)) {
    const v = prompt('Este celular não lê QR pelo app. Cole o link ou digite a chave de 44 números do cupom:');
    if (v) { F.nfce = parseNFCe(v.replace(/\s/g, '')); if (!F.nfce.chave && !F.nfce.url) return toast('Não reconheci a chave.'); drawEntry(); }
    return;
  }
  const det = new BarcodeDetector({ formats: ['qr_code'] });
  const ov = $('#scanner');
  ov.innerHTML = `<video playsinline muted></video><div class="scan-frame"></div><p>Aponte para o QR Code do cupom</p><button class="btn" data-action="stop-scan">Cancelar</button>`;
  ov.classList.add('open');
  try {
    qrStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    const video = $('video', ov); video.srcObject = qrStream; await video.play();
    const loop = async () => {
      if (!qrStream) return;
      try {
        const codes = await det.detect(video);
        if (codes.length) { F.nfce = parseNFCe(codes[0].rawValue); stopScan(); drawEntry(); toast('Cupom registrado ✓'); return; }
      } catch {}
      requestAnimationFrame(loop);
    };
    loop();
  } catch (err) { stopScan(); toast('Não consegui abrir a câmera.'); }
}
function stopScan() { if (qrStream) qrStream.getTracks().forEach(t => t.stop()); qrStream = null; $('#scanner').classList.remove('open'); $('#scanner').innerHTML = ''; }

/* ---------- Eventos ---------- */
function openEventForm(id) {
  const v = id ? S.events.find(x => x.id === id) : { name: '', date: today(), notes: '' };
  F = { kind: 'event', id: id || null, name: v.name, date: v.date || '', notes: v.notes || '', back: F && F.kind === 'entry' ? F : null };
  openSheet(`
    <div class="sheet-head"><button class="icon-btn" data-action="${F.back ? 'event-back' : 'close-sheet'}">✕</button><h2>${id ? 'Editar evento' : 'Novo evento'}</h2><span></span></div>
    <label class="field"><span>Nome</span><input placeholder="Ex.: Churrasco de fim de ano" value="${esc(F.name)}" data-input="f" data-k="name"></label>
    <label class="field"><span>Data</span><input type="date" value="${esc(F.date)}" data-input="f" data-k="date"></label>
    <label class="field"><span>Observações</span><textarea rows="3" data-input="f" data-k="notes" placeholder="Ex.: R$ 100 por pessoa, 100 pessoas">${esc(F.notes)}</textarea></label>
    <div class="sheet-actions">${id ? '<button class="btn danger" data-action="del-event">Excluir</button>' : ''}<button class="btn primary grow" data-action="save-event">Salvar</button></div>
  `);
}
async function saveEvent() {
  if (!F.name.trim()) return toast('Dê um nome ao evento.');
  const rec = { id: F.id || uid(), name: F.name.trim(), date: F.date, notes: F.notes, updatedAt: Date.now() };
  await dbPut('events', rec); await loadAll(); markDirty();
  if (F.back) { const back = F.back; F = back; F.eventId = rec.id; drawEntry(); }
  else { closeSheet(); rerender(); showEvent(rec.id); }
}
async function deleteEvent() {
  if (!confirm('Excluir o evento? Os lançamentos continuam, só deixam de estar agrupados.')) return;
  for (const e of S.entries.filter(x => x.eventId === F.id)) { e.eventId = null; await dbPut('entries', e); }
  await dbDel('events', F.id); await loadAll(); markDirty(); closeSheet(); rerender();
}
function showEvent(id) {
  const v = S.events.find(x => x.id === id); if (!v) return;
  const t = eventTotals(id);
  const ins = t.es.filter(e => e.type === 'in'), outs = t.es.filter(e => e.type === 'out');
  F = { kind: 'eventView', id };
  openSheet(`
    <div class="sheet-head"><button class="icon-btn" data-action="close-sheet">✕</button><h2>${esc(v.name)}</h2><button class="icon-btn" data-action="edit-event" data-id="${id}" aria-label="Editar">✎</button></div>
    ${v.date ? `<p class="muted center">${fmtDateLong(v.date)}</p>` : ''}
    ${v.notes ? `<p class="center">${esc(v.notes)}</p>` : ''}
    <section class="cards3"><div class="card stat in"><span>Entrou</span><b>${money(t.in)}</b></div><div class="card stat out"><span>Saiu</span><b>${money(t.out)}</b></div><div class="card stat"><span>Saldo</span><b>${money(t.in - t.out)}</b></div></section>
    <h3 class="section">Entradas (${ins.length})</h3>${ins.map(entryRow).join('') || '<p class="muted">Nenhuma.</p>'}
    <h3 class="section">Saídas (${outs.length})</h3>${outs.map(entryRow).join('') || '<p class="muted">Nenhuma.</p>'}
    <button class="btn ghost full" data-action="new-entry" data-event="${id}" data-date="${v.date || today()}">+ Lançar neste evento</button>
    <button class="btn full" data-action="print-event" data-id="${id}">Relatório do evento (PDF)</button>
  `);
}

/* ---------- Documentos ---------- */
function openDoc(id) {
  const d = id ? S.docs.find(x => x.id === id) : null;
  F = d ? { kind: 'doc', ...structuredClone(d), pending: [], removed: [] } : { kind: 'doc', id: null, name: '', category: 'pensao', date: today(), keepForever: true, discardAfter: '', notes: '', attachments: [], pending: [], removed: [] };
  drawDoc();
}
function drawDoc() {
  const files = slotFiles('doc');
  openSheet(`
    <div class="sheet-head"><button class="icon-btn" data-action="close-sheet">✕</button><h2>${F.id ? 'Documento' : 'Novo documento'}</h2><span></span></div>
    <label class="field"><span>Nome</span><input placeholder="Ex.: Decisão judicial da pensão" value="${esc(F.name)}" data-input="f" data-k="name"></label>
    <div class="field"><span>Tipo</span><div class="chips wrap">${DOC_CATS.map(c => `<button class="chip ${F.category === c.k ? 'on' : ''}" data-action="d-cat" data-k="${c.k}">${c.label}</button>`).join('')}</div></div>
    <label class="field"><span>Data do documento</span><input type="date" value="${esc(F.date)}" data-input="f" data-k="date"></label>
    <label class="check"><input type="checkbox" ${F.keepForever ? 'checked' : ''} data-input="f-check" data-k="keepForever"> Guardar para sempre</label>
    ${F.keepForever ? '' : `<label class="field"><span>Pode descartar depois de</span><input type="date" value="${esc(F.discardAfter)}" data-input="f" data-k="discardAfter"></label>`}
    ${F.category === 'pensao' ? '<p class="hint info">Guarde enquanto a pensão existir e por mais 5 anos depois que ela acabar.</p>' : ''}
    ${F.category === 'veiculos' ? '<p class="hint info">Guarde enquanto tiver o veículo e por mais 5 anos depois de vender.</p>' : ''}
    <label class="field"><span>Observações</span><textarea rows="2" data-input="f" data-k="notes">${esc(F.notes)}</textarea></label>
    <div class="slot"><div class="slot-head"><b>Arquivos</b>${files.length ? '<span class="ok">✓</span>' : '<span class="miss">faltando</span>'}</div>
      <div class="thumbs">${files.map(thumbHTML).join('')}</div>
      <div class="slot-actions"><label class="btn small">📷 Foto<input type="file" accept="image/*" capture="environment" data-input="attach" data-slot="doc" hidden></label><label class="btn small ghost">Arquivo / PDF<input type="file" accept="image/*,application/pdf" multiple data-input="attach" data-slot="doc" hidden></label></div>
    </div>
    <div class="sheet-actions">${F.id ? '<button class="btn danger" data-action="del-doc">Excluir</button>' : ''}<button class="btn primary grow" data-action="save-doc">Salvar</button></div>
  `);
}
async function saveDoc() {
  if (!F.name.trim()) return toast('Dê um nome ao documento.');
  for (const id of F.removed) await deleteFile(id);
  const atts = F.attachments.filter(a => !F.removed.includes(a.id));
  for (const p of F.pending) { const meta = await saveFile(p.blob, p.name); atts.push({ ...meta, slot: 'doc' }); URL.revokeObjectURL(p.url); }
  const rec = { id: F.id || uid(), name: F.name.trim(), category: F.category, date: F.date, keepForever: !!F.keepForever, discardAfter: F.keepForever ? '' : F.discardAfter, notes: F.notes, attachments: atts, updatedAt: Date.now() };
  await dbPut('docs', rec); await loadAll(); markDirty(); closeSheet(); rerender(); toast('Documento salvo ✓');
}
async function deleteDoc() {
  if (!confirm('Excluir este documento e os arquivos dele? Não dá para desfazer.')) return;
  const d = S.docs.find(x => x.id === F.id);
  for (const a of d.attachments || []) await deleteFile(a.id);
  await dbDel('docs', d.id); await loadAll(); markDirty(); closeSheet(); rerender();
}

/* ---------- Revisão de descarte ---------- */
function reviewDiscard() {
  const items = vencidos();
  F = { kind: 'discard', sel: new Set() };
  openSheet(`
    <div class="sheet-head"><button class="icon-btn" data-action="close-sheet">✕</button><h2>Pode descartar</h2><span></span></div>
    <p class="muted">Itens que já passaram do prazo de guarda. Nada é apagado sem você marcar e confirmar.</p>
    ${items.length ? items.map(i => `<label class="row check-row"><input type="checkbox" data-input="disc" data-id="${i.id}"><span class="row-main"><b>${esc(i.type ? tituloDe(i) : i.name)}</b><small>${fmtDate(i.date)} · prazo até ${fmtDate(i.discardAfter)}</small></span>${i.amount ? `<b>${money(i.amount)}</b>` : ''}</label>`).join('') + '<button class="btn danger full" data-action="do-discard">Apagar os marcados</button>' : emptyState('Nada para descartar. Tudo dentro do prazo.')}
  `);
}
async function doDiscard() {
  if (!F.sel.size) return toast('Marque o que quer apagar.');
  if (!confirm(`Apagar ${F.sel.size} item(ns) e os comprovantes deles de vez? Não dá para desfazer.`)) return;
  for (const id of F.sel) {
    const e = S.entries.find(x => x.id === id), d = S.docs.find(x => x.id === id), it = e || d;
    for (const a of it.attachments || []) await deleteFile(a.id);
    await dbDel(e ? 'entries' : 'docs', id);
  }
  await loadAll(); markDirty(); closeSheet(); rerender(); toast('Apagado.');
}

/* ---------- Relatórios: CSV e impressão ---------- */
function exportCSV() {
  const list = periodEntries().sort((a, b) => a.date.localeCompare(b.date));
  const rows = [['Data', 'Tipo', 'Valor', 'De onde veio / Com o que foi', 'Natureza', 'Motivo', 'Para que foi', 'Evento', 'Comprovantes', 'Chave NFC-e']];
  for (const e of list) rows.push([fmtDate(e.date), e.type === 'in' ? 'Entrada' : 'Saída', (e.amount / 100).toFixed(2).replace('.', ','), e.type === 'in' ? origemDe(e.origin)?.label : categoriaDe(e.category)?.label, NATUREZAS[natDe(e)].label, e.motivo, e.paraQue, S.events.find(v => v.id === e.eventId)?.name || '', (e.attachments || []).length, e.nfce?.chave || '']);
  const cell = c => { let t = String(c ?? ''); if (/^[=+\-@\t\r]/.test(t) && !/^-?\d+([.,]\d+)?$/.test(t)) t = "'" + t; return `"${t.replace(/"/g, '""')}"`; };
  const csv = '\ufeff' + rows.map(r => r.map(cell).join(';')).join('\r\n');
  const name = `lancamentos-${CFG.id}-${S.repMode === 'mes' ? S.month : S.repYear}.csv`;
  shareOrDownload(new Blob([csv], { type: 'text/csv' }), name);
}
async function printPack(list, title, subtitle) {
  list = [...list].sort((a, b) => a.date.localeCompare(b.date));
  const r = resumo(list);
  let html = `<div class="p-head"><h1>${esc(title)}</h1><p>${esc(subtitle)} · ${esc(CFG.owner)} · gerado em ${new Date().toLocaleDateString('pt-BR')}</p></div>
  <table class="p-sum"><tr><td>Entradas</td><td>${money(r.in)}</td><td>Saídas</td><td>${money(r.out)}</td></tr>
  <tr><td>Renda tributável</td><td>${money(r.trib)}</td><td>Isento</td><td>${money(r.isento)}</td></tr>
  <tr><td>Reembolso / racha</td><td>${money(r.reembolso)}</td><td>Não é renda</td><td>${money(r.naoRenda)}</td></tr>
  <tr><td>Revisar</td><td>${money(r.revisar)}</td><td>Saldo</td><td>${money(r.in - r.out)}</td></tr></table>
  <table class="p-list"><thead><tr><th>Data</th><th>Descrição</th><th>Natureza</th><th>Valor</th></tr></thead><tbody>
  ${list.map(e => `<tr><td>${fmtDate(e.date)}</td><td>${esc(tituloDe(e))}${e.paraQue ? `<br><small>${esc(e.paraQue)}</small>` : ''}</td><td>${NATUREZAS[natDe(e)].short}</td><td class="${e.type}">${e.type === 'in' ? '+' : '−'}${money(e.amount)}</td></tr>`).join('')}
  </tbody></table><h2 class="p-break">Comprovantes</h2>`;
  for (const e of list) {
    const atts = e.attachments || [];
    if (!atts.length && !e.nfce) continue;
    html += `<div class="p-item"><b>${fmtDate(e.date)} · ${esc(tituloDe(e))} · ${money(e.amount)}</b>${e.nfce ? `<p>NFC-e chave ${esc(e.nfce.chave)}</p>` : ''}<div class="p-imgs">`;
    for (const a of atts) {
      if (a.mime.startsWith('image/')) { const u = await fullURL(a.id) || await fileURL(a.id); html += `<figure><img src="${u}"><figcaption>${a.slot === 'nota' ? 'Nota' : a.slot === 'pagamento' ? 'Pagamento' : 'Comprovante'}</figcaption></figure>`; }
      else html += `<p class="p-pdf">PDF anexado: ${esc(a.name)} (está no app e no backup)</p>`;
    }
    html += '</div></div>';
  }
  const p = $('#print'); p.innerHTML = html;
  await Promise.all($$('img', p).map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; })));
  document.body.classList.add('printing');
  setTimeout(() => { window.print(); setTimeout(() => { document.body.classList.remove('printing'); p.innerHTML = ''; }, 500); }, 100);
}


/* ---------- Relatório completo para o contador ---------- */
async function printFull() {
  const list = periodEntries().sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt || 0) - (b.createdAt || 0));
  if (!list.length && !S.docs.length) return toast('Nada para relatar neste período.');
  toast('Montando o relatório…', 8000);
  const r = resumo(list);
  const td = (v, cls = '') => `<td class="${cls}">${v}</td>`;
  const evName = id => S.events.find(v => v.id === id)?.name || '';
  let h = `<div class="p-cover"><h1>Relatório financeiro</h1><p class="p-big">${esc(CFG.owner)}</p><p>${esc(periodLabel())}</p>
  <p>Gerado em ${new Date().toLocaleString('pt-BR')} pelo app ${esc(CFG.name)}</p></div>
  <h2>Como ler este relatório</h2>
  <p>Cada entrada de dinheiro foi classificada pela origem informada por ${esc(CFG.owner)}:</p>
  <ul class="p-legend">
   <li><b>Renda tributável</b>: salário, alunos do reforço, serviços prestados e vendas de negócio próprio.</li>
   <li><b>Isento de IR</b>: pensão alimentícia (com decisão judicial ou acordo), venda de bens usados, presentes e ajuda da família.</li>
   <li><b>Reembolso / racha</b>: dinheiro recebido para pagar algo do grupo ou devolver um gasto. Não é renda; os gastos ligados estão no mesmo evento.</li>
   <li><b>Não é renda</b>: transferências entre o casal e empréstimos recebidos.</li>
   <li><b>Revisar</b>: entradas que ${esc(CFG.owner)} não soube classificar e pede que o contador avalie.</li>
  </ul>
  <p class="p-small">Os valores e as classificações foram lançados pelo próprio usuário no app. Os comprovantes de cada lançamento estão no fim do relatório.</p>
  <h2>Resumo do período</h2>
  <table class="p-sum">
   <tr><td>Total de entradas</td><td>${money(r.in)}</td><td>Total de saídas</td><td>${money(r.out)}</td></tr>
   <tr><td>Renda tributável</td><td>${money(r.trib)}</td><td>Isento de IR</td><td>${money(r.isento)}</td></tr>
   <tr><td>Reembolso / racha</td><td>${money(r.reembolso)}</td><td>Não é renda</td><td>${money(r.naoRenda)}</td></tr>
   <tr><td>A revisar</td><td>${money(r.revisar)}</td><td>Saldo</td><td>${money(r.in - r.out)}</td></tr>
   <tr><td>Lançamentos</td><td>${list.length}</td><td>Com comprovante completo</td><td>${list.filter(e => !faltando(e).length).length}</td></tr>
  </table>`;

  // mês a mês
  const months = [...new Set(list.map(e => monthKey(e.date)))].sort();
  if (months.length) {
    h += `<h2>Mês a mês</h2><table class="p-list"><thead><tr><th>Mês</th><th>Entradas</th><th>Tributável</th><th>Isento</th><th>Reembolso</th><th>Não é renda</th><th>Revisar</th><th>Saídas</th></tr></thead><tbody>`;
    for (const m of months) {
      const mr = resumo(list.filter(e => monthKey(e.date) === m));
      const [y, mm] = m.split('-');
      h += `<tr>${td(MESES[+mm - 1].slice(0, 3) + '/' + y)}${td(money(mr.in))}${td(money(mr.trib) + (mr.trib > LIMITE_IR_MES ? ' ⚠' : ''), mr.trib > LIMITE_IR_MES ? 'warn' : '')}${td(money(mr.isento))}${td(money(mr.reembolso))}${td(money(mr.naoRenda))}${td(money(mr.revisar))}${td(money(mr.out))}</tr>`;
    }
    h += `</tbody></table><p class="p-small">⚠ = renda tributável acima de ${money(LIMITE_IR_MES)} no mês (referência da faixa de isenção mensal do IR).</p>`;
  }

  // reforço por ano
  const anos = [...new Set(list.map(e => e.date.slice(0, 4)))].sort();
  const refRows = anos.map(y => [y, list.filter(e => e.type === 'in' && origemDe(e.origin)?.nano && e.date.startsWith(y)).reduce((s, e) => s + e.amount, 0)]).filter(x => x[1]);
  if (refRows.length) {
    h += `<h2>Reforço escolar por ano</h2><table class="p-list"><thead><tr><th>Ano</th><th>Recebido de alunos</th><th>Teto do nanoempreendedor (2027)</th></tr></thead><tbody>${refRows.map(([y, v]) => `<tr>${td(y)}${td(money(v), v > LIMITE_NANO_ANO ? 'warn' : '')}${td(money(LIMITE_NANO_ANO))}</tr>`).join('')}</tbody></table>`;
  }

  // origens e categorias
  const byOrig = {}, byCat = {};
  for (const e of list) { if (e.type === 'in') byOrig[e.origin] = (byOrig[e.origin] || 0) + e.amount; else byCat[e.category] = (byCat[e.category] || 0) + e.amount; }
  h += `<h2>De onde veio o dinheiro</h2><table class="p-list"><thead><tr><th>Origem</th><th>Classificação</th><th>Total</th></tr></thead><tbody>${Object.entries(byOrig).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<tr>${td(esc(origemDe(k)?.label || k))}${td(NATUREZAS[origemDe(k)?.nat || 'revisar'].label)}${td(money(v))}</tr>`).join('') || '<tr><td colspan="3">Sem entradas</td></tr>'}</tbody></table>`;
  h += `<h2>Para onde foi o dinheiro</h2><table class="p-list"><thead><tr><th>Categoria</th><th>Total</th></tr></thead><tbody>${Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<tr>${td(esc(categoriaDe(k)?.label || k))}${td(money(v))}</tr>`).join('') || '<tr><td colspan="2">Sem saídas</td></tr>'}</tbody></table>`;

  // pontos de atenção
  const att = [];
  const rev = list.filter(e => natDe(e) === 'revisar');
  if (rev.length) att.push(`<b>${rev.length} entrada(s) para revisar</b>, somando ${money(rev.reduce((s, e) => s + e.amount, 0))}: ${rev.map(e => `${fmtDate(e.date)} ${esc(tituloDe(e))} (${money(e.amount)})`).join('; ')}.`);
  const sem = list.filter(e => faltando(e).length);
  if (sem.length) att.push(`<b>${sem.length} lançamento(s) sem comprovante completo</b>: ${sem.slice(0, 40).map(e => `${fmtDate(e.date)} ${esc(tituloDe(e))}`).join('; ')}${sem.length > 40 ? '…' : ''}.`);
  if (list.some(e => e.origin === 'pensao') && !S.docs.some(d => d.category === 'pensao' && (d.attachments || []).length)) att.push('<b>Há pensão alimentícia lançada, mas nenhum documento da pensão</b> (decisão ou acordo) foi guardado no app.');
  const over = months.filter(m => resumo(list.filter(e => monthKey(e.date) === m)).trib > LIMITE_IR_MES);
  if (over.length) att.push(`<b>Renda tributável acima de ${money(LIMITE_IR_MES)}</b> em: ${over.map(m => MESES[+m.slice(5) - 1] + '/' + m.slice(0, 4)).join(', ')}.`);
  const emp = list.filter(e => e.origin === 'emprestimo');
  if (emp.length) att.push(`<b>${emp.length} empréstimo(s) recebido(s)</b>, somando ${money(emp.reduce((s, e) => s + e.amount, 0))}.`);
  const big = list.filter(e => e.origin === 'presente' && e.amount >= 1000000);
  if (big.length) att.push(`<b>Doação(ões) de valor alto</b>: ${big.map(e => `${fmtDate(e.date)} ${money(e.amount)}`).join('; ')}. Verificar ITCMD.`);
  h += `<h2>Pontos de atenção</h2>${att.length ? `<ul>${att.map(a => `<li>${a}</li>`).join('')}</ul>` : '<p>Nenhum ponto de atenção encontrado.</p>'}`;

  // eventos
  const evIds = [...new Set(list.map(e => e.eventId).filter(Boolean))];
  if (evIds.length) {
    h += `<h2>Eventos (rateios e vaquinhas)</h2><table class="p-list"><thead><tr><th>Evento</th><th>Data</th><th>Entrou</th><th>Saiu</th><th>Saldo</th><th>Observações</th></tr></thead><tbody>`;
    for (const id of evIds) { const v = S.events.find(x => x.id === id); const t = resumo(list.filter(e => e.eventId === id)); h += `<tr>${td(esc(v?.name || ''))}${td(v?.date ? fmtDate(v.date) : '')}${td(money(t.in))}${td(money(t.out))}${td(money(t.in - t.out))}${td(esc(v?.notes || ''))}</tr>`; }
    h += `</tbody></table>`;
  }

  // documentos
  if (S.docs.length) {
    h += `<h2>Documentos guardados</h2><table class="p-list"><thead><tr><th>Documento</th><th>Tipo</th><th>Data</th><th>Arquivos</th><th>Observações</th></tr></thead><tbody>${S.docs.map(d => `<tr>${td(esc(d.name))}${td(esc(DOC_CATS.find(c => c.k === d.category)?.label || ''))}${td(d.date ? fmtDate(d.date) : '')}${td((d.attachments || []).length)}${td(esc(d.notes || ''))}</tr>`).join('')}</tbody></table>`;
  }

  // lista completa
  h += `<h2 class="p-break">Todos os lançamentos</h2><table class="p-list p-tiny"><thead><tr><th>Nº</th><th>Data</th><th>Tipo</th><th>Origem / categoria</th><th>Classificação</th><th>Descrição</th><th>Evento</th><th>Valor</th><th>Compr.</th></tr></thead><tbody>`;
  list.forEach((e, i) => {
    const desc = [esc(e.motivo), e.paraQue ? `<small>${esc(e.paraQue)}</small>` : '', e.nfce?.chave ? `<small>NFC-e ${esc(e.nfce.chave)}</small>` : ''].filter(Boolean).join('<br>');
    h += `<tr>${td(i + 1)}${td(fmtDate(e.date))}${td(e.type === 'in' ? 'Entrada' : 'Saída')}${td(esc(e.type === 'in' ? origemDe(e.origin)?.label : categoriaDe(e.category)?.label))}${td(NATUREZAS[natDe(e)].short)}${td(desc)}${td(esc(evName(e.eventId)))}${td((e.type === 'in' ? '+' : '−') + money(e.amount), e.type)}${td(faltando(e).length ? 'falta' : 'ok')}</tr>`;
  });
  h += `</tbody></table>`;

  // anexos
  h += `<h2 class="p-break">Comprovantes</h2><p class="p-small">O número entre colchetes é o mesmo da lista de lançamentos.</p>`;
  let i = 0;
  for (const e of list) {
    i++;
    const atts = e.attachments || [];
    if (!atts.length && !e.nfce) continue;
    h += `<div class="p-item"><b>[${i}] ${fmtDate(e.date)} · ${esc(tituloDe(e))} · ${money(e.amount)}</b>${e.nfce ? `<p>Nota eletrônica (NFC-e), chave ${esc(e.nfce.chave)}${e.nfce.url ? ' · consulta: ' + esc(e.nfce.url) : ''}</p>` : ''}<div class="p-imgs">`;
    for (const a of atts) {
      if (a.mime.startsWith('image/')) { const u = await fullURL(a.id) || await fileURL(a.id); if (u) h += `<figure><img src="${u}"><figcaption>${a.slot === 'nota' ? 'Nota / cupom' : a.slot === 'pagamento' ? 'Comprovante de pagamento' : 'Comprovante de recebimento'}</figcaption></figure>`; }
      else h += `<p class="p-pdf">Arquivo PDF anexado: ${esc(a.name)} (enviado à parte)</p>`;
    }
    h += '</div></div>';
  }
  const docAtts = S.docs.filter(d => (d.attachments || []).length);
  if (docAtts.length) {
    h += `<h2 class="p-break">Arquivos dos documentos</h2>`;
    for (const d of docAtts) {
      h += `<div class="p-item"><b>${esc(d.name)}</b><div class="p-imgs">`;
      for (const a of d.attachments) {
        if (a.mime.startsWith('image/')) { const u = await fullURL(a.id) || await fileURL(a.id); if (u) h += `<figure><img src="${u}"></figure>`; }
        else h += `<p class="p-pdf">Arquivo PDF: ${esc(a.name)} (enviado à parte)</p>`;
      }
      h += '</div></div>';
    }
  }
  h += `<p class="p-small p-foot">Relatório gerado automaticamente a partir dos dados lançados no app ${esc(CFG.name)}. Não substitui a análise de um profissional de contabilidade.</p>`;

  const p = $('#print'); p.innerHTML = h;
  await Promise.all($$('img', p).map(im => im.complete ? 0 : new Promise(res => { im.onload = im.onerror = res; })));
  document.body.classList.add('printing');
  const old = document.title; document.title = `relatorio-${CFG.id}-${S.repMode === 'mes' ? S.month : S.repMode === 'ano' ? S.repYear : 'completo'}`;
  setTimeout(() => { window.print(); setTimeout(() => { document.body.classList.remove('printing'); p.innerHTML = ''; document.title = old; }, 800); }, 150);
}

/* ---------- Backup em arquivo ---------- */
const blobToB64 = b => new Promise(r => { const fr = new FileReader(); fr.onload = () => r(String(fr.result).split(',')[1]); fr.readAsDataURL(b); });
const b64ToBlob = (b64, type) => { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Blob([u], { type }); };
async function buildData(withFiles) {
  const data = { app: 'cofre-comprovantes', owner: CFG.owner, version: 1, exportedAt: new Date().toISOString(), entries: S.entries, events: S.events, docs: S.docs };
  if (withFiles) { data.files = []; for (const f of await dbAll('files')) if (f.blob && !f.thumbOnly) data.files.push({ id: f.id, name: f.name, mime: f.mime, data: await blobToB64(f.blob) }); }
  return data;
}
async function shareOrDownload(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
async function exportBackup() {
  toast('Gerando backup…');
  const data = await buildData(true);
  await shareOrDownload(new Blob([JSON.stringify(data)], { type: 'application/json' }), `backup-${CFG.id}-${today()}.json`);
}
const okId = x => typeof x === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(x);
const okDate = x => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x);
// Limpa registros vindos de backup/Drive antes de guardar (evita dados adulterados)
function cleanRec(store, r) {
  if (!r || typeof r !== 'object' || !okId(r.id)) return null;
  r = { ...r };
  if (store === 'entries') {
    if (!okDate(r.date) || !['in', 'out'].includes(r.type) || !Number.isFinite(r.amount)) return null;
    r.amount = Math.round(Math.abs(r.amount));
    if (r.eventId && !okId(r.eventId)) r.eventId = null;
    if (!okDate(r.discardAfter)) r.discardAfter = descarteDe(r.date);
    r.nfce = r.nfce ? { chave: String(r.nfce.chave || '').replace(/\D/g, '').slice(0, 44), url: /^https?:\/\//i.test(r.nfce.url || '') ? String(r.nfce.url).slice(0, 500) : '' } : null;
  } else {
    if (r.date && !okDate(r.date)) r.date = '';
    if (r.discardAfter && !okDate(r.discardAfter)) r.discardAfter = '';
  }
  for (const k of ['motivo', 'paraQue', 'name', 'notes']) if (k in r) r[k] = String(r[k] ?? '').slice(0, 2000);
  r.attachments = (Array.isArray(r.attachments) ? r.attachments : []).filter(a => a && okId(a.id)).map(a => ({
    id: a.id, name: String(a.name || 'arquivo').slice(0, 200), mime: /^[\w.+-]+\/[\w.+-]+$/.test(a.mime || '') ? a.mime : 'application/octet-stream',
    size: Number(a.size) || 0, slot: ['comprovante', 'nota', 'pagamento', 'doc'].includes(a.slot) ? a.slot : (store === 'docs' ? 'doc' : 'comprovante'),
    ...(/^[A-Za-z0-9_-]{10,100}$/.test(a.driveId || '') ? { driveId: a.driveId } : {}),
  }));
  return r;
}
async function mergeData(data, getFile) {
  let n = 0;
  for (const [store, key] of [['entries', 'entries'], ['events', 'events'], ['docs', 'docs']]) {
    for (const raw of (Array.isArray(data[key]) ? data[key] : []).slice(0, 50000)) {
      const rec = cleanRec(store, raw); if (!rec) continue;
      const cur = await dbGet(store, rec.id);
      if (!cur || (rec.updatedAt || 0) > (cur.updatedAt || 0)) { await dbPut(store, rec); n++; }
      for (const a of rec.attachments || []) if (!(await dbGet('files', a.id))) { const f = await getFile(a); if (f) await dbPut('files', f); }
    }
  }
  return n;
}
async function importBackup(file) {
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== 'cofre-comprovantes') return toast('Este arquivo não é um backup do app.');
    const files = new Map((data.files || []).map(f => [f.id, f]));
    const n = await mergeData(data, async a => { const f = files.get(a.id); return f && /^(image\/[\w.+-]+|application\/pdf)$/.test(f.mime || '') ? { id: f.id, name: f.name, mime: f.mime, size: 0, blob: b64ToBlob(f.data, f.mime), driveId: null } : null; });
    await loadAll(); rerender(); toast(`Backup importado: ${n} registro(s) novo(s) ou atualizado(s).`);
  } catch (e) { console.error(e); toast('Não consegui ler o backup.'); }
}

/* ---------- Google Drive (pelo porteiro Apps Script) ---------- */
let syncing = false, syncTimer = null;
function markDirty() { setting('dirty', '1'); scheduleSync(3000); }
const driveReady = () => !!(SESSION.user && setting('token'));
function scheduleSync(ms = 3000) { clearTimeout(syncTimer); syncTimer = setTimeout(() => syncNow(true), ms); }
async function scriptCall(action, payload = {}) {
  const r = await fetch(SCRIPT_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ user: SESSION.user, token: setting('token'), action, ...payload }) });
  const j = await r.json();
  if (!j.ok) {
    if (/senha/.test(j.error || '')) { // senha trocada no script: pede de novo
      localStorage.removeItem('cofre:verifier:' + SESSION.user); setting('token', null); SESSION.user = null;
      showLogin(CFG.owner, 'A senha mudou. Entre de novo com a senha nova.');
    }
    throw new Error(j.error || 'erro no Drive');
  }
  return j;
}
function pendingUploads() {
  let n = 0;
  for (const it of [...S.entries, ...S.docs]) for (const a of it.attachments || []) if (!a.driveId) n++;
  return n;
}
function driveCard(days) {
  if (!driveReady()) return `<div class="card alert soft"><b>☁ Drive ainda não ligado neste celular</b><span>Saia e entre de novo com internet para ligar</span></div>`;
  const pend = pendingUploads();
  if (pend) return `<button class="card alert soft" data-action="drive-sync"><b>⏳ ${pend} arquivo${pend > 1 ? 's' : ''} esperando para subir ao Drive</b><span>${navigator.onLine ? 'Enviando… toque para tentar agora' : 'Sobe sozinho quando voltar a internet'}</span></button>`;
  if (days !== null && days >= 7) return `<button class="card alert" data-action="drive-sync"><b>Sem falar com o Drive há ${days} dias</b><span>Toque para enviar</span></button>`;
  return `<div class="card cloud-ok"><b>☁ Tudo salvo no Google Drive</b></div>`;
}
const SLOT_NAME = { comprovante: 'comprovante', nota: 'nota', pagamento: 'pagamento', doc: 'arquivo' };
function drivePlace(att, owner) {
  const ext = (att.name.match(/\.[a-z0-9]{2,5}$/i)?.[0] || (att.mime === 'application/pdf' ? '.pdf' : '.jpg')).toLowerCase();
  const tag = ` [${att.id.slice(0, 8)}]`;
  const clean = t => String(t || '').replace(/[\\/:*?"<>|]/g, '-').trim().slice(0, 60);
  if (owner.type) {
    const [y, m] = owner.date.split('-');
    const label = owner.type === 'in' ? origemDe(owner.origin)?.label : categoriaDe(owner.category)?.label;
    const name = `${owner.date} - ${owner.type === 'in' ? 'Entrada' : 'Saída'} - ${clean(owner.motivo || label)} - ${money(owner.amount).replace(/\s/g, ' ')} - ${SLOT_NAME[att.slot] || 'arquivo'}${tag}${ext}`;
    return { path: [y, `${m} - ${MESES[+m - 1]}`], name };
  }
  const cat = DOC_CATS.find(c => c.k === owner.category)?.label || 'Outros';
  return { path: ['Documentos', clean(cat)], name: `${clean(owner.name)}${owner.date ? ' - ' + owner.date : ''}${tag}${ext}` };
}
async function makeThumb(blob) {
  try {
    const bmp = await createImageBitmap(blob); const sc = Math.min(1, 320 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise(r => c.toBlob(r, 'image/jpeg', 0.6));
  } catch { return null; }
}
function enrichedData() {
  const entries = S.entries.map(e => ({ ...e, label: e.type === 'in' ? origemDe(e.origin)?.label : categoriaDe(e.category)?.label, natureza: NATUREZAS[natDe(e)].label }));
  return { app: 'cofre-comprovantes', owner: CFG.owner, version: 2, exportedAt: new Date().toISOString(), entries, events: S.events, docs: S.docs };
}
async function syncNow(silent = true) {
  if (!driveReady()) { if (!silent) toast('Configure o Drive em Mais › Configurações.'); return; }
  if (!navigator.onLine) { if (!silent) toast('Sem internet. Sobe sozinho quando voltar.'); return; }
  if (syncing) return; syncing = true;
  let up = 0, failed = 0;
  try {
    if (!silent) toast('Enviando para o Drive…', 15000);
    const dels = JSON.parse(setting('driveDeletes') || '[]');
    for (const id of [...dels]) { await scriptCall('delete', { driveId: id }); dels.splice(dels.indexOf(id), 1); setting('driveDeletes', dels.length ? JSON.stringify(dels) : null); }
    const delLocal = setting('deleteLocal') !== '0';
    for (const store of ['entries', 'docs']) {
      for (const it of (store === 'entries' ? S.entries : S.docs)) {
        let changed = false;
        for (const a of it.attachments || []) {
          if (a.driveId) continue;
          const f = await dbGet('files', a.id); if (!f?.blob) continue;
          try {
            const place = drivePlace(a, it);
            const r = await scriptCall('upload', { fileId: a.id, name: place.name, path: place.path, mime: f.mime, data: await blobToB64(f.blob) });
            a.driveId = r.driveId; f.driveId = r.driveId; changed = true; up++;
            if (delLocal) {
              const thumb = f.mime.startsWith('image/') ? await makeThumb(f.blob) : null;
              f.blob = thumb; f.thumbOnly = true; f.size = thumb?.size || 0;
              const old = urlCache.get(a.id); if (old) { URL.revokeObjectURL(old); urlCache.delete(a.id); }
            }
            await dbPut('files', f);
          } catch (e) { failed++; console.warn('upload', e); }
        }
        if (changed) { it.updatedAt = Date.now(); await dbPut(store, it); }
      }
    }
    if (up || setting('dirty')) { await scriptCall('saveData', { data: JSON.stringify(enrichedData()) }); setting('dirty', null); }
    setting('lastSync', String(Date.now()));
    if (!silent || up) toast(failed ? `Subiram ${up}, ${failed} vão tentar de novo.` : up ? `☁ ${up} arquivo${up > 1 ? 's' : ''} salvo${up > 1 ? 's' : ''} no Drive` : '☁ Tudo salvo no Drive');
  } catch (e) {
    console.warn(e); if (!silent) toast('Não consegui falar com o Drive: ' + e.message, 5000);
  } finally {
    syncing = false;
    await loadAll();
    if (!$('#sheet').classList.contains('open')) rerender();
  }
}
async function driveTest() {
  toast('Testando…', 8000);
  try {
    const r = await scriptCall('ping');
    const q = r.quota ? ` · usando ${fmtBytes(r.quota.used)} de ${fmtBytes(r.quota.limit)}` : '';
    const el = $('#drive-info'); if (el) el.textContent = `Conectado à conta ${r.email}${q}`;
    toast('Conectado ✓');
  } catch (e) { toast('Falhou: ' + e.message, 5000); }
}
async function driveRestore() {
  if (!driveReady()) return toast('Configure o Drive primeiro.');
  if (!confirm('Buscar os lançamentos salvos no Drive e juntar com os deste celular? As fotos ficam no Drive e abrem quando você tocar nelas.')) return;
  toast('Buscando no Drive…', 10000);
  try {
    const r = await scriptCall('getData');
    if (!r.data) return toast('Nada encontrado no Drive ainda.');
    const n = await mergeData(JSON.parse(r.data), async () => null);
    await loadAll(); rerender(); toast(`Restaurado: ${n} registro(s).`);
  } catch (e) { toast('Falhou: ' + e.message, 5000); }
}
window.addEventListener('online', () => scheduleSync(1500));
setInterval(() => { if (pendingUploads() || setting('dirty')) syncNow(true); }, 60000);

/* ---------- Entrada (Henrique ou Paula, senha conferida pelo script do Google) ---------- */
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const sha256hex = async t => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)));
async function pbkdf2hex(pass, salt) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 150000 }, k, 256));
}
const lockLeft = () => Math.max(0, Number(gset('lockUntil') || 0) - Date.now());
function registerFail() {
  const n = Number(gset('fails') || 0) + 1; gset('fails', String(n));
  if (n >= 5) gset('lockUntil', String(Date.now() + (n >= 10 ? 300 : 30) * 1000));
  return n;
}
let loginUser = null;
function showLogin(pre, msg) {
  loginUser = pre && PROFILES[pre] ? pre : null;
  const l = $('#lock');
  l.innerHTML = `<div class="lock-inner login">
    <div class="lock-art"></div>
    <h2>Quem está entrando?</h2>
    <div class="who">${Object.keys(PROFILES).map(u => `<button class="who-btn ${loginUser === u ? 'on' : ''}" data-action="who" data-u="${u}">${u}</button>`).join('')}</div>
    <div class="pass-row"><input id="login-pass" type="password" placeholder="Senha" autocomplete="current-password" ${loginUser ? '' : 'disabled'}><button class="eye" data-action="toggle-pass" aria-label="Mostrar senha">👁</button></div>
    <button class="btn full" data-action="login-go" ${loginUser ? '' : 'disabled'}>Entrar</button>
    <p id="login-msg" class="muted small">${esc(msg || '')}</p>
  </div>`;
  l.classList.add('open');
  const i = $('#login-pass');
  i.addEventListener('keydown', e => { if (e.key === 'Enter') loginSubmit(); });
  if (loginUser) setTimeout(() => i.focus(), 50);
}
function loginPick(u) { showLogin(u); }
let loggingIn = false;
async function loginSubmit() {
  if (loggingIn || !loginUser) return;
  const msg = t => { const m = $('#login-msg'); if (m) m.textContent = t; };
  const left = lockLeft();
  if (left) return msg(`Muitas tentativas erradas. Espere ${Math.ceil(left / 1000)} segundos.`);
  const pass = $('#login-pass').value;
  if (!pass) return msg('Digite a senha.');
  loggingIn = true; msg('Conferindo…');
  try {
    const user = loginUser, vkey = 'cofre:verifier:' + user;
    const token = await sha256hex(`cofre-v1|${user}|${pass}`);
    const stored = JSON.parse(localStorage.getItem(vkey) || 'null');
    let ok = false;
    if (stored) ok = (await pbkdf2hex(pass, stored.salt)) === stored.hash;
    else {
      if (!navigator.onLine) { msg('Primeira vez neste celular: precisa de internet para conferir a senha.'); return; }
      let r;
      try { r = await fetch(SCRIPT_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ user, token, action: 'login' }) }).then(x => x.json()); }
      catch { msg('Não consegui falar com o Google. Confira a internet.'); return; }
      ok = !!r.ok;
      if (r.bloqueado) { msg('Bloqueado no servidor por muitas tentativas erradas. Espere 15 minutos.'); return; }
      if (ok) { const salt = hex(crypto.getRandomValues(new Uint8Array(16))); localStorage.setItem(vkey, JSON.stringify({ salt, hash: await pbkdf2hex(pass, salt) })); }
    }
    if (!ok) {
      const n = registerFail();
      return msg(lockLeft() ? `Senha errada. Bloqueado por ${Math.ceil(lockLeft() / 1000)} segundos.` : `Senha errada.${n >= 3 ? ` Mais ${5 - n} tentativa(s) antes de bloquear.` : ''}`);
    }
    gset('fails', null); gset('lockUntil', null);
    await startSession(user, token, !stored);
  } finally { loggingIn = false; }
}
function applyTheme() {
  const link = $('#theme-css');
  const want = CFG.folder === window.APP_CONFIG.folder ? 'theme.css' : `../${CFG.folder}/theme.css`;
  if (link && link.getAttribute('href') !== want) link.setAttribute('href', want);
  document.body.className = 'theme-' + CFG.theme;
  $('meta[name=theme-color]')?.setAttribute('content', CFG.color);
  document.title = CFG.name;
}
async function startSession(user, token, firstTime) {
  if (DB && CFG.owner !== user) { DB.close(); DB = null; }
  CFG = { ...CFG, ...PROFILES[user] };
  SESSION.user = user; gset('lastUser', user);
  applyTheme();
  if (!DB) DB = await openDB();
  setting('token', token); setting('scriptUrl', null); setting('scriptKey', null); setting('pinHash', null);
  await loadAll();
  $('#lock').classList.remove('open'); $('#lock').innerHTML = '';
  route();
  checkShareInbox();
  if (firstTime && !S.entries.length && !S.docs.length) {
    try {
      const r = await scriptCall('getData');
      if (r.data) { const n = await mergeData(JSON.parse(r.data), async () => null); await loadAll(); rerender(); if (n) toast(`Bem-vindo de volta! ${n} registro(s) trazidos do Drive.`, 4000); }
    } catch (e) { console.warn(e); }
  }
  scheduleSync(1500);
}

/* ---------- Compartilhar do app do banco (Web Share Target) ---------- */
async function checkShareInbox() {
  if (!new URLSearchParams(location.search).has('share') || !('caches' in window)) return;
  history.replaceState(null, '', location.pathname + location.hash);
  const c = await caches.open('share-inbox'); const keys = await c.keys();
  const pending = [];
  for (const k of keys) { const r = await c.match(k); const blob = await r.blob(); if (blob.size > 15 * 1048576 || !/^(image\/|application\/pdf)/.test(blob.type)) { await c.delete(k); continue; } const name = decodeURIComponent(r.headers.get('X-Name') || 'comprovante'); pending.push({ blob, name }); await c.delete(k); }
  if (!pending.length) return;
  F = newEntryState(); F.kind = 'entry';
  for (const p of pending) { const b = await compressImage(p.blob); F.pending.push({ tmp: uid(), slot: 'comprovante', blob: b, name: p.name, url: URL.createObjectURL(b) }); }
  drawEntry(); toast('Comprovante recebido. Preencha o lançamento.');
}

/* ---------- Eventos de interface ---------- */
document.addEventListener('click', async ev => {
  const el = ev.target.closest('[data-action]'); if (!el || !el.dataset.action) return;
  const a = el.dataset.action, d = el.dataset;
  switch (a) {
    case 'home-month': case 'list-month': case 'rep-month': S.month = shiftMonth(S.month, +d.d); rerender(); break;
    case 'cal-month': S.calMonth = shiftMonth(S.calMonth, +d.d); S.calDay = S.calMonth + '-01'; rerender(); break;
    case 'cal-day': S.calDay = d.d; rerender(); break;
    case 'rep-mode': S.repMode = d.m; rerender(); break;
    case 'rep-year': S.repYear += +d.d; rerender(); break;
    case 'filter': S.filter = d.f; rerender(); break;
    case 'go-pend': location.hash = 'lancamentos/pendentes'; break;
    case 'go-config': location.hash = 'config'; break;
    case 'new-entry': openEntry(null, { date: d.date || today(), eventId: d.event || '' }); break;
    case 'edit-entry': openEntry(d.id); break;
    case 'close-sheet': closeSheet(); break;
    case 'f-type': {
      F.type = d.t;
      const remap = x => { if (d.t === 'in') x.slot = 'comprovante'; else if (x.slot === 'comprovante') x.slot = 'pagamento'; };
      F.pending.forEach(remap); F.attachments.forEach(remap); drawEntry(); break;
    }
    case 'f-pick': if (F.type === 'in') { F.origin = d.k; } else F.category = d.k; drawEntry(); break;
    case 'save-entry': saveEntry(); break;
    case 'del-entry': deleteEntry(); break;
    case 'rm-attach': {
      const p = F.pending.findIndex(x => x.tmp === d.id);
      if (p >= 0) { URL.revokeObjectURL(F.pending[p].url); F.pending.splice(p, 1); } else F.removed.push(d.id);
      F.kind === 'doc' ? drawDoc() : drawEntry(); break;
    }
    case 'open-file': openFile(d.id); break;
    case 'close-viewer': $('#viewer').classList.remove('open'); break;
    case 'scan-qr': scanQR(); break;
    case 'stop-scan': stopScan(); break;
    case 'rm-nfce': F.nfce = null; drawEntry(); break;
    case 'new-event': F = null; openEventForm(null); break;
    case 'edit-event': F = null; openEventForm(d.id); break;
    case 'event-back': { const back = F.back; F = back; drawEntry(); break; }
    case 'save-event': saveEvent(); break;
    case 'del-event': deleteEvent(); break;
    case 'open-event': showEvent(d.id); break;
    case 'print-event': { const v = S.events.find(x => x.id === d.id); printPack(S.entries.filter(e => e.eventId === d.id), 'Relatório do evento: ' + v.name, v.date ? fmtDate(v.date) : ''); break; }
    case 'new-doc': openDoc(null); break;
    case 'edit-doc': openDoc(d.id); break;
    case 'd-cat': F.category = d.k; F.keepForever = !!DOC_CATS.find(c => c.k === d.k)?.forever; drawDoc(); break;
    case 'save-doc': saveDoc(); break;
    case 'del-doc': deleteDoc(); break;
    case 'review-discard': reviewDiscard(); break;
    case 'do-discard': doDiscard(); break;
    case 'export-csv': exportCSV(); break;
    case 'print-full': printFull(); break;
    case 'print-pack': printPack(periodEntries(), 'Pacote para o contador', S.repMode === 'mes' ? (MESES[+S.month.slice(5) - 1] + ' ' + S.month.slice(0, 4)) : 'Ano ' + S.repYear); break;
    case 'export-backup': exportBackup(); break;
    case 'drive-sync': syncNow(false); break;
    case 'drive-test': driveTest(); break;
    case 'drive-restore': driveRestore(); break;
    case 'logout': SESSION.user = null; showLogin(null); break;
    case 'who': loginPick(d.u); break;
    case 'login-go': loginSubmit(); break;
    case 'toggle-pass': { const i = $('#login-pass'); i.type = i.type === 'password' ? 'text' : 'password'; break; }
  }
});
document.addEventListener('input', ev => {
  const el = ev.target, k = el.dataset.input; if (!k) return;
  if (k === 'f') { F[el.dataset.k] = el.value; }
  if (k === 'search') { S.q = el.value; clearTimeout(S._qt); S._qt = setTimeout(() => { const pos = el.selectionStart; rerender(); const s = $('.search'); if (s) { s.focus(); s.setSelectionRange(pos, pos); } }, 250); }

});
document.addEventListener('change', async ev => {
  const el = ev.target, k = el.dataset.input; if (!k) return;
  if (k === 'f' && el.dataset.k === 'eventId' && el.value === '__new') { el.value = F.eventId || ''; openEventForm(null); return; }
  if (k === 'f' && F) { F[el.dataset.k] = el.value; if (F.kind === 'entry' && ['eventId', 'amount', 'date'].includes(el.dataset.k)) { const w = $('#warns'); if (w) w.innerHTML = entryWarnings().map(([t, m]) => `<p class="hint ${t}">${esc(m)}</p>`).join(''); } }
  if (k === 'f-check') { F[el.dataset.k] = el.checked; if (F.kind === 'doc') drawDoc(); }

  if (k === 'delete-local') { setting('deleteLocal', el.checked ? '1' : '0'); if (el.checked) scheduleSync(500); }
  if (k === 'attach') {
    for (const file of el.files) {
      if (file.size > 15 * 1048576) { toast('Arquivo muito grande (máx. 15 MB).'); continue; }
      const b = await compressImage(file);
      F.pending.push({ tmp: uid(), slot: el.dataset.slot, blob: b, name: file.name || 'foto.jpg', url: URL.createObjectURL(b) });
    }
    F.kind === 'doc' ? drawDoc() : drawEntry();
  }
  if (k === 'import-backup' && el.files[0]) importBackup(el.files[0]);
  if (k === 'disc') { el.checked ? F.sel.add(el.dataset.id) : F.sel.delete(el.dataset.id); }
});

/* ---------- Início ---------- */
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (SESSION.user && hiddenAt && Date.now() - hiddenAt > 120000) { const u = SESSION.user; SESSION.user = null; showLogin(u); }
});
window.addEventListener('hashchange', route);

async function storageInfo() {
  const el = $('#storage-info'); if (!el || !navigator.storage) return;
  const est = await navigator.storage.estimate();
  const persisted = navigator.storage.persisted ? await navigator.storage.persisted() : false;
  el.textContent = `Usando ${fmtBytes(est.usage || 0)} neste celular. ${persisted ? 'Armazenamento protegido ✓ (o Android não apaga sozinho).' : 'Armazenamento ainda não protegido: instale o app na tela inicial.'}`;
}
new MutationObserver(() => storageInfo()).observe(document.getElementById('view'), { childList: true });

(async function init() {
  if (window.top !== window.self) { document.body.innerHTML = ''; return; } // não roda dentro de outro site
  if (location.hash.startsWith('#setup=')) history.replaceState(null, '', location.pathname + '#inicio');
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
  showLogin(gset('lastUser') || window.APP_CONFIG.owner);
})();
