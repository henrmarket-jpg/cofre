/* Cofre de Comprovantes — núcleo compartilhado pelos dois apps.
   Tudo fica salvo no próprio celular (IndexedDB). Sincronização opcional com o Google Drive. */
'use strict';

const SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbzPtoH8tpysDEmRybTfvgzvPqQQyVVchMv5knBv_QMYIG5oBDCxtqug_StPSxImuYL7/exec';
const PROFILES = {
  Henrique: { id: 'henrique', owner: 'Henrique', name: 'Portal do Casal', db: 'cofre-henrique', theme: 'neon', folder: 'cofre-neon-henrique', color: '#04070a' },
  Paula: { id: 'paula', owner: 'Paula', name: 'Portal do Casal', db: 'cofre-paula', theme: 'sakura', folder: 'cofrinho-sakura-paula', color: '#ffe4ee' },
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
  { k: 'alimentacao', label: 'Alimentação fora' },
  { k: 'contas',    label: 'Contas da casa' },
  { k: 'saude',     label: 'Saúde', cpf: true },
  { k: 'educacao',  label: 'Educação', cpf: true },
  { k: 'transporte',label: 'Moto / transporte' },
  { k: 'casa',      label: 'Casa' },
  { k: 'lazer',     label: 'Lazer' },
  { k: 'roupas',    label: 'Roupas / beleza' },
  { k: 'pets',      label: 'Pets' },
  { k: 'assinaturas', label: 'Assinaturas' },
  { k: 'evento',    label: 'Evento / churrasco' },
  { k: 'dizimo',    label: 'Dízimo / ofertas', noNota: true },
  { k: 'reforco',   label: 'Gasto do reforço' },
  { k: 'impostos',  label: 'INSS / impostos', noNota: true },
  { k: 'fatura',    label: 'Fatura do cartão', nat: 'naoRenda', noNota: true, noGasto: true, noSoma: true },
  { k: 'transfer',  label: 'Transferência entre nós', nat: 'naoRenda', noNota: true, noGasto: true },
  { k: 'emprestimo',label: 'Devolução de empréstimo', nat: 'naoRenda', noNota: true, noGasto: true },
  { k: 'outros',    label: 'Outros' },
];

const PAGAMENTOS = [
  { k: 'pix', label: 'Pix' }, { k: 'debito', label: 'Débito' }, { k: 'credito', label: 'Crédito' },
  { k: 'dinheiro', label: 'Dinheiro' }, { k: 'boleto', label: 'Boleto' },
  { k: 'folha', label: 'Convênio / desconto em folha' }, { k: 'outro', label: 'Outro' },
];
const pagDe = k => PAGAMENTOS.find(p => p.k === k);
const DESCONTOS_HOLERITE = [['INSS', 'impostos'], ['IRRF (imposto de renda)', 'impostos'], ['Vale-transporte', 'transporte'], ['Plano de saúde', 'saude'], ['Outro desconto', 'outros']];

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
// Cartão: dia em que a fatura fecha ("vira"). Compras no crédito depois desse dia entram no mês seguinte.
function cartaoFechaObj() { try { return JSON.parse(setting('cartaoFecha') || 'null'); } catch { return null; } }
function cartaoFecha() { const o = cartaoFechaObj(); const d = Number(o?.d); return d >= 1 && d <= 31 ? d : 0; }
function mesFatura(date, fecha) { const [y, m, d] = date.split('-').map(Number); if (!fecha || d <= fecha) return date.slice(0, 7); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`; }
function mesComp(e, fecha = cartaoFecha()) { return e.type === 'out' && e.payMethod === 'credito' ? mesFatura(e.date, fecha) : monthKey(e.date); }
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
const dbDelRaw = (s, id) => tx(s, 'readwrite', st => st.delete(id));
// Exclusões viram "lápides" sincronizadas, para o outro aparelho também apagar (e não ressuscitar o registro)
function lapides() { try { return JSON.parse(setting('lapides') || '{}'); } catch { return {}; } }
function setLapides(m) { const lim = Date.now() - 120 * 864e5; for (const k in m) if (m[k] < lim) delete m[k]; setting('lapides', JSON.stringify(m)); }
const dbDel = (s, id) => { if (['entries', 'events', 'docs'].includes(s)) { const m = lapides(); m[s + ':' + id] = Date.now(); setLapides(m); } return dbDelRaw(s, id); };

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
const VIEWS = { casal: renderCasal, hub: renderHub, mural: renderMural, compras: renderCompras, tarefas: renderTarefas, inicio: renderHome, lancamentos: renderList, gastos: renderGastos, calendario: renderCalendar, eventos: renderEvents, mais: renderMore, documentos: renderDocs, relatorios: renderReports, config: renderConfig };
function route() {
  if (!DB || !SESSION.user) return;
  const v = (location.hash.slice(1) || 'hub').split('/')[0];
  const fn = VIEWS[v] || renderHub;
  $$('.nav a').forEach(a => a.classList.toggle('active', a.dataset.view === v || (a.dataset.view === 'mais' && ['documentos', 'relatorios', 'config', 'mais', 'eventos', 'calendario'].includes(v)) || (a.dataset.view === 'inicio' && ['lancamentos', 'gastos'].includes(v))));
  // só volta ao topo quando muda de tela; atualizações em segundo plano mantêm a posição
  const mesma = route.ultima === location.hash, y = window.scrollY, vy = $('#view').scrollTop;
  const ae = document.activeElement, foco = mesma && ae && ae.id && $('#view').contains(ae) ? { id: ae.id, v: ae.value, a: ae.selectionStart, b: ae.selectionEnd } : null;
  $('#view').innerHTML = fn();
  if (foco) { const el = document.getElementById(foco.id); if (el) { if (el.value !== foco.v) el.value = foco.v; el.focus({ preventScroll: true }); try { el.setSelectionRange(foco.a, foco.b); } catch {} } }
  if (mesma) { $('#view').scrollTop = vy; if (window.scrollY !== y) window.scrollTo(0, y); }
  else { $('#view').scrollTop = 0; window.scrollTo(0, 0); }
  route.ultima = location.hash;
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
    else if (!categoriaDe(e.category)?.noSoma && !ehParcelado(e)) r.out += e.amount;
  }
  return r;
}
const ehParcelado = e => e.type === 'out' && e.payMethod === 'credito' && (e.parcelas || 1) > 1 && !e.parentId;
function faltando(e) {
  if (e.parentId) return [];
  const slots = (e.attachments || []).map(a => a.slot);
  if (e.type === 'in') return slots.includes('comprovante') || e.semComp ? [] : ['comprovante'];
  const f = [], cat = categoriaDe(e.category);
  if (!cat?.noNota && !slots.includes('nota') && !e.nfce && !e.semNota) f.push('nota');
  const needPay = !e.payMethod || ['pix', 'debito', 'boleto', 'outro'].includes(e.payMethod);
  if (needPay && !slots.includes('pagamento') && !e.semComp) f.push('pagamento');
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
  const mes = S.entries.filter(e => mesComp(e) === S.month);
  const r = resumo(mes);
  const ano = S.month.slice(0, 4);
  const reforcoAno = S.entries.filter(e => e.type === 'in' && e.date.startsWith(ano) && origemDe(e.origin)?.nano).reduce((s, e) => s + e.amount, 0);
  const pend = pendentes().length, venc = vencidos().length;
  const last = setting('lastSync');
  const days = last ? Math.floor((Date.now() - Number(last)) / 86400000) : null;
  return `
  <header class="hero">
    <div class="hero-deco"></div>
    <p class="hello">${CFG.theme === 'neon' ? 'Cofre Neon' : 'Cofrinho Sakura'} · ${esc(CFG.owner)}</p>
    <h1>Finanças</h1>${S.rascunho && !S.share ? `<div class="card rasc-card"><span>📝 Lançamento em montagem: <b>${rascunhoResumo(S.rascunho)}</b></span><div class="chips wrap"><button class="chip on" data-action="rasc-continuar">Continuar</button><button class="chip" data-action="rasc-descartar">Descartar</button></div></div>` : ''}
  </header>
  ${accountCard()}
  <div class="quick"><a class="chip" href="#lancamentos">≡ Lançamentos</a><a class="chip" href="#gastos">◔ Gastos</a><a class="chip" href="#calendario">▦ Calendário</a><a class="chip" href="#relatorios">▥ Relatórios</a><a class="chip" href="#casal">👫 Casal</a></div>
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
  ${(() => { const fp = S.entries.filter(e => e.payMethod === 'folha' && e.folhaStatus !== 'descontado'); return fp.length ? `<div class="card alert soft"><b>Convênio a descontar: ${money(fp.reduce((s, e) => s + e.amount, 0))}</b><span>${fp.length} compra${fp.length > 1 ? 's' : ''}. Marque no lançamento do próximo salário.</span></div>` : ''; })()}
  ${(() => { const ab = S.entries.filter(e => e.payMethod === 'credito' && e.cardStatus === 'aberta'), ate = addMes(today(), 1).slice(0, 7);
    const agora = ab.filter(e => e.date.slice(0, 7) < ate), fut = ab.filter(e => e.date.slice(0, 7) >= ate);
    return ab.length ? `<div class="card alert soft"><b>Fatura em aberto: ${money(agora.reduce((s, e) => s + restanteCompra(e), 0))}</b><span>${fut.length ? `Mais ${money(fut.reduce((s, e) => s + e.amount, 0))} em ${fut.length} parcela${fut.length > 1 ? 's' : ''} nos próximos meses. ` : ''}Marque ao lançar o pagamento da fatura.</span></div>` : ''; })()}
  ${driveCard(days)}
  ${!S.entries.length ? emptyState('Nenhum lançamento ainda. Toque no + para começar.') : ''}
  `;
}

function emptyState(msg) { return `<div class="empty"><div class="empty-art"></div><p>${esc(msg)}</p></div>`; }

function entryRow(e) {
  const nat = natDe(e), f = faltando(e).length, n = (e.attachments || []).length + (e.nfce ? 1 : 0);
  return `<button class="row" data-action="edit-entry" data-id="${e.id}">
    <span class="dir ${e.type}">${e.type === 'in' ? '▲' : '▼'}</span>
    <span class="row-main"><b>${esc(tituloDe(e))}</b><small>${fmtDate(e.date)} · <span class="badge nat-${nat}">${NATUREZAS[nat].short}</span>${e.payMethod === 'credito' ? (ehParcelado(e) ? ` · <span class="badge">${e.parcelas}x</span>` : e.cardStatus === 'paga' ? ' · <span class="badge">fatura paga</span>' : e.pagParc ? ` · <span class="badge nat-revisar">falta ${money(restanteCompra(e))}</span>` : ' · <span class="badge nat-revisar">na fatura</span>') : e.payMethod === 'folha' ? (e.folhaStatus === 'descontado' ? ' · <span class="badge">descontado</span>' : ' · <span class="badge nat-revisar">a descontar</span>') : e.payMethod ? ' · ' + esc(pagDe(e.payMethod)?.label || '') : ''}${e.eventId ? ' · ' + esc(S.events.find(v => v.id === e.eventId)?.name || '') : ''}</small></span>
    <span class="row-end"><b class="${e.type}">${e.type === 'in' ? '+' : '−'}${money(e.amount)}</b><small class="${f ? 'miss' : 'ok'}">${f ? 'falta comprovante' : (e.semNota || e.semComp) && !n ? 'sem comprovante (antigo)' : '📎 ' + n}</small></span>
  </button>`;
}

function renderList() {
  const pendMode = location.hash === '#lancamentos/pendentes';
  let list = pendMode ? pendentes() : S.entries.filter(e => mesComp(e) === S.month);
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
  <a class="row" href="#eventos"><span class="dir ev">★</span><span class="row-main"><b>Eventos</b><small>Rachas, vaquinhas, churrascos</small></span></a>
  <button class="row" data-action="acc-open"><span class="dir doc">$</span><span class="row-main"><b>Minha conta e rendimento</b><small>Saldo, % do CDI e ajustes</small></span></button>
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
  return S.entries.filter(e => S.repMode === 'mes' ? mesComp(e) === S.month : e.date.startsWith(String(S.repYear)));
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

/* ---------- Visão do casal (finanças dos dois) ---------- */
async function carregarCasal(forcar) {
  if (S.casalCarregando || (!forcar && S.casal && Date.now() - S.casal.at < 60000)) return;
  if (!driveReady()) { S.casal = { at: Date.now(), erro: 'Configure o Drive em Mais › Configurações.' }; return rerender(); }
  S.casalCarregando = true;
  try {
    if (setting('dirty')) await syncNow(true);
    const r = await scriptCall('getDataCasal');
    let entries = [], account = null;
    if (r.data) { const d = JSON.parse(r.data); entries = (Array.isArray(d.entries) ? d.entries : []).slice(0, 50000).map(e => { const n = Number(e.attachments) || 0; const c = cleanRec('entries', { ...e, attachments: [] }); if (c) c.nAnexos = n; return c; }).filter(Boolean); account = cleanAccount(d.account); var fechaOutro = Number(d.cartaoFecha?.d) || 0; }
    S.casal = { at: Date.now(), cartaoFecha: typeof fechaOutro === 'number' && fechaOutro >= 1 && fechaOutro <= 31 ? fechaOutro : 0, nome: r.nome || (CFG.owner === 'Henrique' ? 'Paula' : 'Henrique'), entries, account, motivo: r.motivo || null, quando: r.data ? JSON.parse(r.data).exportedAt : null };
  } catch (e) { S.casal = { at: Date.now(), erro: e.message.includes('desconhecida') ? 'O servidor ainda não foi atualizado.' : 'Não consegui buscar agora: ' + e.message }; }
  finally { S.casalCarregando = false; if (location.hash === '#casal' && !$('#sheet').classList.contains('open')) rerender(); }
}
function renderCasal() {
  const eu = CFG.owner, c = S.casal;
  if (!c) { carregarCasal(); return `<h2 class="title">Finanças do casal</h2><div class="card"><p class="muted">Buscando as finanças de ${eu === 'Henrique' ? 'Paula' : 'Henrique'}…</p></div>`; }
  if (Date.now() - c.at > 60000) carregarCasal();
  const outro = c.nome || (eu === 'Henrique' ? 'Paula' : 'Henrique');
  const topo = `<h2 class="title">Finanças do casal</h2>`;
  if (c.erro) return topo + `<div class="card"><p>${esc(c.erro)}</p><button class="btn full" data-action="casal-recarregar">Tentar de novo</button></div>`;
  if (!c.entries.length && c.motivo) return topo + `<div class="card"><p>${c.motivo === 'voce' ? 'Você desligou o compartilhamento em Configurações.' : c.motivo === 'outro' ? `${esc(outro)} desligou o compartilhamento das finanças.` : `${esc(outro)} ainda não tem lançamentos salvos no Drive.`}</p></div>`;
  const m = S.month, doMes = (l, f) => l.filter(e => mesComp(e, f) === m);
  const pessoas = [{ nome: eu, list: S.entries, acc: getAcc(), meu: true }, { nome: outro, list: c.entries, acc: c.account, meu: false }];
  pessoas[0].fecha = cartaoFecha(); pessoas[1].fecha = c.cartaoFecha || 0;
  for (const p of pessoas) { p.mes = doMes(p.list, p.fecha); p.r = resumo(p.mes); p.conta = p.acc ? computeAccount(today(), p.acc, p.list) : null; p.fatura = p.list.filter(e => e.type === 'out' && e.payMethod === 'credito' && !ehParcelado(e) && e.cardStatus !== 'paga').reduce((s, e) => s + restanteCompra(e), 0); }
  const aba = S.casalAba || 'nos';
  const sel = aba === 'nos' ? pessoas : pessoas.filter(p => (aba === 'eu') === p.meu);
  const tot = k => sel.reduce((s, p) => s + p.r[k], 0);
  const contaTot = sel.filter(p => p.conta).reduce((s, p) => s + p.conta.balance, 0), faturaTot = sel.reduce((s, p) => s + p.fatura, 0);
  // tabelas
  const porCat = {}, porOrig = {};
  for (const [i, p] of pessoas.entries()) for (const e of p.mes) {
    if (e.type === 'out') { if (categoriaDe(e.category)?.noSoma || ehParcelado(e)) continue; (porCat[e.category] ||= [0, 0])[i] += e.amount; }
    else (porOrig[e.origin] ||= [0, 0])[i] += e.amount;
  }
  const tabela = (titulo, obj, rotulo) => { const linhas = Object.entries(obj).sort((a, b) => (b[1][0] + b[1][1]) - (a[1][0] + a[1][1])); const t0 = linhas.reduce((s, l) => s + l[1][0], 0), t1 = linhas.reduce((s, l) => s + l[1][1], 0);
    return `<section class="card"><h3>${titulo}</h3>${linhas.length ? `<table class="tab-casal"><thead><tr><th></th><th>${esc(eu)}</th><th>${esc(outro)}</th><th>Juntos</th></tr></thead><tbody>${linhas.map(([k, v]) => `<tr><td>${esc(rotulo(k))}</td><td>${v[0] ? money(v[0]) : '—'}</td><td>${v[1] ? money(v[1]) : '—'}</td><td><b>${money(v[0] + v[1])}</b></td></tr>`).join('')}</tbody><tfoot><tr><td>Total</td><td>${money(t0)}</td><td>${money(t1)}</td><td><b>${money(t0 + t1)}</b></td></tr></tfoot></table>` : '<p class="muted small">Nada neste mês.</p>'}</section>`; };
  const lista = sel.flatMap(p => p.mes.map(e => ({ e, p }))).sort((a, b) => b.e.date.localeCompare(a.e.date));
  return topo + `
  <div class="chips wrap"><button class="chip ${aba === 'nos' ? 'on' : ''}" data-action="casal-aba" data-k="nos">Nós dois</button><button class="chip ${aba === 'eu' ? 'on' : ''}" data-action="casal-aba" data-k="eu">${esc(eu)}</button><button class="chip ${aba === 'outro' ? 'on' : ''}" data-action="casal-aba" data-k="outro">${esc(outro)}</button></div>
  ${monthNav(m, 'home-month')}
  <section class="cards3">
    <div class="card stat in"><span>Entrou</span><b>${money(tot('in'))}</b></div>
    <div class="card stat out"><span>Saiu</span><b>${money(tot('out'))}</b></div>
    <div class="card stat"><span>Sobrou</span><b>${money(tot('in') - tot('out'))}</b></div>
  </section>
  <section class="card"><h3>Dinheiro agora</h3>
    ${sel.map(p => `<div class="casal-linha"><span>${esc(p.nome)}</span><span>${p.conta ? `conta ${money(p.conta.balance)}` : '<span class="muted">conta não informada</span>'}${p.fatura ? ` · fatura em aberto ${money(p.fatura)}` : ''}</span></div>`).join('')}
    ${sel.length > 1 ? `<div class="casal-linha total"><span>Juntos</span><span>conta ${money(contaTot)}${faturaTot ? ` · fatura ${money(faturaTot)} · livre ${money(contaTot - faturaTot)}` : ''}</span></div>` : ''}
  </section>
  ${aba === 'nos' ? `<section class="card"><h3>Cada um no mês</h3><table class="tab-casal"><thead><tr><th></th><th>Entrou</th><th>Saiu</th><th>Sobrou</th></tr></thead><tbody>${pessoas.map(p => `<tr><td>${esc(p.nome)}</td><td>${money(p.r.in)}</td><td>${money(p.r.out)}</td><td><b>${money(p.r.in - p.r.out)}</b></td></tr>`).join('')}</tbody></table></section>
  ${tabela('Para onde foi o dinheiro', porCat, k => categoriaDe(k)?.label || k)}
  ${tabela('De onde veio o dinheiro', porOrig, k => origemDe(k)?.label || k)}` : ''}
  <section class="card"><h3>Lançamentos do mês${aba === 'nos' ? ' (dos dois)' : ''}</h3>
    ${lista.length ? lista.slice(0, 300).map(({ e, p }) => `<div class="row ${p.meu ? '' : 'so-ver'}" ${p.meu ? `data-action="edit-entry" data-id="${e.id}" role="button"` : ''}><span class="dir ${e.type}">${e.type === 'in' ? '▲' : '▼'}</span><span class="row-main"><b>${esc(tituloDe(e))}</b><small>${fmtDate(e.date)} · <span class="badge">${esc(p.nome)}</span>${e.payMethod ? ' · ' + esc(pagDe(e.payMethod)?.label || '') : ''}</small></span><span class="row-end"><b class="${e.type}">${e.type === 'in' ? '+' : '−'}${money(e.amount)}</b></span></div>`).join('') : '<p class="muted small">Nenhum lançamento neste mês.</p>'}
  </section>
  <p class="muted small center">${esc(outro)}: atualizado ${c.quando ? new Date(c.quando).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'} · <button class="link" data-action="casal-recarregar">atualizar agora</button></p>`;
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
    <h3>Cartão de crédito</h3>
    <label class="field"><span>Dia em que a fatura fecha (vira)</span><input inputmode="numeric" maxlength="2" placeholder="ex.: 15" value="${cartaoFecha() || ''}" data-input="cartao-fecha"></label>
    <p class="muted small">Compras no crédito depois desse dia aparecem no mês seguinte (o mês da fatura em que vão cair). Deixe vazio para usar a data da compra.</p>
  </section>
  <section class="card">
    <h3>Finanças do casal</h3>
    <label class="check-row"><input type="checkbox" data-input="compartilhar" ${setting('compartilhar') !== '0' ? 'checked' : ''}><span>Mostrar minhas finanças para ${CFG.owner === 'Henrique' ? 'Paula' : 'Henrique'} na visão do casal</span></label>
    <p class="muted small">Só lançamentos, valores e saldo. Fotos de comprovantes e documentos continuam só seus. Se um dos dois desligar, a visão do casal fica desligada para os dois.</p>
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


/* ---------- Conta e rendimento (CDI) ---------- */
function getAcc() {
  let a; try { a = JSON.parse(setting('account') || 'null'); } catch { return null; }
  if (a && a.ir === undefined) { a.ir = 22.5; a.adjustments = (a.adjustments || []).filter(x => x.motivo !== 'Rendimento diferente'); a.updatedAt = Date.now(); setting('account', JSON.stringify(a)); }
  return a;
}
function setAcc(a, fromSync) { setting('account', JSON.stringify(a)); if (!fromSync) markDirty(); }
function cleanAccount(a) {
  if (!a || typeof a !== 'object' || !okDate(a.startDate) || !Number.isFinite(a.startBalance)) return null;
  return {
    name: String(a.name || 'Conta').slice(0, 40), startDate: a.startDate, startBalance: Math.round(a.startBalance), setAt: Number(a.setAt) || 0,
    pct: Math.min(300, Math.max(0, Number(a.pct) || 0)),
    ir: [0, 15, 17.5, 20, 22.5].includes(Number(a.ir)) ? Number(a.ir) : 22.5,
    rates: (Array.isArray(a.rates) ? a.rates : []).filter(r => r && okDate(r.from) && Number.isFinite(r.cdi)).map(r => ({ from: r.from, cdi: Math.min(100, Math.max(0, r.cdi)) })),
    adjustments: (Array.isArray(a.adjustments) ? a.adjustments : []).filter(x => x && okId(x.id) && okDate(x.date) && Number.isFinite(x.amount)).map(x => ({ id: x.id, date: x.date, amount: Math.round(x.amount), motivo: String(x.motivo || '').slice(0, 60), real: Math.round(Number(x.real) || 0), at: Number(x.at) || 0 })),
    lastCheck: Number(a.lastCheck) || 0, snooze: Number(a.snooze) || 0,
    updatedAt: Number(a.updatedAt) || 0,
  };
}
const _hol = {};
function feriados(y) {
  if (_hol[y]) return _hol[y];
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  const pascoa = new Date(y, mes - 1, dia), rel = n => isoDate(new Date(y, mes - 1, dia + n));
  return (_hol[y] = new Set([`${y}-01-01`, `${y}-04-21`, `${y}-05-01`, `${y}-09-07`, `${y}-10-12`, `${y}-11-02`, `${y}-11-15`, `${y}-11-20`, `${y}-12-25`, rel(-48), rel(-47), rel(-2), rel(60)]));
}
function diaUtil(ds) { const [y, m, d] = ds.split('-').map(Number); const w = new Date(y, m - 1, d).getDay(); return w !== 0 && w !== 6 && !feriados(y).has(ds); }
function cdiEm(acc, ds) { let v = acc.rates[0]?.cdi || 0; for (const r of acc.rates) if (r.from <= ds) v = r.cdi; return v; }
function fluxoConta(e) {
  if (e.foraConta) return [];
  if (e.type === 'in') return [{ date: e.date, v: e.amount }];
  if (e.payMethod === 'credito' || e.payMethod === 'dinheiro') return [];
  if (e.payMethod === 'folha') return e.folhaStatus === 'descontado' && e.paidDate ? [{ date: e.paidDate, v: -e.amount }] : [];
  return [{ date: e.date, v: -e.amount }];
}
function irPorIdade(d) { return d <= 180 ? 22.5 : d <= 360 ? 20 : d <= 720 ? 17.5 : 15; }
function computeAccount(until, acc = getAcc(), entries = S.entries) {
  if (!acc) return null;
  const flows = {};
  for (const e of entries) for (const f of fluxoConta(e)) {
    if (f.date > acc.startDate || (f.date === acc.startDate && (e.createdAt || 0) > acc.setAt)) (flows[f.date] ||= []).push(f.v);
  }
  for (const x of acc.adjustments) (flows[x.date] ||= []).push(x.amount);
  // Cada depósito vira um "lote" com sua própria idade: o IR cai sozinho (22,5% → 20% → 17,5% → 15%)
  // conforme o tempo de cada lote; saques consomem os lotes mais antigos primeiro.
  let rendTotal = 0; const byMonth = {}, isento = Number(acc.ir) === 0;
  const idadeIni = ({ 22.5: 0, 20: 181, 17.5: 361, 15: 721 })[acc.ir] ?? 0;
  const lotes = [{ t: -idadeIni, v: acc.startBalance }];
  const mover = (t, v) => {
    if (v > 0) { const ult = lotes[lotes.length - 1]; if (ult && ult.v < 0) { const c = Math.min(v, -ult.v); ult.v += c; v -= c; if (ult.v === 0) lotes.pop(); } if (v > 0) lotes.push({ t, v }); return; }
    let falta = -v;
    while (falta > 0 && lotes.length && lotes[0].v > 0) { const c = Math.min(falta, lotes[0].v); lotes[0].v -= c; falta -= c; if (lotes[0].v <= 1e-9) lotes.shift(); }
    if (falta > 0) { const ult = lotes[lotes.length - 1]; if (ult && ult.v < 0) ult.v -= falta; else lotes.push({ t, v: -falta }); }
  };
  const [y0, m0, d0] = acc.startDate.split('-').map(Number);
  let n = 0;
  for (let dt = new Date(y0, m0 - 1, d0); ; dt.setDate(dt.getDate() + 1), n++) {
    const ds = isoDate(dt); if (ds > until) break;
    const mk = ds.slice(0, 7); byMonth[mk] ||= { rend: 0, adj: 0 };
    if (ds > acc.startDate && diaUtil(ds)) {
      const fator = Math.pow(1 + cdiEm(acc, ds) / 100, 1 / 252) - 1;
      for (const l of lotes) if (l.v > 0) {
        const y = l.v * fator * acc.pct / 100 * (1 - (isento ? 0 : irPorIdade(n - l.t)) / 100);
        l.v += y; rendTotal += y; byMonth[mk].rend += y;
      }
    }
    for (const v of flows[ds] || []) mover(n, v);
  }
  const bal = lotes.reduce((a, l) => a + l.v, 0);
  const irHoje = isento ? 0 : (lotes.find(l => l.v > 0) ? irPorIdade(n - 1 - lotes.find(l => l.v > 0).t) : 22.5);
  for (const x of acc.adjustments) if (byMonth[x.date.slice(0, 7)]) byMonth[x.date.slice(0, 7)].adj += x.amount;
  return { balance: Math.round(bal), rendTotal: Math.round(rendTotal), byMonth, irHoje };
}
function accountCard() {
  const acc = getAcc();
  if (!acc) return `<button class="card acc-card empty-acc" data-action="acc-open"><b>💰 Informe o saldo atual da sua conta</b><span>O app passa a acompanhar o saldo e o rendimento do CDI</span></button>`;
  const c = computeAccount(today()); const rm = c.byMonth[today().slice(0, 7)]?.rend || 0;
  const ultimo = acc.lastCheck || acc.setAt || 0, SEMANA = 7 * 864e5;
  const pedir = ultimo && Date.now() - ultimo >= SEMANA && Date.now() >= (acc.snooze || 0);
  const conferir = pedir ? `<section class="card acc-check">
    <b>🔎 Conferência da semana</b>
    <span class="muted small">O app calcula ${money(c.balance)}. Abre o app do banco: está igual?</span>
    <div class="chips wrap">
      <button class="chip" data-action="acc-check-ok">✓ Está correto</button>
      <button class="chip" data-action="acc-check-later">⏰ Me lembre depois</button>
      <button class="chip on" data-action="acc-adjust">🛠 Arrumar agora</button>
    </div></section>` : '';
  return conferir + `<section class="card acc-card">
    <div class="acc-top"><span>Saldo em conta · ${esc(acc.name)}</span><button class="icon-btn small" data-action="acc-open" aria-label="Configurar conta">⚙</button></div>
    <b class="acc-bal">${money(c.balance)}</b>
    <small class="muted">rendeu ≈ ${money(Math.round(rm))} este mês · ${acc.pct}% do CDI · ${c.irHoje ? `IR ${String(c.irHoje).replace(".", ",")}% já descontado` : "sem IR"} · estimado</small>
    <button class="btn ghost full small" data-action="acc-adjust">Conferir com o banco / corrigir</button>
  </section>`;
}
function openAccount() {
  const acc = getAcc();
  F = { kind: 'account', name: acc?.name || 'Mercado Pago', bal: '', ir: acc?.ir ?? 22.5, pct: String(acc?.pct ?? 105), cdi: String((acc ? cdiEm(acc, today()) : 13.65)).replace('.', ',') };
  const c = acc ? computeAccount(today()) : null;
  openSheet(`
    <div class="sheet-head"><button class="icon-btn" data-action="close-sheet">✕</button><h2>Minha conta</h2><span></span></div>
    <label class="field"><span>Nome da conta</span><input value="${esc(F.name)}" data-input="f" data-k="name"></label>
    ${acc ? `<div class="card"><span class="muted small">Saldo estimado agora</span><b class="acc-bal">${money(c.balance)}</b><small class="muted">Começou com ${money(acc.startBalance)} em ${fmtDate(acc.startDate)} · rendimento estimado total ${money(c.rendTotal)}</small></div>`
      : `<label class="field big"><span>Quanto tem na conta agora?</span><input inputmode="decimal" placeholder="0,00" data-input="f" data-k="bal"></label>
         <p class="hint info">Digite o saldo que aparece hoje no app do banco. Os lançamentos que você fizer daqui para frente vão somando e diminuindo desse valor.</p>`}
    <label class="field"><span>Rende quanto % do CDI?</span><input inputmode="decimal" value="${esc(F.pct)}" data-input="f" data-k="pct"></label>
    <p class="hint info">Mercado Pago: a conta rende 100% do CDI e, com Meli+ ou entrando R$ 1.000 no mês, 105%. O rendimento só acontece em dias úteis (fim de semana e feriado não rendem).</p>
    <div class="field"><span>O saldo inicial já estava aplicado há</span><div class="chips wrap">${[[22.5, 'menos de 6 meses'], [20, '6 meses a 1 ano'], [17.5, '1 a 2 anos'], [15, 'mais de 2 anos'], [0, 'Não paga IR']].map(([v, l]) => `<button class="chip ${Number(F.ir) === v ? 'on' : ''}" data-action="acc-ir" data-k="${v}">${l}</button>`).join('')}</div></div>
    <p class="hint info">O rendimento já sai sem o IR, como o banco mostra. O app ajusta sozinho: cada depósito começa em 22,5% e cai para 20%, 17,5% e 15% conforme o tempo aplicado; saques saem do dinheiro mais antigo.</p>
    <label class="field"><span>CDI atual (% ao ano)</span><input inputmode="decimal" value="${esc(F.cdi)}" data-input="f" data-k="cdi"></label>
    <p class="muted small">O CDI muda quando o Banco Central mexe nos juros (a cada 45 dias, mais ou menos). Quando mudar, atualize aqui: o app usa o valor novo só daqui para frente.</p>
    ${acc && acc.adjustments.length ? `<h3 class="section">Correções feitas</h3>${acc.adjustments.slice().reverse().map(x => `<div class="row"><span class="row-main"><b>${esc(x.motivo || 'Correção')}</b><small>${fmtDate(x.date)} · banco mostrava ${money(x.real)}</small></span><b class="${x.amount >= 0 ? 'in' : 'out'}">${x.amount >= 0 ? '+' : '−'}${money(Math.abs(x.amount))}</b><button class="x-inline" data-action="acc-adj-del" data-id="${x.id}" aria-label="Desfazer correção">×</button></div>`).join('')}` : ''}
    <div class="sheet-actions">${acc ? '<button class="btn ghost" data-action="acc-adjust">Corrigir saldo</button>' : ''}<button class="btn primary grow" data-action="acc-save">Salvar</button></div>
  `);
}
function saveAccount() {
  const acc = getAcc();
  const pct = Number(String(F.pct).replace(',', '.')), cdi = Number(String(F.cdi).replace(',', '.'));
  if (!isFinite(pct) || pct < 0 || pct > 300) return toast('Percentual do CDI inválido.');
  if (!isFinite(cdi) || cdi < 0 || cdi > 100) return toast('CDI inválido.');
  if (!acc) {
    const bal = parseMoney(F.bal);
    if (isNaN(bal) || F.bal === '') return toast('Informe o saldo atual.');
    setAcc({ name: (F.name || 'Conta').trim().slice(0, 40), startDate: today(), startBalance: bal, setAt: Date.now(), pct, ir: Number(F.ir), rates: [{ from: today(), cdi }], adjustments: [], updatedAt: Date.now() });
  } else {
    acc.name = (F.name || acc.name).trim().slice(0, 40); acc.pct = pct; acc.ir = Number(F.ir);
    if (cdi !== cdiEm(acc, today())) { acc.rates = acc.rates.filter(r => r.from !== today()); acc.rates.push({ from: today(), cdi }); acc.rates.sort((a, b) => a.from.localeCompare(b.from)); }
    acc.updatedAt = Date.now(); setAcc(acc);
  }
  closeSheet(); rerender(); toast('Conta salva ✓');
}
function openAdjust() {
  const acc = getAcc(); if (!acc) return openAccount();
  const c = computeAccount(today());
  F = { kind: 'adjust', real: '', motivo: 'Rendimento diferente', calc: c.balance };
  openSheet(`
    <div class="sheet-head"><button class="icon-btn" data-action="close-sheet">✕</button><h2>Conferir com o banco</h2><span></span></div>
    <div class="card"><span class="muted small">O app calcula agora</span><b class="acc-bal">${money(c.balance)}</b></div>
    <label class="field big"><span>Quanto aparece no app do banco?</span><input inputmode="decimal" placeholder="0,00" data-input="f" data-k="real"></label>
    <div class="field"><span>Motivo da diferença</span><div class="chips wrap">${['Rendimento diferente', 'Lançamento esquecido', 'IR / tarifa do banco', 'Outro'].map(m => `<button class="chip ${F.motivo === m ? 'on' : ''}" data-action="adj-motivo" data-k="${m}">${m}</button>`).join('')}</div></div>
    <p class="hint info">A correção não apaga nada: fica registrada com a data e o motivo, e o saldo passa a bater com o banco a partir de hoje.</p>
    <div class="sheet-actions"><button class="btn primary grow" data-action="adj-save">Salvar correção</button></div>
  `);
}
function saveAdjust() {
  const real = parseMoney(F.real); if (isNaN(real) || F.real === '') return toast('Informe o saldo do banco.');
  const acc = getAcc(); const diff = real - computeAccount(today()).balance;
  if (diff === 0) { acc.lastCheck = Date.now(); acc.snooze = 0; acc.updatedAt = Date.now(); setAcc(acc); closeSheet(); rerender(); return toast('Já está batendo certinho ✓'); }
  acc.adjustments.push({ id: uid(), date: today(), amount: diff, motivo: F.motivo, real, at: Date.now() }); acc.lastCheck = Date.now(); acc.snooze = 0; acc.updatedAt = Date.now(); setAcc(acc);
  closeSheet(); rerender(); toast(`Correção de ${diff > 0 ? '+' : '−'}${money(Math.abs(diff))} salva ✓`);
}

/* ---------- Controle de gastos ---------- */
const PALETA = ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)', 'var(--c5)', 'var(--c6)', 'var(--c7)', 'var(--c8)'];
function donut(parts, total) {
  if (!total) return '<div class="donut-empty">Sem gastos</div>';
  let a0 = -Math.PI / 2, out = '';
  const R = 70, r = 44, cx = 90, cy = 90;
  parts.forEach((p, i) => {
    const frac = p.v / total; if (frac <= 0) return;
    if (frac >= 0.9999) { out += `<circle cx="${cx}" cy="${cy}" r="${(R + r) / 2}" fill="none" stroke="${PALETA[i % 8]}" stroke-width="${R - r}"/>`; return; }
    const a1 = a0 + frac * 2 * Math.PI, large = frac > 0.5 ? 1 : 0;
    const P = (rad, ang) => `${cx + rad * Math.cos(ang)} ${cy + rad * Math.sin(ang)}`;
    out += `<path d="M ${P(R, a0)} A ${R} ${R} 0 ${large} 1 ${P(R, a1)} L ${P(r, a1)} A ${r} ${r} 0 ${large} 0 ${P(r, a0)} Z" fill="${PALETA[i % 8]}"/>`;
    a0 = a1;
  });
  return `<svg viewBox="0 0 180 180" class="donut" role="img" aria-label="Gastos por categoria">${out}<text x="90" y="86" text-anchor="middle" class="donut-l">total</text><text x="90" y="106" text-anchor="middle" class="donut-v">${money(total)}</text></svg>`;
}
function renderGastos() {
  const mes = S.entries.filter(e => e.type === 'out' && mesComp(e) === S.month && !categoriaDe(e.category)?.noGasto && !ehParcelado(e));
  const list = S.gDay ? mes.filter(e => e.date === S.gDay) : mes;
  const byCat = {};
  for (const e of list) byCat[e.category] = (byCat[e.category] || 0) + e.amount;
  let parts = Object.entries(byCat).map(([k, v]) => ({ k, v, label: categoriaDe(k)?.label || 'Outros' })).sort((a, b) => b.v - a.v);
  if (parts.length > 8) { const rest = parts.slice(7).reduce((s, p) => s + p.v, 0); parts = [...parts.slice(0, 7), { k: '_', v: rest, label: 'Demais' }]; }
  const total = list.reduce((s, e) => s + e.amount, 0);
  const [y, m] = S.month.split('-').map(Number), nd = new Date(y, m, 0).getDate();
  const porDia = Array.from({ length: nd }, (_, i) => mes.filter(e => e.date === `${S.month}-${pad(i + 1)}`).reduce((s, e) => s + e.amount, 0));
  const max = Math.max(1, ...porDia), W = 300, H = 90, bw = W / nd;
  const bars = porDia.map((v, i) => { const ds = `${S.month}-${pad(i + 1)}`, hgt = v ? Math.max(3, v / max * (H - 14)) : 0;
    return `<rect x="${i * bw + 1}" y="${H - hgt}" width="${bw - 2}" height="${hgt}" rx="2" class="gbar ${S.gDay === ds ? 'sel' : ''}"/><rect x="${i * bw}" y="0" width="${bw}" height="${H}" fill="transparent" data-action="g-day" data-d="${ds}"/>`; }).join('');
  const byPay = {};
  for (const e of list) { const k = e.payMethod || 'nao'; byPay[k] = (byPay[k] || 0) + e.amount; }
  const top = [...list].sort((a, b) => b.amount - a.amount).slice(0, 5);
  return `
  <h2 class="title">Gastos</h2>
  ${monthNav(S.month, 'g-month')}
  <div class="chips"><button class="chip ${!S.gDay ? 'on' : ''}" data-action="g-day" data-d="${S.gDay || ''}">Mês inteiro</button>${S.gDay ? `<button class="chip on">${fmtDateLong(S.gDay)} ✕</button>` : '<span class="muted small" style="align-self:center">toque num dia do gráfico</span>'}</div>
  <section class="card gastos">
    ${donut(parts, total)}
    <ul class="g-legend">${parts.map((p, i) => `<li><i style="background:${PALETA[i % 8]}"></i><span>${esc(p.label)}</span><b>${money(p.v)}</b><small>${Math.round(p.v / total * 100)}%</small></li>`).join('') || ''}</ul>
  </section>
  <section class="card"><h3>Dia a dia</h3><svg viewBox="0 0 ${W} ${H}" class="gdays" preserveAspectRatio="none">${bars}</svg><div class="gdays-axis"><span>1</span><span>${Math.ceil(nd / 2)}</span><span>${nd}</span></div></section>
  ${total ? `<section class="card"><h3>Como pagou</h3><ul class="nat-list">${Object.entries(byPay).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<li><span>${k === 'nao' ? 'Não informado' : esc(pagDe(k)?.label)}</span><b>${money(v)}</b></li>`).join('')}</ul></section>
  <h3 class="section">Maiores gastos</h3>${top.map(entryRow).join('')}` : emptyState(S.gDay ? 'Nenhum gasto neste dia.' : 'Nenhum gasto neste mês.')}
  <p class="muted small center">Não entram aqui: pagamento de fatura do cartão (as compras já contam), transferências entre vocês e devolução de empréstimo.</p>
  `;
}

/* ---------- Folha (formulário em tela cheia) ---------- */
function openSheet(html) {
  const sh = $('#sheet');
  sh.innerHTML = `<div class="sheet-inner">${html}</div>`;
  sh.classList.add('open'); document.body.classList.add('locked');
  hydrateThumbs(sh);
}
function closeSheet() { if (F?.kind === 'entry') limparRascunho(); $('#sheet').classList.remove('open'); document.body.classList.remove('locked'); F = null; }

/* ---------- Formulário de lançamento ---------- */
let F = null; // estado do formulário aberto

function newEntryState(over = {}) {
  return { id: null, type: 'in', amount: '', date: today(), origin: '', category: '', motivo: '', paraQue: '', eventId: '', nfce: null, semNota: false, semComp: false, foraConta: false, payMethod: '', attachments: [], pending: [], removed: [], folhaSel: null, novos: [], parcelas: '1', jaPagas: '0', fatSel: null, ...over };
}
function openEntry(id, preset = {}) {
  if (id) {
    const e = S.entries.find(x => x.id === id);
    F = { ...newEntryState(), ...structuredClone(e), amount: (e.amount / 100).toFixed(2).replace('.', ','), pending: [], removed: [] };
  } else F = newEntryState(preset);
  F.kind = 'entry';
  if (F.parcelas == null) F.parcelas = '1';
  F.parcelas = String(F.parcelas || 1); F.jaPagas = String(id ? (F.parcelasPagas ?? 0) : (F.jaPagas ?? 0));
  initFolha(); initFatura();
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
  salvarRascunho();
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
  ${!isIn ? `<div class="field" data-campo="pay"><span>Como pagou? <b class="obrig">*</b></span><div class="chips wrap">${PAGAMENTOS.map(p => `<button class="chip ${F.payMethod === p.k ? 'on' : ''}" data-action="f-pay" data-k="${p.k}">${esc(p.label)}</button>`).join('')}</div></div>
    ${F.payMethod === 'credito' && !F.parentId ? `<div class="grid2"><label class="field"><span>Parcelado em</span><select data-input="f" data-k="parcelas">${Array.from({ length: 24 }, (_, i) => `<option value="${i + 1}" ${+F.parcelas === i + 1 ? 'selected' : ''}>${i ? (i + 1) + 'x' : 'À vista (1x)'}</option>`).join('')}</select></label>
      ${+F.parcelas > 1 ? `<label class="field"><span>Já pagas</span><select data-input="f" data-k="jaPagas">${Array.from({ length: +F.parcelas }, (_, i) => `<option value="${i}" ${+F.jaPagas === i ? 'selected' : ''}>${i}</option>`).join('')}</select></label>` : ''}</div>
      <p class="hint info">${+F.parcelas > 1 ? 'Lance o valor TOTAL da compra. O app cria as parcelas que faltam, uma por mês, como “na fatura”. Parcelas já pagas não mexem no saldo.' : 'Fica como “na fatura”. Quando lançar o pagamento da fatura, marque esta compra.'}</p>` : ''}
    ${F.parentId ? `<p class="hint info">Esta é a parcela ${F.parcelaN}/${F.parcelaDe} de uma compra parcelada.</p>` : ''}
    ${F.category === 'fatura' ? faturaBlock() : ''}
    ${F.payMethod === 'folha' ? `<p class="hint info">${F.folhaStatus === 'descontado' ? `Já descontado no salário de ${fmtDate(F.paidDate)}. O holerite desse salário é o comprovante.` : 'Fica como “a descontar”. Quando lançar o salário, marque esta compra e ela muda para “descontado” sozinha.'}</p>` : ''}` : ''}
  ${isIn && F.origin === 'salario' ? folhaBlock() : ''}
  <div id="warns">${entryWarnings().map(([t, m]) => `<p class="hint ${t}">${esc(m)}</p>`).join('')}</div>
  <label class="field"><span>Motivo${isIn ? '' : ' <b class="obrig">*</b>'}</span><input placeholder="${isIn ? 'Ex.: mensalidade do João' : 'Ex.: carne do churrasco'}" value="${esc(F.motivo)}" data-input="f" data-k="motivo"></label>
  <label class="field"><span>Para que foi / observações</span><textarea rows="2" placeholder="Ex.: dinheiro para comprar a carne do churrasco de domingo" data-input="f" data-k="paraQue">${esc(F.paraQue)}</textarea></label>
  <label class="field"><span>Evento</span><select data-input="f" data-k="eventId"><option value="">Nenhum</option>${S.events.map(v => `<option value="${v.id}" ${F.eventId === v.id ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}<option value="__new">+ Criar novo evento…</option></select></label>
  ${fatHintHTML()}
  ${contaChipHTML()}
  <h3 class="section">Comprovantes</h3>
  ${isIn ? slotHTML('comprovante', 'Comprovante do recebimento') + semCompHTML('comprovante') : `
    ${slotHTML('nota', 'Nota fiscal / cupom', `<button class="btn small ghost" data-action="scan-qr">▦ QR do cupom</button>`)}
    ${!F.nfce && !slotFiles('nota').length && !categoriaDe(F.category)?.noNota ? `<button class="chip sem-nota ${F.semNota ? 'on' : ''}" data-action="sem-nota">${F.semNota ? '✓ ' : ''}Não tenho a nota (perdi / não peguei)</button>
      ${F.semNota ? `<p class="hint ${categoriaDe(F.category)?.cpf ? 'warn' : 'info'}">${categoriaDe(F.category)?.cpf ? 'Sem nota ou recibo com CPF, essa despesa não pode ser deduzida no Imposto de Renda. Se puder, peça a 2ª via ao médico, clínica ou escola.' : 'Ok, sai da lista de pendentes e fica marcado como "sem nota". Se achar a nota depois, é só anexar.'}</p>` : ''}` : ''}
    ${F.nfce ? `<div class="nfce"><b>Nota eletrônica registrada</b><small>Chave ${esc(F.nfce.chave || '')}</small>${F.nfce.url ? `<a href="${esc(F.nfce.url)}" target="_blank" rel="noopener">Consultar na Sefaz</a>` : ''}<button class="link" data-action="rm-nfce">remover</button></div>` : ''}
    ${F.payMethod === 'folha' ? '' : slotHTML('pagamento', ['credito', 'dinheiro'].includes(F.payMethod) ? 'Comprovante do pagamento (opcional)' : 'Comprovante do pagamento') + semCompHTML('pagamento')}
  `}
  <p class="muted small">Pode descartar a partir de ${fmtDate(descarteDe(F.date || today()))} (regra de 5 anos da Receita, com folga).</p>
  <div class="sheet-actions">
    ${F.id ? '<button class="btn danger" data-action="del-entry">Excluir</button>' : ''}
    <button class="btn primary grow" data-action="save-entry">Salvar</button>
  </div>
  `);
}

// pagamento parcial: x.pagParc = { idDaFatura: centavos }
const pagoParcial = (x, exceto) => Object.entries(x.pagParc || {}).reduce((s, [k, v]) => s + (k === exceto ? 0 : v), 0);
const restanteCompra = (x, exceto) => Math.max(0, x.amount - pagoParcial(x, exceto));
function faturaCandidates() {
  return S.entries.filter(x => x.type === 'out' && x.payMethod === 'credito' && !ehParcelado(x) && (x.cardStatus !== 'paga' || (F.id && (x.faturaId === F.id || x.pagParc?.[F.id]))))
    .sort((a, b) => a.date.localeCompare(b.date));
}
function initFatura() {
  if (!F || F.type !== 'out' || F.category !== 'fatura' || F.fatSel) return;
  const fim = F.date || today();
  F.fatSel = new Set(F.id ? S.entries.filter(x => x.faturaId === F.id).map(x => x.id) : []); void fim;
  F.fatParc = {}; if (F.id) for (const x of S.entries) if (x.pagParc?.[F.id]) F.fatParc[x.id] = x.pagParc[F.id];
  if (!F.id && !F.amount) F.amount = fatValorTxt();
  if (F.id) { const v = parseMoney(F.amount); F.fatAlvo = v > 0 ? v : null; }
}
// lançamento antigo (anterior ao saldo da conta): permite dizer que não tem mais o comprovante
function antigoF() { const acc = getAcc(); return !!F.foraConta || !!(acc && F.date && F.date < acc.startDate) || !!(!acc && F.date && F.date < isoDate(new Date(Date.now() - 30 * 864e5))); }
function semCompHTML(slot) {
  if (!antigoF() || slotFiles(slot).length) return '';
  return `<button class="chip sem-nota ${F.semComp ? 'on' : ''}" data-action="sem-comp">${F.semComp ? '✓ ' : ''}Não tenho mais o comprovante (lançamento antigo)</button>`;
}
function fatHintHTML() {
  if (!F || F.type !== 'out' || F.payMethod !== 'credito' || !F.date || !cartaoFecha()) return '';
  const mf = mesFatura(F.date, cartaoFecha()); if (mf === F.date.slice(0, 7)) return '';
  return `<p class="hint info">Compra depois do dia ${cartaoFecha()}: vai para a fatura de ${MESES[+mf.slice(5) - 1].toLowerCase()}.</p>`;
}
function contaChipHTML() {
  const acc = getAcc(); if (!acc || F.payMethod === 'credito' || F.payMethod === 'dinheiro') return '';
  const isIn = F.type === 'in';
  if (F.date && F.date < acc.startDate) return `<p class="hint info">Data antes de você informar o saldo da conta (${fmtDate(acc.startDate)}): não mexe no saldo atual.</p>`;
  return `<button class="chip fora-conta ${F.foraConta ? 'on' : ''}" data-action="fora-conta">${F.foraConta ? '✓ ' : ''}${isIn ? 'Já tinha entrado antes do saldo atual (não somar na conta)' : 'Pago antes do saldo atual (não descontar da conta)'}</button>`;
}
function fatTotal() { return S.entries.filter(x => F.fatSel?.has(x.id)).reduce((s, x) => s + restanteCompra(x, F.id), 0) + Object.values(F.fatParc || {}).reduce((a, b) => a + b, 0); }
// valor-alvo: a pessoa digita quanto vai pagar; as compras completam até esse valor e a que passar vira parcial
function redesenharMantendo() { const sh = $('#sheet'), y = sh.scrollTop; drawEntry(); sh.scrollTop = y; }
function fatAtualizar(mexerValor = true) {
  if (mexerValor && !F.fatAlvo) { F.amount = fatValorTxt(); const ai = $('[data-input=f][data-k=amount]'); if (ai) ai.value = F.amount; }
  const fs = $('#fat-sum'); if (fs) fs.innerHTML = faturaSumHTML();
}
function fatMarcar(id, marcar) {
  const x = S.entries.find(e => e.id === id); if (!x) return;
  delete F.fatParc[id]; F.fatSel.delete(id);
  if (!marcar) return;
  const rest = restanteCompra(x, F.id);
  if (!F.fatAlvo) { F.fatSel.add(id); return; }
  const cabe = F.fatAlvo - fatTotal();
  if (cabe <= 0) { toast(`Já completou os ${money(F.fatAlvo)}. Aumente o valor para incluir mais.`); return 'cheio'; }
  if (rest <= cabe) F.fatSel.add(id);
  else { F.fatParc[id] = cabe; toast(`${tituloDe(x)}: ficou parcial, paga ${money(cabe)} e falta ${money(rest - cabe)}`, 3500); }
}
// encaixa as compras marcadas no valor pago: das mais antigas para as mais novas; a que passar vira parcial
function fatAjustar() {
  const alvo = parseMoney(F.amount); if (!(alvo > 0)) return;
  const marcadas = faturaCandidates().filter(x => F.fatSel.has(x.id) || x.id in F.fatParc);
  F.fatSel = new Set(); F.fatParc = {}; F.fatAlvo = alvo; let resta = alvo, fora = 0;
  for (const x of marcadas) { const r = restanteCompra(x, F.id); if (resta <= 0) { fora++; continue; } if (r <= resta) { F.fatSel.add(x.id); resta -= r; } else { F.fatParc[x.id] = resta; resta = 0; } }
  toast(`Ajustado: ${F.fatSel.size} quitada(s)${Object.keys(F.fatParc).length ? ', 1 parcial' : ''}${fora ? `, ${fora} ficam para a próxima` : ''}.`, 4000);
}
function fatSugerir() {
  const alvo = F.fatAlvo; if (!alvo) return toast('Digite primeiro quanto vai pagar no campo Valor.');
  const c = faturaCandidates().map(x => ({ id: x.id, v: restanteCompra(x, F.id) })).filter(x => x.v > 0);
  F.fatSel = new Set(); F.fatParc = {};
  // 1) tenta uma combinação que dê exatamente o valor (prefere as compras mais antigas)
  if (alvo <= 2000000 && c.length <= 200) {
    const de = new Int32Array(alvo + 1).fill(-1); de[0] = c.length;
    for (let i = 0; i < c.length; i++) for (let t = alvo; t >= c[i].v; t--) if (de[t] === -1 && de[t - c[i].v] !== -1 && de[t - c[i].v] !== i) { if (de[t - c[i].v] === c.length || de[t - c[i].v] < i) de[t] = i; }
    if (de[alvo] !== -1) { let t = alvo; while (t > 0) { const i = de[t]; F.fatSel.add(c[i].id); t -= c[i].v; } toast(`Achei compras que somam exatamente ${money(alvo)} ✓`); return; }
  }
  // 2) senão, quita das mais antigas e a última fica parcial
  let resta = alvo;
  for (const x of c) { if (resta <= 0) break; if (x.v <= resta) { F.fatSel.add(x.id); resta -= x.v; } else { F.fatParc[x.id] = resta; resta = 0; } }
  toast(resta > 0 ? `Todas as compras somam menos que ${money(alvo)}.` : 'Nenhuma combinação exata: quitei as mais antigas e a última ficou parcial.', 4000);
}
function fatValorTxt() { const v = fatTotal(); return v ? (v / 100).toFixed(2).replace('.', ',') : ''; }
function faturaSumHTML() {
  const sel = fatTotal();
  const v = parseMoney(F.amount) || 0, dif = v - sel;
  if (F.fatAlvo) return `<div class="folha-sum"><span>Marcado: <b>${money(sel)}</b> de ${money(F.fatAlvo)}</span><span>${dif === 0 ? 'Fecha certinho ✓' : dif > 0 ? `Faltam ${money(dif)}: marque mais compras ou toque em Sugerir` : `<b class="out">As compras marcadas passam ${money(-dif)} do valor pago</b>`}</span>${dif < 0 ? `<button class="btn small primary" data-action="fat-ajustar">Ajustar: quitar as mais antigas e a última fica parcial</button>` : ''}
    <div class="chips wrap"><button class="chip on" data-action="fat-sugerir">✨ Sugerir compras para ${money(F.fatAlvo)}</button><button class="chip" data-action="fat-alvo-off">Usar a soma das marcadas</button></div></div>`;
  return `<div class="folha-sum"><span>Compras marcadas: <b>${money(sel)}</b></span>${v ? `<span>${dif === 0 ? 'Bate certinho com a fatura ✓' : dif > 0 ? `Fatura veio ${money(dif)} a mais (juros, anuidade ou compra não lançada)` : `Fatura veio ${money(-dif)} a menos (estorno ou compra que fica para a próxima)`}</span>` : ''}</div>`;
}
function faturaBlock() {
  const c = faturaCandidates();
  return `<div class="slot folha"><div class="slot-head"><b>Compras desta fatura</b></div>
    <p class="muted small">Marque o que está nesta fatura. Ou digite no Valor quanto vai pagar: o app completa com as compras e a que passar fica parcial.</p>
    ${c.length > 1 ? `<div class="chips wrap"><button class="chip" data-action="fat-todas">${c.every(x => F.fatSel?.has(x.id)) ? 'Desmarcar todas' : 'Marcar todas'}</button></div>` : ''}
    ${c.length ? c.map((x, i) => { const rest = restanteCompra(x, F.id), par = F.fatParc?.[x.id], mf = mesComp(x), cab = cartaoFecha() && (i === 0 || mesComp(c[i - 1]) !== mf) ? `<div class="fat-mes">Fatura de ${MESES[+mf.slice(5) - 1].toLowerCase()} ${mf.slice(0, 4)}${c.filter(y => mesComp(y) === mf).length > 1 ? ` <button class="link" data-action="fat-mes" data-k="${mf}">marcar este mês</button>` : ''}</div>` : '';
      return cab + `<div class="fat-row"><label class="check-row row"><input type="checkbox" data-input="fat-pick" data-id="${x.id}" ${F.fatSel?.has(x.id) || x.id in (F.fatParc || {}) ? 'checked' : ''}><span class="row-main"><b>${esc(tituloDe(x))}</b><small>${fmtDate(x.date)} · ${esc(categoriaDe(x.category)?.label || '')}${rest < x.amount ? ` · já pago ${money(x.amount - rest)}` : ''}</small></span><b>${money(rest)}</b></label>
      <div class="fat-parc">${par != null ? `<label>Pagou só <input inputmode="decimal" placeholder="0,00" value="${par ? (par / 100).toFixed(2).replace('.', ',') : ''}" data-input="fat-parc" data-id="${x.id}"></label><small class="muted" data-falta="${x.id}">${par ? `fica faltando ${money(Math.max(0, rest - par))}` : ''}</small><button class="link" data-action="fat-parc" data-id="${x.id}">cancelar</button>` : `<button class="link" data-action="fat-parc" data-id="${x.id}">½ pagar só uma parte</button>`}</div></div>`; }).join('') : '<p class="muted small">Nenhuma compra no crédito em aberto.</p>'}
    <div id="fat-sum">${faturaSumHTML()}</div></div>`;
}
const addMes = (ds, n) => { const [y, m, d] = ds.split('-').map(Number); const dt = new Date(y, m - 1 + n, 1); const last = new Date(dt.getFullYear(), dt.getMonth() + 1, 0).getDate(); return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(Math.min(d, last))}`; };
async function applyCredito(rec) {
  // parcelas
  const filhos = S.entries.filter(x => x.parentId === rec.id);
  const pagas = filhos.filter(x => x.cardStatus === 'paga');
  for (const x of filhos.filter(x => x.cardStatus !== 'paga')) await dbDel('entries', x.id);
  if (ehParcelado(rec)) {
    const n = rec.parcelas, base = Math.floor(rec.amount / n);
    for (let i = rec.parcelasPagas + 1; i <= n; i++) {
      if (pagas.some(x => x.parcelaN === i)) continue;
      const val = i === n ? rec.amount - base * (n - 1) : base;
      await dbPut('entries', { id: uid(), type: 'out', amount: val, date: addMes(rec.date, i - 1), origin: null, category: rec.category, motivo: `${tituloDe(rec)} (parcela ${i}/${n})`, paraQue: '', eventId: rec.eventId, nfce: null,
        payMethod: 'credito', cardStatus: 'aberta', faturaId: null, parentId: rec.id, parcelaN: i, parcelaDe: n, attachments: [], discardAfter: descarteDe(rec.date), createdAt: Date.now(), updatedAt: Date.now() });
    }
  }
  // fatura
  const isFat = rec.type === 'out' && rec.category === 'fatura';
  for (const x of S.entries.filter(x => x.type === 'out' && x.payMethod === 'credito' && !ehParcelado(x))) {
    const total = isFat && F.fatSel?.has(x.id), parc = isFat && !total ? (F.fatParc?.[x.id] || 0) : 0;
    if (!total && !parc && x.faturaId !== rec.id && !x.pagParc?.[rec.id]) continue;
    const pp = { ...(x.pagParc || {}) }; delete pp[rec.id]; if (parc) pp[rec.id] = parc;
    let fat = x.faturaId; if (total) fat = rec.id; else if (fat === rec.id) fat = null;
    const quitada = !!fat || x.amount - Object.values(pp).reduce((a, b) => a + b, 0) <= 0;
    x.pagParc = Object.keys(pp).length ? pp : undefined; x.faturaId = fat; x.cardStatus = quitada ? 'paga' : 'aberta'; x.updatedAt = Date.now(); await dbPut('entries', x);
  }
}
function folhaCandidates() {
  return S.entries.filter(x => x.type === 'out' && x.payMethod === 'folha' && (x.folhaStatus !== 'descontado' || (F.id && x.paidBy === F.id)))
    .sort((a, b) => a.date.localeCompare(b.date));
}
function initFolha() {
  if (!F || F.type !== 'in' || F.origin !== 'salario' || F.folhaSel) return;
  F.folhaSel = new Set(F.id ? S.entries.filter(x => x.paidBy === F.id).map(x => x.id) : folhaCandidates().map(x => x.id));
}
function folhaTotals() {
  const sel = S.entries.filter(x => F.folhaSel?.has(x.id)).reduce((s, x) => s + x.amount, 0);
  const novos = F.novos.reduce((s, n) => s + n.amount, 0);
  const bruto = parseMoney(F.amount) || 0;
  return { desc: sel + novos, liquido: bruto - sel - novos };
}
function folhaSumHTML() {
  const t = folhaTotals();
  return `<div class="folha-sum"><span>Descontos: <b>${money(t.desc)}</b></span><span>Deve cair na conta: <b>${money(t.liquido)}</b></span></div>`;
}
function folhaBlock() {
  const cands = folhaCandidates();
  return `<div class="slot folha">
    <div class="slot-head"><b>Descontos deste holerite</b></div>
    <p class="muted small">Lance o salário pelo valor <b>bruto</b>. Marque o que foi descontado e o app fecha a conta.</p>
    ${cands.length ? cands.map(x => `<label class="check-row row"><input type="checkbox" data-input="folha-pick" data-id="${x.id}" ${F.folhaSel?.has(x.id) ? 'checked' : ''}><span class="row-main"><b>${esc(tituloDe(x))}</b><small>${fmtDate(x.date)} · ${esc(categoriaDe(x.category)?.label || '')}</small></span><b>${money(x.amount)}</b></label>`).join('') : '<p class="muted small">Nenhuma compra no convênio esperando desconto.</p>'}
    ${F.novos.map((n, i) => `<div class="row"><span class="row-main"><b>${esc(n.tipo)}</b><small>novo desconto</small></span><b>${money(n.amount)}</b><button class="x-inline" data-action="folha-rm" data-i="${i}" aria-label="Remover">×</button></div>`).join('')}
    <div class="folha-add"><select id="folha-tipo">${DESCONTOS_HOLERITE.map(([t]) => `<option>${esc(t)}</option>`).join('')}</select><input id="folha-valor" inputmode="decimal" placeholder="0,00"><button class="btn small" data-action="folha-add">+ Desconto</button></div>
    <div id="folha-sum">${folhaSumHTML()}</div>
  </div>`;
}
async function applyFolhaLinks(rec) {
  const isSal = rec.type === 'in' && rec.origin === 'salario';
  for (const x of S.entries.filter(x => x.type === 'out' && x.payMethod === 'folha')) {
    const want = isSal && F.folhaSel?.has(x.id);
    if (want && (x.paidBy !== rec.id || x.paidDate !== rec.date)) { x.paidBy = rec.id; x.paidDate = rec.date; x.folhaStatus = 'descontado'; x.updatedAt = Date.now(); await dbPut('entries', x); }
    else if (!want && x.paidBy === rec.id) { x.paidBy = null; x.paidDate = null; x.folhaStatus = 'pendente'; x.updatedAt = Date.now(); await dbPut('entries', x); }
  }
  if (isSal) for (const n of F.novos) {
    const cat = (DESCONTOS_HOLERITE.find(([t]) => t === n.tipo) || [])[1] || 'outros';
    await dbPut('entries', { id: uid(), type: 'out', amount: n.amount, date: rec.date, origin: null, category: cat, motivo: n.tipo + ' (holerite)', paraQue: '', eventId: null, nfce: null,
      payMethod: 'folha', folhaStatus: 'descontado', paidBy: rec.id, paidDate: rec.date, attachments: [], discardAfter: descarteDe(rec.date), createdAt: Date.now(), updatedAt: Date.now() });
  }
}

function faltaCampo(sel, msg) {
  const el = $('#sheet ' + sel); const box = el?.closest('.field') || el;
  if (box) { box.classList.remove('campo-erro'); void box.offsetWidth; box.classList.add('campo-erro'); box.scrollIntoView({ behavior: 'smooth', block: 'center' }); if (el.tagName === 'INPUT') setTimeout(() => el.focus(), 350); }
  toast(msg, 3500);
}
async function saveEntry() {
  const amount = parseMoney(F.amount);
  if (!amount || isNaN(amount) || amount <= 0) return toast('Informe o valor.');
  if (!F.date) return toast('Informe a data.');
  if (F.type === 'in' && !F.origin) return toast('Escolha de onde veio o dinheiro.');
  if (F.type === 'out' && !F.category) return toast('Escolha com o que foi.');
  if (F.type === 'out' && !F.payMethod) return faltaCampo('[data-campo=pay]', 'Escolha como pagou: Pix, débito, crédito…');
  if (F.type === 'out' && !(F.motivo || '').trim()) { if (F.category === 'fatura') F.motivo = 'Fatura do cartão'; else return faltaCampo('[data-k=motivo]', 'Escreva o motivo do gasto.'); }
  if (F.type === 'out' && F.category === 'fatura' && F.fatSel && amount < fatTotal()) {
    F.fatAlvo = amount; const fs = $('#fat-sum'); if (fs) { fs.innerHTML = faturaSumHTML(); fs.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    return toast(`O valor pago (${money(amount)}) não cobre as compras marcadas (${money(fatTotal())}). Toque em Ajustar ou desmarque alguma.`, 5000);
  }
  for (const id of F.removed) await deleteFile(id);
  const atts = F.attachments.filter(a => !F.removed.includes(a.id));
  for (const p of F.pending) { const meta = await saveFile(p.blob, p.name); atts.push({ ...meta, slot: p.slot }); URL.revokeObjectURL(p.url); }
  const old = F.id ? S.entries.find(e => e.id === F.id) : null;
  const rec = {
    id: F.id || uid(), type: F.type, amount, date: F.date,
    origin: F.type === 'in' ? F.origin : null, category: F.type === 'out' ? F.category : null,
    motivo: F.motivo.trim(), paraQue: F.paraQue.trim(), eventId: F.eventId || null,
    nfce: F.type === 'out' ? F.nfce : null, attachments: atts,
    foraConta: !!F.foraConta,
    semComp: !!F.semComp && antigoF() && !atts.some(a => a.slot === (F.type === 'in' ? 'comprovante' : 'pagamento')),
    semNota: F.type === 'out' && !!F.semNota && !F.nfce && !atts.some(a => a.slot === 'nota'),
    payMethod: F.type === 'out' ? (F.payMethod || null) : null,
    discardAfter: descarteDe(F.date), createdAt: old?.createdAt || Date.now(), updatedAt: Date.now(),
  };
  if (rec.payMethod === 'credito') {
    rec.cardStatus = old?.payMethod === 'credito' ? (old.cardStatus || 'aberta') : 'aberta'; rec.faturaId = old?.payMethod === 'credito' ? old.faturaId || null : null;
    if (old?.parentId) Object.assign(rec, { parentId: old.parentId, parcelaN: old.parcelaN, parcelaDe: old.parcelaDe });
    else { rec.parcelas = Math.min(24, Math.max(1, +F.parcelas || 1)); rec.parcelasPagas = rec.parcelas > 1 ? Math.min(rec.parcelas - 1, Math.max(0, +F.jaPagas || 0)) : 0; if (rec.parcelas > 1) rec.cardStatus = 'parcelado'; }
  }
  if (rec.payMethod === 'folha') { rec.folhaStatus = old?.payMethod === 'folha' ? (old.folhaStatus || 'pendente') : 'pendente'; rec.paidBy = old?.payMethod === 'folha' ? old.paidBy || null : null; rec.paidDate = old?.payMethod === 'folha' ? old.paidDate || null : null; }
  await dbPut('entries', rec);
  await applyFolhaLinks(rec);
  await loadAll(); await applyCredito(rec);
  await loadAll(); markDirty();
  const fechou = F.fromCompra && rec.type === 'out';
  closeSheet(); rerender();
  if (fechou) compraLancada();
  toast(faltando(rec).length ? 'Salvo. Ainda falta comprovante.' : 'Salvo com comprovante ✓');
}
async function deleteEntry() {
  const e = S.entries.find(x => x.id === F.id);
  if (!confirm(ehParcelado(e) ? 'Excluir esta compra, os comprovantes e TODAS as parcelas dela? Não dá para desfazer.' : 'Excluir este lançamento e os comprovantes dele? Não dá para desfazer.')) return;
  for (const a of e.attachments || []) await deleteFile(a.id);
  for (const x of S.entries.filter(x => x.paidBy === e.id)) { x.paidBy = null; x.paidDate = null; x.folhaStatus = 'pendente'; x.updatedAt = Date.now(); await dbPut('entries', x); }
  for (const x of S.entries.filter(x => x.faturaId === e.id || x.pagParc?.[e.id])) { if (x.faturaId === e.id) x.faturaId = null; if (x.pagParc) { delete x.pagParc[e.id]; if (!Object.keys(x.pagParc).length) delete x.pagParc; } x.cardStatus = x.faturaId || restanteCompra(x) <= 0 ? 'paga' : 'aberta'; x.updatedAt = Date.now(); await dbPut('entries', x); }
  for (const x of S.entries.filter(x => x.parentId === e.id)) await dbDel('entries', x.id);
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
function payText(e) {
  if (!e.payMethod) return '';
  const base = pagDe(e.payMethod)?.label || '';
  if (e.payMethod === 'credito') return ehParcelado(e) ? `${base} ${e.parcelas}x` : e.parentId ? `${base} (parcela ${e.parcelaN}/${e.parcelaDe}, ${e.cardStatus === 'paga' ? 'paga' : 'na fatura'})` : `${base} (${e.cardStatus === 'paga' ? 'fatura paga' : 'na fatura'})`;
  return e.payMethod === 'folha' ? `${base} (${e.folhaStatus === 'descontado' ? 'descontado em ' + fmtDate(e.paidDate) : 'a descontar'})` : base;
}
function exportCSV() {
  const list = periodEntries().sort((a, b) => a.date.localeCompare(b.date));
  const rows = [['Data', 'Tipo', 'Valor', 'De onde veio / Com o que foi', 'Natureza', 'Como pagou', 'Motivo', 'Para que foi', 'Evento', 'Comprovantes', 'Chave NFC-e']];
  for (const e of list) rows.push([fmtDate(e.date), e.type === 'in' ? 'Entrada' : 'Saída', (e.amount / 100).toFixed(2).replace('.', ','), e.type === 'in' ? origemDe(e.origin)?.label : categoriaDe(e.category)?.label, NATUREZAS[natDe(e)].label, payText(e), e.motivo, e.paraQue, S.events.find(v => v.id === e.eventId)?.name || '', (e.attachments || []).length, e.nfce?.chave || '']);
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
  const semN = list.filter(e => e.semNota);
  if (semN.length) att.push(`<b>${semN.length} compra(s) registrada(s) sem nota fiscal</b> (nota não guardada na época), somando ${money(semN.reduce((s, e) => s + e.amount, 0))}: ${semN.slice(0, 40).map(e => `${fmtDate(e.date)} ${esc(tituloDe(e))}`).join('; ')}${semN.length > 40 ? '…' : ''}.`);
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

  // conta e rendimentos
  const acc = getAcc();
  if (acc) {
    const c = computeAccount(today());
    const meses = Object.entries(c.byMonth).filter(([m]) => S.repMode === 'tudo' || (S.repMode === 'mes' ? m === S.month : m.startsWith(String(S.repYear))));
    h += `<h2>Conta e rendimentos (estimados)</h2><p class="p-small">Conta ${esc(acc.name)}: saldo informado de ${money(acc.startBalance)} em ${fmtDate(acc.startDate)}, rendendo ${acc.pct}% do CDI. Os rendimentos abaixo são estimativas do app; os valores oficiais estão no informe de rendimentos do banco.</p>
    <table class="p-list"><thead><tr><th>Mês</th><th>Rendimento estimado</th><th>Ajustes</th></tr></thead><tbody>${meses.map(([m, v]) => `<tr>${td(MESES[+m.slice(5) - 1].slice(0, 3) + '/' + m.slice(0, 4))}${td(money(v.rend))}${td(money(v.adj))}</tr>`).join('') || '<tr><td colspan="3">Sem dados no período</td></tr>'}</tbody></table>
    <p>Saldo estimado hoje: <b>${money(c.balance)}</b></p>`;
  }

  // documentos
  if (S.docs.length) {
    h += `<h2>Documentos guardados</h2><table class="p-list"><thead><tr><th>Documento</th><th>Tipo</th><th>Data</th><th>Arquivos</th><th>Observações</th></tr></thead><tbody>${S.docs.map(d => `<tr>${td(esc(d.name))}${td(esc(DOC_CATS.find(c => c.k === d.category)?.label || ''))}${td(d.date ? fmtDate(d.date) : '')}${td((d.attachments || []).length)}${td(esc(d.notes || ''))}</tr>`).join('')}</tbody></table>`;
  }

  // lista completa
  h += `<h2 class="p-break">Todos os lançamentos</h2><table class="p-list p-tiny"><thead><tr><th>Nº</th><th>Data</th><th>Tipo</th><th>Origem / categoria</th><th>Classificação</th><th>Descrição</th><th>Evento</th><th>Valor</th><th>Compr.</th></tr></thead><tbody>`;
  list.forEach((e, i) => {
    const desc = [esc(e.motivo), e.paraQue ? `<small>${esc(e.paraQue)}</small>` : '', e.payMethod ? `<small>Pago: ${esc(payText(e))}</small>` : '', e.nfce?.chave ? `<small>NFC-e ${esc(e.nfce.chave)}</small>` : ''].filter(Boolean).join('<br>');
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
  const data = { app: 'cofre-comprovantes', owner: CFG.owner, version: 3, exportedAt: new Date().toISOString(), entries: S.entries, events: S.events, docs: S.docs, account: getAcc() };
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
    r.payMethod = pagDe(r.payMethod) ? r.payMethod : null;
    if (r.payMethod === 'credito') {
      r.cardStatus = ['aberta', 'paga', 'parcelado'].includes(r.cardStatus) ? r.cardStatus : 'aberta';
      r.faturaId = okId(r.faturaId) ? r.faturaId : null;
      { const pp = {}; if (r.pagParc && typeof r.pagParc === 'object') for (const [k, v] of Object.entries(r.pagParc).slice(0, 24)) if (okId(k) && Number.isFinite(v) && v > 0) pp[k] = Math.round(v); r.pagParc = Object.keys(pp).length ? pp : undefined; } r.parentId = okId(r.parentId) ? r.parentId : undefined;
      r.parcelas = Math.min(24, Math.max(1, parseInt(r.parcelas) || 1)); r.parcelasPagas = Math.min(r.parcelas - 1, Math.max(0, parseInt(r.parcelasPagas) || 0));
      r.parcelaN = parseInt(r.parcelaN) || undefined; r.parcelaDe = parseInt(r.parcelaDe) || undefined;
    } else { delete r.cardStatus; delete r.faturaId; delete r.pagParc; delete r.parentId; delete r.parcelas; delete r.parcelasPagas; delete r.parcelaN; delete r.parcelaDe; }
    r.folhaStatus = r.payMethod === 'folha' ? (r.folhaStatus === 'descontado' ? 'descontado' : 'pendente') : undefined;
    r.paidBy = r.payMethod === 'folha' && okId(r.paidBy) ? r.paidBy : null;
    r.paidDate = r.payMethod === 'folha' && okDate(r.paidDate) ? r.paidDate : null;
    r.semNota = r.semNota === true; r.semComp = r.semComp === true; r.foraConta = r.foraConta === true;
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
  // lápides: junta as dos dois aparelhos e apaga aqui o que foi excluído lá
  const lap = lapides(), rem = data.deleted && typeof data.deleted === 'object' ? data.deleted : {};
  for (const [k, t] of Object.entries(rem)) if (/^(entries|events|docs):[\w-]{1,80}$/.test(k) && Number.isFinite(t) && t > (lap[k] || 0)) lap[k] = t;
  setLapides(lap);
  for (const [k, t] of Object.entries(lap)) { const [st, id] = k.split(':'); const cur = await dbGet(st, id); if (cur && (cur.updatedAt || 0) <= t) { await dbDelRaw(st, id); n++; } }
  const remotos = new Set();
  for (const [store, key] of [['entries', 'entries'], ['events', 'events'], ['docs', 'docs']]) {
    for (const raw of (Array.isArray(data[key]) ? data[key] : []).slice(0, 50000)) {
      const rec = cleanRec(store, raw); if (!rec) continue;
      remotos.add(store + ':' + rec.id + ':' + (rec.updatedAt || 0));
      if (lap[store + ':' + rec.id] >= (rec.updatedAt || 0)) continue;
      const cur = await dbGet(store, rec.id);
      if (!cur || (rec.updatedAt || 0) > (cur.updatedAt || 0)) { await dbPut(store, rec); n++; }
      for (const a of rec.attachments || []) if (!(await dbGet('files', a.id))) { const f = await getFile(a); if (f) await dbPut('files', f); }
    }
  }
  if (typeof plMerge === 'function') { const pm = plMerge(data.planner); n += pm.n; if (pm.frente) mergeData.localAhead = true; }
  const cf = data.cartaoFecha, cfl = cartaoFechaObj();
  if (cf && typeof cf === 'object' && Number.isFinite(cf.at) && (cf.d === 0 || (Number.isInteger(cf.d) && cf.d >= 1 && cf.d <= 31)) && cf.at > (cfl?.at || 0)) { setting('cartaoFecha', JSON.stringify({ d: cf.d, at: cf.at })); n++; }
  else if (cfl && (!cf || (cf.at || 0) < cfl.at)) mergeData.localAhead = true;
  const acc = cleanAccount(data.account);
  if (acc && (!getAcc() || (acc.updatedAt || 0) > (getAcc().updatedAt || 0))) { setAcc(acc, true); n++; }
  // se este aparelho tem algo que o Drive não tem (ou mais novo), precisa enviar
  for (const st of ['entries', 'events', 'docs']) for (const r of await dbAll(st)) if (!remotos.has(st + ':' + r.id + ':' + (r.updatedAt || 0))) { mergeData.localAhead = true; break; }
  if (Object.keys(lap).some(k => !(k in rem))) mergeData.localAhead = true;
  if (getAcc() && (!acc || (getAcc().updatedAt || 0) > (acc.updatedAt || 0))) mergeData.localAhead = true;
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
  const r = await fetch(SCRIPT_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ user: SESSION.user, token: setting('token'), disp: setting('disp') || undefined, action, ...payload }) });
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
  const entries = S.entries.map(e => ({ ...e, label: (e.type === 'in' ? origemDe(e.origin)?.label : categoriaDe(e.category)?.label) + (e.payMethod ? ' · ' + payText(e) : ''), natureza: NATUREZAS[natDe(e)].label }));
  return { app: 'cofre-comprovantes', owner: CFG.owner, version: 3, exportedAt: new Date().toISOString(), entries, events: S.events, docs: S.docs, account: getAcc(), deleted: lapides(), compartilhar: setting('compartilhar') !== '0', cartaoFecha: cartaoFechaObj(), planner: typeof plExport === 'function' ? plExport() : undefined };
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
    // puxa o que o outro aparelho enviou, junta, e só então envia (para um não apagar o do outro)
    let trouxe = 0;
    try {
      const r = await scriptCall('getData');
      mergeData.localAhead = false;
      if (r.data) { trouxe = await mergeData(JSON.parse(r.data), async () => null); if (trouxe) await loadAll(); }
      else mergeData.localAhead = true;
      if (mergeData.localAhead) setting('dirty', '1');
    } catch (e) { console.warn('pull', e); }
    if (up || setting('dirty')) { await scriptCall('saveData', { data: JSON.stringify(enrichedData()) }); setting('dirty', null); }
    if (trouxe && silent) toast(`🔄 ${trouxe} atualização(ões) do outro aparelho`);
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
setInterval(() => { if (SESSION.user && !document.hidden && !$('#sheet').classList.contains('open')) syncNow(true); }, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && SESSION.user) scheduleSync(800); });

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
/* ---------- "Lembrar de mim": entra direto neste celular por 30 dias (renova a cada uso) ---------- */
function lembrado(user) { try { const r = JSON.parse(gset('lembrar:' + user) || 'null'); return !!(r && r.exp > Date.now() && /^[0-9a-f]{64}$/.test(r.token)); } catch { return false; } }
function kvDB() { return new Promise((res, rej) => { const r = indexedDB.open('cofre-chaves', 1); r.onupgradeneeded = () => r.result.createObjectStore('k'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
async function kvSet(k, v) { const db = await kvDB(); return new Promise((res, rej) => { const t = db.transaction('k', 'readwrite'); t.objectStore('k').put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); }); }
async function kvGet(k) { const db = await kvDB(); return new Promise((res, rej) => { const q = db.transaction('k').objectStore('k').get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); }
async function kvDel(k) { const db = await kvDB(); return new Promise(res => { const t = db.transaction('k', 'readwrite'); t.objectStore('k').delete(k); t.oncomplete = res; t.onerror = res; }); }
async function entrarLembrado(user) {
  if (!user || !PROFILES[user] || !lembrado(user) || !localStorage.getItem('cofre:verifier:' + user)) return false;
  try {
    const r = JSON.parse(gset('lembrar:' + user));
    gset('lembrar:' + user, JSON.stringify({ exp: Date.now() + 30 * 864e5, token: r.token }));
    const k = await kvGet(user).catch(() => null); if (k) P.priv = k; // chave do casal guardada trancada pelo próprio navegador
    await startSession(user, r.token, false);
    return true;
  } catch (e) { console.warn(e); return false; }
}
function showLogin(pre, msg) {
  loginUser = pre && PROFILES[pre] ? pre : null;
  const l = $('#lock');
  l.innerHTML = `<div class="lock-inner login">
    <div class="lock-art"></div>
    <h2>Quem está entrando?</h2>
    <div class="who">${Object.keys(PROFILES).map(u => `<button class="who-btn ${loginUser === u ? 'on' : ''}" data-action="who" data-u="${u}">${u}</button>`).join('')}</div>
    <form id="login-form" autocomplete="on">
    <input type="text" name="username" autocomplete="username" value="${loginUser ? 'portal-' + loginUser.toLowerCase() : ''}" hidden readonly>
    <div class="pass-row"><input id="login-pass" name="password" type="password" placeholder="Senha" autocomplete="current-password" ${loginUser ? '' : 'disabled'}><button type="button" class="eye" data-action="toggle-pass" aria-label="Mostrar senha">👁</button></div>
    <label class="lembrar"><input type="checkbox" id="login-lembrar" ${gset('lembrarPadrao') === '0' ? '' : 'checked'}> Lembrar de mim neste celular</label>
    <button type="submit" class="btn full" data-action="login-go" ${loginUser ? '' : 'disabled'}>Entrar</button>
    </form>
    <p id="login-msg" class="muted small">${esc(msg || '')}</p>
  </div>`;
  l.classList.add('open');
  const i = $('#login-pass');
  $('#login-form').addEventListener('submit', e => { e.preventDefault(); });
  i.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); loginSubmit(); } });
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
      if (ok && r.disp) localStorage.setItem(PROFILES[user].db + ':disp', r.disp);
      if (ok) { const salt = hex(crypto.getRandomValues(new Uint8Array(16))); localStorage.setItem(vkey, JSON.stringify({ salt, hash: await pbkdf2hex(pass, salt) })); }
    }
    if (!ok) {
      const n = registerFail();
      return msg(lockLeft() ? `Senha errada. Bloqueado por ${Math.ceil(lockLeft() / 1000)} segundos.` : `Senha errada.${n >= 3 ? ` Mais ${5 - n} tentativa(s) antes de bloquear.` : ''}`);
    }
    gset('fails', null); gset('lockUntil', null);
    const lembrar = !!$('#login-lembrar')?.checked; gset('lembrarPadrao', lembrar ? '1' : '0');
    if (navigator.onLine) { msg('Abrindo o Portal…'); await Promise.race([fbSignIn(user, pass).then(ok => ok && ensureKeys(user, pass)), new Promise(r => setTimeout(r, 15000))]); }
    if (lembrar) { gset('lembrar:' + user, JSON.stringify({ exp: Date.now() + 30 * 864e5, token })); if (P.priv) await kvSet(user, P.priv).catch(() => {}); }
    else { gset('lembrar:' + user, null); await kvDel(user).catch(() => {}); }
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
  if (!new URLSearchParams(location.search).has('share')) lerRascunho().then(r => { if (r) rerender(); });
  checkShareInbox();
  if (firstTime && !S.entries.length && !S.docs.length) {
    try {
      const r = await scriptCall('getData');
      if (r.data) { const n = await mergeData(JSON.parse(r.data), async () => null); await loadAll(); rerender(); if (n) toast(`Bem-vindo de volta! ${n} registro(s) trazidos do Drive.`, 4000); }
    } catch (e) { console.warn(e); }
  }
  scheduleSync(1500);
  if (!setting('disp') && navigator.onLine) scriptCall('login').then(r => { if (r.disp) setting('disp', r.disp); }).catch(() => {});
  portalStart();
}

/* ---------- Compartilhar do app do banco (Web Share Target) ---------- */
async function checkShareInbox() {
  if (!new URLSearchParams(location.search).has('share') || !('caches' in window)) return;
  history.replaceState(null, '', location.pathname + location.hash);
  const c = await caches.open('share-inbox'); const keys = await c.keys();
  const pending = [];
  for (const k of keys) { const r = await c.match(k); const blob = await r.blob(); if (blob.size > 15 * 1048576 || !/^(image\/|application\/pdf)/.test(blob.type)) { await c.delete(k); continue; } const name = decodeURIComponent(r.headers.get('X-Name') || 'comprovante'); pending.push({ blob, name }); await c.delete(k); }
  if (!pending.length) return;
  const files = [];
  for (const p of pending) { const b = await compressImage(p.blob); files.push({ tmp: uid(), blob: b, name: p.name, url: URL.createObjectURL(b), slot: null }); }
  await lerRascunho();
  S.share = { files, tipo: null, i: 0, destino: null, alvo: null }; perguntaShare();
}
function sharePreview(f) {
  return f.blob.type.startsWith('image/') ? `<img class="share-prev" src="${f.url}" alt="">` : `<div class="share-prev pdf">📄 ${esc(f.name)}</div>`;
}
/* Rascunho do lançamento em montagem: sobrevive a sair do app para buscar o comprovante */
const RASC_KEY = () => 'rascunho:' + CFG.owner;
let rascTimer = null;
function salvarRascunho() {
  if (!F || F.kind !== 'entry') return;
  clearTimeout(rascTimer);
  rascTimer = setTimeout(() => {
    if (!F || F.kind !== 'entry') return;
    const temAlgo = F.id || parseMoney(F.amount) > 0 || (F.motivo || '').trim() || F.pending.length || F.category || F.origin;
    if (!temAlgo) return;
    const c = { ...F, pending: F.pending.map(p => ({ tmp: p.tmp, slot: p.slot, blob: p.blob, name: p.name })), fatSel: F.fatSel ? [...F.fatSel] : null };
    try { kvSet(RASC_KEY(), { at: Date.now(), F: structuredClone(c) }).catch(() => {}); } catch {}
  }, 400);
}
function limparRascunho() { clearTimeout(rascTimer); S.rascunho = null; kvSet(RASC_KEY(), null).catch(() => {}); }
async function lerRascunho() {
  const r = await kvGet(RASC_KEY()).catch(() => null);
  S.rascunho = r && r.F && Date.now() - r.at < 3 * 864e5 ? r : null;
  return S.rascunho;
}
function rascunhoResumo(r) {
  const f = r.F, v = parseMoney(f.amount);
  return `${f.type === 'in' ? '▲' : '▼'} ${esc((f.motivo || '').trim() || (f.type === 'in' ? origemDe(f.origin)?.label : categoriaDe(f.category)?.label) || 'sem descrição')}${v > 0 ? ' · ' + money(v) : ''}${f.id ? ' (editando)' : ''}`;
}
function abrirRascunho(extra = []) {
  const r = S.rascunho; if (!r) return false;
  F = { ...newEntryState(), ...r.F, kind: 'entry' };
  F.pending = (r.F.pending || []).map(p => ({ ...p, url: URL.createObjectURL(p.blob) })).concat(extra);
  F.removed = F.removed || [];
  if (r.F.fatSel) F.fatSel = new Set(r.F.fatSel);
  drawEntry(); return true;
}
function perguntaShare() {
  const sh = S.share; if (!sh) return;
  const head = (t, cont = '') => `<div class="sheet-head"><button class="icon-btn" data-action="share-cancel">✕</button><h2>${t}</h2><span>${cont}</span></div>`;
  if (!sh.destino) return openSheet(`${head('Arquivo recebido')}
    ${sharePreview(sh.files[0])}${sh.files.length > 1 ? `<p class="muted small center">+${sh.files.length - 1} arquivo(s)</p>` : ''}
    <p class="center"><b>Esse arquivo é de…</b></p>
    <div class="share-opts">
      ${S.rascunho ? `<button class="btn primary" data-action="share-destino" data-k="rascunho">🧩 O lançamento que eu estava montando<small class="share-sub">${rascunhoResumo(S.rascunho)}</small></button>` : ''}
      <button class="btn ${S.rascunho ? '' : 'primary'}" data-action="share-destino" data-k="novo">📝 Um lançamento novo</button>
      <button class="btn" data-action="share-destino" data-k="antigo">📂 Um lançamento já salvo</button>
    </div>`);
  if (sh.destino === 'antigo' && !sh.alvo) return openSheet(`${head('Qual lançamento?')}
    <label class="field"><input data-input="share-busca" placeholder="Buscar por nome ou valor" value="${esc(sh.busca || '')}"></label>
    <div id="share-lista">${shareListaHTML()}</div>`);
  if (!sh.tipo) return openSheet(`${head('Arquivo recebido')}
    ${sharePreview(sh.files[0])}
    <p class="center"><b>Isso é de dinheiro que…</b></p>
    <div class="share-opts">
      <button class="btn primary" data-action="share-tipo" data-k="out">▼ Saiu (pagamento / compra)</button>
      <button class="btn" data-action="share-tipo" data-k="in">▲ Entrou (recebimento)</button>
    </div>`);
  const f = sh.files[sh.i];
  openSheet(`${head('Que arquivo é esse?', sh.files.length > 1 ? `${sh.i + 1}/${sh.files.length}` : '')}
    ${sharePreview(f)}
    <div class="share-opts">
      <button class="btn primary" data-action="share-slot" data-k="nota">🧾 Cupom fiscal / nota fiscal</button>
      <button class="btn" data-action="share-slot" data-k="pagamento">💳 Comprovante de pagamento (Pix, boleto, débito…)</button>
    </div>
    <p class="hint info">Cupom ou nota mostra o que foi comprado. O comprovante de pagamento mostra que o dinheiro saiu.</p>`);
}
function shareListaHTML() {
  const q = (S.share?.busca || '').trim().toLowerCase();
  const l = [...S.entries].filter(e => !ehParcelado(e)).sort((a, b) => b.date.localeCompare(a.date) || (b.updatedAt || 0) - (a.updatedAt || 0))
    .filter(e => !q || tituloDe(e).toLowerCase().includes(q) || money(e.amount).includes(q) || (e.amount / 100).toFixed(2).replace('.', ',').includes(q)).slice(0, 60);
  return l.length ? l.map(e => `<div class="row" data-action="share-alvo" data-id="${e.id}" role="button"><span class="dir ${e.type}">${e.type === 'in' ? '▲' : '▼'}</span><span class="row-main"><b>${esc(tituloDe(e))}</b><small>${fmtDate(e.date)}${faltando(e).length ? ' · <span class="miss">falta comprovante</span>' : ''}</small></span><span class="row-end"><b class="${e.type}">${money(e.amount)}</b></span></div>`).join('') : '<p class="muted small">Nada encontrado.</p>';
}
function fimShare() {
  const sh = S.share; S.share = null;
  const extra = sh.files.map(f => ({ tmp: f.tmp, slot: sh.tipo === 'in' ? 'comprovante' : f.slot, blob: f.blob, name: f.name, url: f.url }));
  if (sh.destino === 'rascunho' && abrirRascunho(extra)) { salvarRascunho(); return toast('Anexado ao lançamento que você estava montando ✓'); }
  if (sh.destino === 'antigo' && sh.alvo && S.entries.some(e => e.id === sh.alvo)) { openEntry(sh.alvo); F.pending.push(...extra); drawEntry(); return toast('Anexado. Confira e toque em Salvar.'); }
  F = newEntryState({ type: sh.tipo }); F.kind = 'entry';
  F.pending.push(...extra);
  drawEntry(); toast('Arquivo anexado. Agora preencha o lançamento.');
}
function seguirShare() { const sh = S.share; if (!sh.tipo) return perguntaShare(); if (sh.tipo === 'in' || sh.i >= sh.files.length) return fimShare(); perguntaShare(); }

/* ---------- Eventos de interface ---------- */
document.addEventListener('click', async ev => {
  const el = ev.target.closest('[data-action]'); if (!el || !el.dataset.action) return;
  const a = el.dataset.action, d = el.dataset;
  if (await portalAction(a, d)) return;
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
    case 'share-destino': if (S.share) { const sh = S.share; sh.destino = d.k; if (d.k === 'rascunho') sh.tipo = S.rascunho?.F.type || null; seguirShare(); } break;
    case 'share-alvo': if (S.share) { const e = S.entries.find(x => x.id === d.id); if (e) { S.share.alvo = e.id; S.share.tipo = e.type; seguirShare(); } } break;
    case 'share-tipo': if (S.share) { S.share.tipo = d.k; seguirShare(); } break;
    case 'share-slot': if (S.share) { S.share.files[S.share.i].slot = d.k; S.share.i++; seguirShare(); } break;
    case 'rasc-continuar': if (await lerRascunho()) abrirRascunho(); else { toast('Esse lançamento não está mais salvo.'); rerender(); } break;
    case 'rasc-descartar': limparRascunho(); rerender(); toast('Descartado.'); break;
    case 'share-cancel': if (S.share) { S.share.files.forEach(f => URL.revokeObjectURL(f.url)); S.share = null; } if (F?.kind === 'entry') drawEntry(); else closeSheet(); toast('Arquivo descartado.'); break;
    case 'casal-aba': S.casalAba = d.k; rerender(); break;
    case 'casal-recarregar': S.casal = null; carregarCasal(true); rerender(); break;
    case 'fat-mes': { F.fatSel = new Set(); F.fatParc = {}; for (const x of faturaCandidates()) if (mesComp(x) === d.k && fatMarcar(x.id, true) === 'cheio') break; fatAtualizar(); redesenharMantendo(); break; }
    case 'fat-todas': { const c = faturaCandidates(), todas = c.every(x => F.fatSel.has(x.id)); F.fatSel = new Set(); F.fatParc = {}; if (!todas) for (const x of c) if (fatMarcar(x.id, true) === 'cheio') break; fatAtualizar(); redesenharMantendo(); break; }
    case 'fat-ajustar': { fatAjustar(); redesenharMantendo(); break; }
    case 'fat-sugerir': { fatSugerir(); redesenharMantendo(); break; }
    case 'fat-alvo-off': { F.fatAlvo = null; fatAtualizar(); drawEntry(); break; }
    case 'fat-parc': { const id = d.id; if (id in F.fatParc) delete F.fatParc[id]; else { F.fatParc[id] = 0; F.fatSel.delete(id); } if (!F.fatAlvo) F.amount = fatValorTxt(); drawEntry(); setTimeout(() => $(`[data-input=fat-parc][data-id="${id}"]`)?.focus(), 50); break; }
    case 'fora-conta': F.foraConta = !F.foraConta; drawEntry(); break;
    case 'sem-comp': F.semComp = !F.semComp; drawEntry(); break;
    case 'sem-nota': F.semNota = !F.semNota; drawEntry(); break;
    case 'close-sheet': closeSheet(); break;
    case 'f-type': {
      F.type = d.t;
      const remap = x => { if (d.t === 'in') x.slot = 'comprovante'; else if (x.slot === 'comprovante') x.slot = 'pagamento'; };
      F.pending.forEach(remap); F.attachments.forEach(remap); drawEntry(); break;
    }
    case 'f-pick': if (F.type === 'in') { F.origin = d.k; initFolha(); } else { F.category = d.k; initFatura(); } drawEntry(); break;
    case 'f-pay': F.payMethod = F.payMethod === d.k ? '' : d.k; drawEntry(); break;
    case 'folha-add': { const v = parseMoney($('#folha-valor').value); if (!v || v <= 0) { toast('Informe o valor do desconto.'); break; } F.novos.push({ tipo: $('#folha-tipo').value, amount: v }); drawEntry(); break; }
    case 'folha-rm': F.novos.splice(+d.i, 1); drawEntry(); break;
    case 'acc-open': openAccount(); break;
    case 'acc-save': saveAccount(); break;
    case 'acc-adjust': openAdjust(); break;
    case 'acc-check-ok': { const a = getAcc(); if (a) { a.lastCheck = Date.now(); a.snooze = 0; a.updatedAt = Date.now(); setAcc(a); rerender(); toast('Beleza, confiro de novo daqui a 1 semana ✓'); } break; }
    case 'acc-check-later': { const a = getAcc(); if (a) { a.snooze = Date.now() + 864e5; a.updatedAt = Date.now(); setAcc(a); rerender(); toast('Te lembro amanhã ⏰'); } break; }
    case 'acc-ir': F.ir = Number(d.k); $$('[data-action=acc-ir]').forEach(b => b.classList.toggle('on', b.dataset.k === d.k)); break;
    case 'acc-adj-del': { const acc = getAcc(); if (acc && confirm('Desfazer esta correção?')) { acc.adjustments = acc.adjustments.filter(x => x.id !== d.id); acc.updatedAt = Date.now(); setAcc(acc); openAccount(); rerender(); toast('Correção desfeita.'); } break; }
    case 'adj-motivo': F.motivo = d.k; $$('[data-action=adj-motivo]').forEach(b => b.classList.toggle('on', b.dataset.k === d.k)); break;
    case 'adj-save': saveAdjust(); break;
    case 'g-day': S.gDay = S.gDay === d.d ? null : d.d; rerender(); break;
    case 'g-month': S.month = shiftMonth(S.month, +d.d); S.gDay = null; rerender(); break;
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
    case 'logout': gset('lembrar:' + SESSION.user, null); kvDel(SESSION.user).catch(() => {}); fbLogout(); P.priv = null; P.shared = null; P.plain = {}; SESSION.user = null; showLogin(null); break;
    case 'who': loginPick(d.u); break;
    case 'login-go': loginSubmit(); break;
    case 'toggle-pass': { const i = $('#login-pass'); i.type = i.type === 'password' ? 'text' : 'password'; break; }
  }
});
document.addEventListener('keydown', ev => {
  if (ev.key === 'Enter' && ev.target.id === 'item-busca') { ev.preventDefault(); itemAdd(); }
  if (ev.key === 'Enter' && ev.target.id === 'tarefa-txt') { ev.preventDefault(); portalAction('tarefa-add', {}); }
});
document.addEventListener('input', ev => {
  const el = ev.target, k = el.dataset.input; if (!k) return;
  if (k === 'cartao-fecha') { const v = el.value.replace(/\D/g, ''); const d = Number(v); if (v === '' || (d >= 1 && d <= 31)) { setting('cartaoFecha', JSON.stringify({ d: v === '' ? 0 : d, at: Date.now() })); markDirty(); S.casal = null; toast(v === '' ? 'Usando a data da compra' : `Fatura fecha dia ${d} ✓`); } return; }
  if (k.startsWith('pl-') && typeof plDigitar === 'function' && plDigitar(k, el)) return;
  if (k === 'item-busca') { P.buscaLista = el.value; const l = $('#lista-itens'); if (l) l.innerHTML = listaItensHTML(P.compras.filter(c => c.naLista).filter(passaCat).sort((a, b) => (a.pego - b.pego) || a.nome.localeCompare(b.nome))); return; }
  if (k === 'f' && F?.kind === 'caixa') { F.valor = el.value; const d = $('#caixa-dif'); if (d) d.textContent = caixaDif(); return; }
  if (k === 'prod-busca') { P.prodBusca = el.value; const l = $('#prod-lista'); if (l) l.innerHTML = prodListaHTML(); return; }
  if (k === 'share-busca') { if (S.share) { S.share.busca = el.value; const l = $('#share-lista'); if (l) l.innerHTML = shareListaHTML(); } return; }
  if (k === 'f') { salvarRascunho(); F[el.dataset.k] = el.value; if (el.dataset.k === 'amount' && $('#folha-sum')) $('#folha-sum').innerHTML = folhaSumHTML(); if (el.dataset.k === 'amount' && F.category === 'fatura' && F.type === 'out') { const v = parseMoney(el.value); F.fatAlvo = el.value && !isNaN(v) && v > 0 ? v : null; fatAtualizar(false); } if (el.dataset.k === 'parcelas') { if (+F.jaPagas >= +F.parcelas) F.jaPagas = '0'; drawEntry(); } }
  if (k === 'search') { S.q = el.value; clearTimeout(S._qt); S._qt = setTimeout(() => { const pos = el.selectionStart; rerender(); const s = $('.search'); if (s) { s.focus(); s.setSelectionRange(pos, pos); } }, 250); }

});
document.addEventListener('change', async ev => {
  const el = ev.target, k = el.dataset.input; if (!k) return;
  if (await portalInput(k, el)) return;
  if (k === 'compartilhar') { setting('compartilhar', el.checked ? null : '0'); markDirty(); S.casal = null; toast(el.checked ? 'Compartilhando ✓' : 'Visão do casal desligada'); return; }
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
  if (k === 'fat-parc') { const x = S.entries.find(e => e.id === el.dataset.id); let v = parseMoney(el.value); v = isNaN(v) ? 0 : Math.min(v, restanteCompra(x, F.id)); F.fatParc[x.id] = v; const fl = $(`[data-falta="${x.id}"]`); if (fl) fl.textContent = v ? `fica faltando ${money(restanteCompra(x, F.id) - v)}` : ''; fatAtualizar(); }
  if (k === 'fat-pick') { const r = fatMarcar(el.dataset.id, el.checked); if (F.fatAlvo || r) { redesenharMantendo(); } else fatAtualizar(); }
  if (k === 'folha-pick') { el.checked ? F.folhaSel.add(el.dataset.id) : F.folhaSel.delete(el.dataset.id); const fs = $('#folha-sum'); if (fs) fs.innerHTML = folhaSumHTML(); }
  if (k === 'disc') { el.checked ? F.sel.add(el.dataset.id) : F.sel.delete(el.dataset.id); }
});

/* ---------- Início ---------- */
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (SESSION.user && hiddenAt && Date.now() - hiddenAt > 120000 && !lembrado(SESSION.user)) { const u = SESSION.user; SESSION.user = null; showLogin(u); }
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
  if (await entrarLembrado(gset('lastUser'))) return;
  showLogin(gset('lastUser') || window.APP_CONFIG.owner);
})();


/* =====================================================================
   PORTAL DO CASAL — dados compartilhados no Firebase (Auth + Firestore REST)
   ===================================================================== */
const FB = {
  apiKey: 'AIzaSyD9DzfQmh9xA6aW569tb0U76dN6nTQyJm4',
  project: 'portal-do-casal-effea',
  emails: { Henrique: 'henrique@casal.app', Paula: 'paula@casal.app' },
};
const FS_BASE = `https://firestore.googleapis.com/v1/projects/${FB.project}/databases/(default)/documents/casal/main`;
const P = { compraCats: [], catFiltro: '', ready: false, err: '', v: 0, recados: [], compras: [], tarefas: [], seen: {}, timer: null, busy: false, tab: 'lista' };

/* ---------- Auth ---------- */
async function fbSignIn(user, pass) {
  try {
    const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${FB.apiKey}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: FB.emails[user], password: pass, returnSecureToken: true }),
    });
    const j = await r.json();
    if (!r.ok) { localStorage.removeItem(PROFILES[user].db + ':fbRefresh'); P.err = /TOO_MANY/.test(j.error?.message || '') ? 'Muitas tentativas no Portal. Tente mais tarde.' : 'A conta do Portal ainda não foi criada ou a senha é diferente.'; return false; }
    localStorage.setItem(PROFILES[user].db + ':fbRefresh', j.refreshToken); P.tok = j.idToken; P.exp = Date.now() + (+j.expiresIn - 120) * 1000; P.err = '';
    return true;
  } catch { P.err = 'Sem internet para entrar no Portal.'; return false; }
}
async function fbToken() {
  if (P.tok && Date.now() < P.exp) return P.tok;
  const rt = setting('fbRefresh');
  if (!rt) throw new Error('Saia e entre de novo para ligar o Portal.');
  const r = await fetch(`https://securetoken.googleapis.com/v1/token?key=${FB.apiKey}`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(rt),
  });
  const j = await r.json();
  if (!r.ok) { setting('fbRefresh', null); throw new Error('Sessão do Portal expirou. Saia e entre de novo.'); }
  setting('fbRefresh', j.refresh_token); P.tok = j.id_token; P.exp = Date.now() + (+j.expires_in - 120) * 1000;
  return P.tok;
}
function fbLogout() { P.tok = null; P.exp = 0; setting('fbRefresh', null); clearInterval(P.timer); P.timer = null; P.ready = false; }

/* ---------- Firestore REST: conversão de valores ---------- */
function toFS(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toFS) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, toFS(x)])) } };
}
function fromFS(v) {
  if (!v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromFS);
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, fromFS(x)]));
  return null;
}
async function fsReq(method, path, body, query = '') {
  const tok = await fbToken();
  const r = await fetch(FS_BASE + path + query, { method, headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  if (r.status === 404 && method === 'GET') return null;
  const j = r.status === 204 ? {} : await r.json().catch(() => ({}));
  if (!r.ok) { if (r.status === 401 || r.status === 403) { P.tok = null; } throw new Error(j.error?.message || 'erro no Portal'); }
  return j;
}
const docToObj = d => ({ ...fromFS({ mapValue: { fields: d.fields || {} } }), id: d.name.split('/').pop() });
async function fsList(col) {
  const out = []; let page = '';
  do {
    const j = await fsReq('GET', '/' + col, null, `?pageSize=300${page ? '&pageToken=' + encodeURIComponent(page) : ''}`);
    for (const d of j?.documents || []) out.push(docToObj(d));
    page = j?.nextPageToken || '';
  } while (page);
  return out;
}
const okFsId = id => typeof id === 'string' && /^[a-z0-9-]{3,40}$/i.test(id);
async function fsSet(col, obj) {
  const { id, ...data } = obj;
  if (!okFsId(id)) throw new Error('id inválido');
  await fsReq('PATCH', `/${col}/${id}`, { fields: toFS(data).mapValue.fields });
  await bumpVersion();
}
async function fsDel(col, id) { if (!okFsId(id)) return; await fsReq('DELETE', `/${col}/${id}`); await bumpVersion(); }
async function bumpVersion() {
  const v = Date.now();
  await fsReq('PATCH', '', { fields: { v: toFS(v), por: toFS(SESSION.user) } }, '?updateMask.fieldPaths=v&updateMask.fieldPaths=por');
}

/* ---------- Sincronização (1 leitura leve a cada 15 s com o app aberto) ---------- */
const PORTAL_COLS = ['recados', 'compras', 'tarefas'];
const CATS_ID = 'cfg-categorias';
const limparCats = a => [...new Set((Array.isArray(a) ? a : []).map(x => clip(x, 30).trim()).filter(Boolean))].slice(0, 40);
const clip = (s, n) => String(s ?? '').slice(0, n);
function cleanPortal(col, o) {
  if (!o || !okFsId(o.id)) return null;
  const autor = ['Henrique', 'Paula'].includes(o.autor) ? o.autor : '';
  if (col === 'recados') return { id: o.id, texto: clip(o.texto, 1000), autor, em: Number(o.em) || 0 };
  if (col === 'tarefas') return { id: o.id, texto: clip(o.texto, 200), autor, para: ['ambos', 'Henrique', 'Paula'].includes(o.para) ? o.para : 'ambos', feita: !!o.feita, feitaPor: clip(o.feitaPor, 10), em: Number(o.em) || 0 };
  if (col === 'compras' && o.id === CATS_ID) return null;
  if (col === 'compras') return {
    id: o.id, nome: clip(o.nome, 80), cat: clip(o.cat, 30).trim(), unidade: clip(o.unidade, 20), preco: Math.max(0, Math.round(Number(o.preco) || 0)),
    naLista: !!o.naLista, qtd: Math.min(999, Math.max(1, Number(o.qtd) || 1)), pego: !!o.pego, pegoPreco: Math.max(0, Math.round(Number(o.pegoPreco) || 0)), pegoPor: clip(o.pegoPor, 10),
    hist: (Array.isArray(o.hist) ? o.hist : []).filter(h => h && okDate(h.d) && Number.isFinite(h.p)).slice(-60).map(h => ({ d: h.d, p: Math.round(h.p) })),
    em: Number(o.em) || 0,
  };
  return null;
}
async function portalLoad(force) {
  if (P.busy || !setting('fbRefresh')) return;
  P.busy = true;
  try {
    const meta = await fsReq('GET', '');
    const v = meta ? fromFS(meta.fields?.v) || 0 : 0;
    if (force || v !== P.v || !P.ready) {
      const antes = new Set(P.recados.map(r => r.id));
      for (const c of PORTAL_COLS) { const l = await fsList(c); if (c === 'compras') P.compraCats = limparCats(l.find(o => o && o.id === CATS_ID)?.cats); P[c] = l.map(o => cleanPortal(c, o)).filter(Boolean); }
      if (typeof aposCarregar === 'function') await aposCarregar();
      const novos = P.ready ? P.recados.filter(r => !antes.has(r.id) && r.autor !== SESSION.user) : [];
      P.v = v; P.ready = true; P.err = '';
      for (const r of novos) avisar(`Recado de ${r.autor}`, r.texto);
      if (PORTAL_VIEWS.includes(curView())) rerender();
      else if (curView() === 'hub') rerender();
    }
  } catch (e) { P.err = e.message; if (PORTAL_VIEWS.includes(curView())) rerender(); }
  finally { P.busy = false; }
}
function portalStart() {
  clearInterval(P.timer);
  if (!setting('fbRefresh')) return;
  portalLoad(true);
  P.timer = setInterval(() => { if (document.visibilityState === 'visible' && navigator.onLine) portalLoad(); }, 15000);
  setInterval(() => { if (curView() === 'compras' && document.visibilityState === 'visible' && navigator.onLine) portalLoad(); }, 4000);
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && SESSION.user && setting('fbRefresh')) portalLoad(); });
async function avisar(titulo, corpo) {
  toast(`💌 ${titulo}: ${corpo.slice(0, 60)}`, 5000);
  try { if (Notification.permission === 'granted') (await navigator.serviceWorker.ready).showNotification(titulo, { body: corpo.slice(0, 140), icon: 'icon-192.png', tag: 'recado' }); } catch { }
}
const curView = () => (location.hash.slice(1) || 'hub').split('/')[0];
const PORTAL_VIEWS = ['mural', 'compras', 'tarefas'];
function portalGate() {
  if (!setting('fbRefresh')) return `<div class="card alert soft"><b>Portal desligado neste celular</b><span>${esc(P.err || 'Saia e entre de novo com internet para ligar o Portal.')}</span></div>`;
  if (!P.ready) return P.err ? `<div class="card alert soft"><b>Não consegui carregar</b><span>${esc(P.err)}</span></div>` : `<p class="muted center">Carregando…</p>`;
  return '';
}
async function portalSave(col, obj, okMsg) {
  try { await fsSet(col, obj); const i = P[col].findIndex(x => x.id === obj.id); i >= 0 ? (P[col][i] = obj) : P[col].push(obj); rerender(); if (okMsg) toast(okMsg); return true; }
  catch (e) { toast('Não salvou: ' + (navigator.onLine ? e.message : 'sem internet')); return false; }
}
async function portalDelete(col, id, okMsg) {
  try { await fsDel(col, id); P[col] = P[col].filter(x => x.id !== id); rerender(); if (okMsg) toast(okMsg); }
  catch (e) { toast('Não apagou: ' + (navigator.onLine ? e.message : 'sem internet')); }
}

/* ---------- Hub ---------- */
const HUB = [
  { sec: 'Finanças', items: [['inicio', '◈', 'Finanças', 'Saldo, entradas e saídas'], ['gastos', '▥', 'Gastos', 'Gráfico do mês'], ['lancamentos', '≡', 'Lançamentos', 'Tudo com comprovante']] },
  { sec: 'Organização', items: [['compras', '🛒', 'Lista de compras', 'Atualiza para os dois'], ['tarefas', '✓', 'Tarefas da casa', 'Quem faz o quê'], ['_cardapio', '🍽', 'Cardápio', 'Em breve'], ['_viagens', '✈', 'Viagens', 'Em breve']] },
  { sec: 'Comunicação', items: [['mural', '💌', 'Mural de recados', 'Bilhetes um pro outro'], ['_chat', '💬', 'Chat', 'Em breve']] },
  { sec: 'Rotina', items: [['calendario', '▦', 'Calendário', 'Seus lançamentos por dia'], ['_agenda', '⏰', 'Agenda do casal', 'Em breve']] },
  { sec: 'Relacionamento', items: [['_memorias', '📸', 'Memórias e álbum', 'Em breve'], ['_sonhos', '✨', 'Sonhos', 'Em breve'], ['_roleta', '🎡', 'Roletas', 'Em breve']] },
  { sec: 'Utilidades', items: [['documentos', '▤', 'Documentos', 'Pensão, IR, contratos'], ['_util', '🔑', 'Wi-Fi e assinaturas', 'Em breve'], ['config', '⚙', 'Configurações', 'Senha, Drive, backup']] },
];
function renderHub() {
  const outro = SESSION.user === 'Henrique' ? 'Paula' : 'Henrique';
  const naLista = P.compras.filter(c => c.naLista && !c.pego).length;
  const minhas = P.tarefas.filter(t => !t.feita && (t.para === 'ambos' || t.para === SESSION.user)).length;
  const ultimo = [...P.recados].sort((a, b) => b.em - a.em)[0];
  const badge = { compras: naLista ? `${naLista} na lista` : '', tarefas: minhas ? `${minhas} pendente${minhas > 1 ? 's' : ''}` : '', mural: P.recados.length ? `${P.recados.length}` : '' };
  const h = new Date().getHours();
  return `
  <header class="hero hub-hero">
    <div class="hero-deco"></div>
    <p class="hello">${h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'}, ${esc(SESSION.user)}</p>
    <h1>Portal do Casal</h1>
  </header>
  ${portalGate() && setting('fbRefresh') ? '' : portalGate()}
  ${ultimo ? `<a class="card hub-recado" href="#mural"><small>${ultimo.autor === SESSION.user ? 'Seu último recado' : `Recado de ${esc(ultimo.autor)}`} · ${quando(ultimo.em)}</small><p>${esc(ultimo.texto.slice(0, 140))}</p></a>` : ''}
  ${HUB.map(g => `<h3 class="section">${g.sec}</h3><div class="hub-grid">${g.items.map(([v, ic, t, sub]) => v.startsWith('_')
    ? `<div class="hub-tile soon"><i>${ic}</i><b>${t}</b><small>${sub}</small></div>`
    : `<a class="hub-tile" href="#${v}"><i>${ic}</i><b>${t}</b><small>${badge[v] ? `<span class="pill">${badge[v]}</span>` : sub}</small></a>`).join('')}</div>`).join('')}
  <p class="muted small center">Feito para ${esc(SESSION.user)} e ${esc(outro)} ♥</p>`;
}
function quando(ms) {
  if (!ms) return '';
  const d = (Date.now() - ms) / 60000;
  if (d < 1) return 'agora'; if (d < 60) return `há ${Math.floor(d)} min`; if (d < 1440) return `há ${Math.floor(d / 60)} h`;
  return fmtDate(isoDate(new Date(ms)));
}

/* ---------- Mural de recados ---------- */
function renderMural() {
  const g = portalGate();
  const list = [...P.recados].sort((a, b) => b.em - a.em);
  return `
  <h2 class="title">Mural de recados</h2>
  ${g || `
  <div class="card mural-new">
    <textarea id="recado-txt" maxlength="1000" rows="3" placeholder="Escreva um recado para ${SESSION.user === 'Henrique' ? 'a Paula' : 'o Henrique'}…"></textarea>
    <div class="row-end"><button class="btn primary" data-action="recado-add">Colar no mural</button></div>
  </div>
  ${'Notification' in window && Notification.permission === 'default' ? `<button class="card alert soft" data-action="notif-ok"><b>🔔 Avisar quando chegar recado</b><span>Toque para permitir os avisos do app</span></button>` : ''}
  <div class="mural">${list.map(r => `<div class="postit ${r.autor === SESSION.user ? 'meu' : 'dele'}"><p>${esc(r.texto)}</p><div class="postit-foot"><small>${esc(r.autor)} · ${quando(r.em)}</small><button class="x-inline" data-action="recado-del" data-id="${r.id}" aria-label="Tirar do mural">×</button></div></div>`).join('') || emptyState('Nenhum recado ainda. Que tal deixar o primeiro?')}</div>
  <p class="muted small center">Os avisos chegam enquanto o app estiver aberto ou em segundo plano. Aviso com o app fechado vem numa próxima etapa.</p>`}`;
}

/* ---------- Tarefas da casa ---------- */
function renderTarefas() {
  const g = portalGate();
  const abertas = P.tarefas.filter(t => !t.feita).sort((a, b) => a.em - b.em), feitas = P.tarefas.filter(t => t.feita).sort((a, b) => b.em - a.em).slice(0, 30);
  const row = t => `<label class="row check-row task ${t.feita ? 'done' : ''}"><input type="checkbox" data-input="tarefa-ok" data-id="${t.id}" ${t.feita ? 'checked' : ''}><span class="row-main"><b>${esc(t.texto)}</b><small>${t.para === 'ambos' ? 'Os dois' : esc(t.para)}${t.feita && t.feitaPor ? ` · feita por ${esc(t.feitaPor)}` : ''}</small></span><button class="x-inline" data-action="tarefa-del" data-id="${t.id}" aria-label="Apagar">×</button></label>`;
  return `
  <h2 class="title">Tarefas da casa</h2>
  ${g || `
  <div class="card">
    <input id="tarefa-txt" maxlength="200" placeholder="Ex.: lavar a louça, levar o lixo…">
    <div class="chips">${['ambos', 'Henrique', 'Paula'].map(p => `<button class="chip ${(P.tarefaPara || 'ambos') === p ? 'on' : ''}" data-action="tarefa-para" data-k="${p}">${p === 'ambos' ? 'Os dois' : p}</button>`).join('')}</div>
    <button class="btn primary full" data-action="tarefa-add">Adicionar tarefa</button>
  </div>
  ${abertas.map(row).join('') || emptyState('Nada pendente. Casa em ordem! ✨')}
  ${feitas.length ? `<h3 class="section">Feitas</h3>${feitas.map(row).join('')}` : ''}`}`;
}

/* ---------- Lista de compras com histórico de preço ---------- */
const mesDe = d => d.slice(0, 7);
function precoMes(c, mes) { const h = c.hist.filter(x => mesDe(x.d) === mes); return h.length ? h[h.length - 1].p : null; }
function precoAntes(c, mes) { const h = c.hist.filter(x => mesDe(x.d) < mes); return h.length ? h[h.length - 1].p : null; }
function setaPreco(c, novo) {
  const ant = precoAntes(c, mesDe(today())) ?? (c.hist.length ? c.hist[c.hist.length - 1].p : null);
  if (ant == null || !novo || ant === novo) return '';
  const pct = Math.round((novo - ant) / ant * 100);
  return novo > ant ? `<span class="preco up">▲ ${pct}%</span>` : `<span class="preco down">▼ ${-pct}%</span>`;
}
function todasCats() { return [...new Set([...P.compraCats, ...P.compras.map(c => c.cat).filter(Boolean)])].sort((a, b) => a.localeCompare(b)); }
async function salvarCats(cats) {
  cats = limparCats(cats);
  try { await fsSet('compras', { id: CATS_ID, cats }); P.compraCats = cats; rerender(); return true; }
  catch (e) { toast('Não salvou: ' + (navigator.onLine ? e.message : 'sem internet')); return false; }
}
function catChips() {
  const cats = todasCats(); if (!cats.length) return `<div class="chips wrap cat-chips"><button class="chip" data-action="cats-gerir">＋ Criar categorias</button></div>`;
  const f = P.catFiltro;
  return `<div class="chips cat-chips scroll-x"><button class="chip ${!f ? 'on' : ''}" data-action="cat-filtro" data-k="">Todas</button>${cats.map(c => `<button class="chip ${f === c ? 'on' : ''}" data-action="cat-filtro" data-k="${esc(c)}">${esc(c)}</button>`).join('')}<button class="chip" data-action="cat-filtro" data-k="__sem" ${f === '__sem' ? 'data-on' : ''}>${f === '__sem' ? '✓ ' : ''}Sem categoria</button><button class="chip ghost" data-action="cats-gerir">⚙</button></div>`;
}
const passaCat = c => !P.catFiltro || (P.catFiltro === '__sem' ? !c.cat : c.cat === P.catFiltro);
function agrupar(lista, linha) {
  if (P.catFiltro || !todasCats().length) return lista.map(linha).join('');
  const g = {}; for (const c of lista) (g[c.cat || ''] ||= []).push(c);
  return Object.keys(g).sort((a, b) => (!a) - (!b) || a.localeCompare(b)).map(k => `<h3 class="section cat-tit">${k ? esc(k) : 'Sem categoria'} <small class="muted">${g[k].length}</small></h3>${g[k].map(linha).join('')}`).join('');
}
function abrirCats() {
  F = { kind: 'cats' };
  const cats = todasCats();
  openSheet(`
    <div class="sheet-head"><button class="icon-btn" data-action="close-sheet">✕</button><h2>Categorias</h2><span></span></div>
    <div class="card add-item"><input id="cat-nova" maxlength="30" placeholder="Nova categoria (ex.: Limpeza)"><button class="btn primary" data-action="cat-criar">+</button></div>
    ${cats.length ? cats.map(c => { const n = P.compras.filter(x => x.cat === c).length; return `<div class="row"><span class="row-main"><b>${esc(c)}</b><small>${n} produto${n === 1 ? '' : 's'}</small></span><button class="x-inline" data-action="cat-apagar" data-k="${esc(c)}" aria-label="Apagar categoria">×</button></div>`; }).join('') : '<p class="muted small">Nenhuma categoria ainda. Crie as de vocês, como Limpeza, Hortifrúti, Higiene…</p>'}
    <p class="muted small">Para colocar um produto numa categoria, toque nele na lista ou em Produtos.</p>`);
}
const linhaItem = c => `<div class="row item ${c.pego ? 'done' : ''}">
    <input type="checkbox" class="big-check" data-input="item-pego" data-id="${c.id}" ${c.pego ? 'checked' : ''} aria-label="Peguei">
    <span class="row-main" data-action="item-edit" data-id="${c.id}"><b>${c.qtd > 1 ? c.qtd + '× ' : ''}${esc(c.nome)}</b><small>${c.pego ? `peguei por ${money(c.pegoPreco || c.preco)} ${setaPreco(c, c.pegoPreco)}${c.pegoPor && c.pegoPor !== SESSION.user ? ` · ${esc(c.pegoPor)}` : ''}` : c.preco ? `último preço ${money(c.preco)}${c.unidade ? ' / ' + esc(c.unidade) : ''}` : 'sem preço ainda'}</small></span>
    <button class="x-inline" data-action="item-tirar" data-id="${c.id}" aria-label="Tirar da lista">×</button></div>`;
function listaItensHTML(lista) {
  const q = (P.buscaLista || '').trim().toLowerCase();
  if (!q) return agrupar(lista, linhaItem) || emptyState(P.catFiltro ? 'Nada desta categoria na lista.' : 'Lista vazia. Adicione o que falta em casa.');
  const naLista = lista.filter(c => c.nome.toLowerCase().includes(q));
  const fora = P.compras.filter(c => !c.naLista && c.nome.toLowerCase().includes(q)).sort((a, b) => a.nome.localeCompare(b.nome)).slice(0, 20);
  const novo = !P.compras.some(c => c.nome.toLowerCase() === q);
  return `${naLista.length ? `<h3 class="section">Na lista</h3>${naLista.map(linhaItem).join('')}` : ''}
    ${fora.length ? `<h3 class="section">Já usados antes</h3>${fora.map(c => `<div class="row item"><span class="row-main" data-action="item-edit" data-id="${c.id}"><b>${esc(c.nome)}</b><small>${c.preco ? 'último preço ' + money(c.preco) : 'sem preço'}${c.cat ? ' · ' + esc(c.cat) : ''}</small></span><button class="btn small" data-action="item-voltar" data-id="${c.id}">+ lista</button></div>`).join('')}` : ''}
    ${novo ? `<button class="btn ghost full" data-action="item-add">＋ Adicionar "${esc(P.buscaLista.trim())}"</button>` : ''}`;
}
function renderCompras() {
  const g = portalGate();
  const tab = P.tab;
  const listaToda = P.compras.filter(c => c.naLista);
  const lista = listaToda.filter(passaCat).sort((a, b) => (a.pego - b.pego) || a.nome.localeCompare(b.nome));
  const pegos = listaToda.filter(c => c.pego);
  const previsto = pegos.reduce((s, c) => s + (c.pegoPreco || c.preco) * c.qtd, 0);
  const estimado = listaToda.filter(c => !c.pego).reduce((s, c) => s + c.preco * c.qtd, 0);
  return `
  <h2 class="title">Lista de compras</h2>
  <div class="seg tabs3">${[['lista', 'Lista'], ['catalogo', 'Produtos'], ['balanco', 'Preços']].map(([k, l]) => `<button class="${tab === k ? 'on' : ''}" data-action="compras-tab" data-k="${k}">${l}</button>`).join('')}</div>
  ${g || (tab === 'lista' ? `
  <div class="card add-item">
    <input id="item-busca" data-input="item-busca" autocomplete="off" maxlength="80" value="${esc(P.buscaLista || '')}" placeholder="${P.catFiltro && P.catFiltro !== '__sem' ? `Adicionar em ${esc(P.catFiltro)}` : 'Adicionar item (ex.: arroz 5 kg)'}">
    <button class="btn primary" data-action="item-add">+</button>
  </div>
  ${catChips()}
  <div id="lista-itens">${listaItensHTML(lista)}</div>
  ${listaToda.length ? `<div class="card compras-tot"><span>Falta pegar ≈ <b>${money(estimado)}</b></span><span>No carrinho: <b>${money(previsto)}</b></span></div>` : ''}
  ${pegos.length ? `<button class="btn primary full big" data-action="compra-fechar">Fechar compra e lançar ${money(previsto)}</button><p class="muted small center">Abre o lançamento já preenchido para você conferir o valor e anexar o cupom.</p>` : ''}`
  : tab === 'catalogo' ? `
  <p class="muted small">Todo produto que já entrou na lista fica salvo aqui com o histórico de preço. Toque para editar ou escolher a categoria.</p>
  <label class="field"><input id="prod-busca" data-input="prod-busca" placeholder="Procurar produto" value="${esc(P.prodBusca || '')}"></label>
  ${catChips()}
  <div id="prod-lista">${prodListaHTML()}</div>`
  : renderBalanco())}`;
}
function prodListaHTML() {
  const q = (P.prodBusca || '').trim().toLowerCase();
  const l = [...P.compras].filter(passaCat).filter(c => !q || c.nome.toLowerCase().includes(q) || (c.cat || '').toLowerCase().includes(q)).sort((a, b) => a.nome.localeCompare(b.nome));
  return agrupar(l, c => `<div class="row"><span class="row-main" data-action="item-edit" data-id="${c.id}"><b>${esc(c.nome)}</b><small>${c.preco ? money(c.preco) : 'sem preço'}${c.unidade ? ' / ' + esc(c.unidade) : ''} · ${c.hist.length} registro${c.hist.length === 1 ? '' : 's'} de preço</small></span>${c.naLista ? '<span class="pill">na lista</span>' : `<button class="btn small ghost" data-action="item-voltar" data-id="${c.id}">+ lista</button>`}</div>`) || emptyState(q || P.catFiltro ? 'Nenhum produto encontrado.' : 'Nenhum produto ainda.');
}
function renderBalanco() {
  const mes = mesDe(today());
  const rows = P.compras.map(c => ({ c, agora: precoMes(c, mes), antes: precoAntes(c, mes) })).filter(x => x.agora != null && x.antes != null);
  const subiu = rows.filter(x => x.agora > x.antes).sort((a, b) => (b.agora / b.antes) - (a.agora / a.antes));
  const desceu = rows.filter(x => x.agora < x.antes).sort((a, b) => (a.agora / a.antes) - (b.agora / b.antes));
  const media = rows.length ? rows.reduce((s, x) => s + (x.agora - x.antes) / x.antes, 0) / rows.length * 100 : 0;
  const li = x => `<div class="row"><span class="row-main"><b>${esc(x.c.nome)}</b><small>${money(x.antes)} → ${money(x.agora)}</small></span>${setaPrecoFix(x.antes, x.agora)}</div>`;
  return `
  <div class="card balanco"><span class="muted small">Variação média dos produtos este mês</span>
    <b class="${media > 0 ? 'out' : media < 0 ? 'in' : ''}">${rows.length ? `${media > 0 ? '▲' : media < 0 ? '▼' : '='} ${Math.abs(media).toFixed(1).replace('.', ',')}%` : '—'}</b>
    <small class="muted">${rows.length ? `${rows.length} produto${rows.length > 1 ? 's' : ''} comprados este mês e antes · ${subiu.length} subiram · ${desceu.length} baixaram` : 'Aparece quando um produto for comprado em dois meses diferentes.'}</small></div>
  ${subiu.length ? `<h3 class="section">Subiram</h3>${subiu.map(li).join('')}` : ''}
  ${desceu.length ? `<h3 class="section">Baixaram</h3>${desceu.map(li).join('')}` : ''}`;
}
const setaPrecoFix = (a, n) => { const pct = Math.round((n - a) / a * 100); return n > a ? `<span class="preco up">▲ ${pct}%</span>` : `<span class="preco down">▼ ${-pct}%</span>`; };
function normNome(s) { return s.trim().replace(/\s+/g, ' ').slice(0, 80); }
async function itemAdd() {
  const el = $('#item-busca'); const nome = normNome(el.value); if (!nome) return;
  const ex = P.compras.find(c => c.nome.toLowerCase() === nome.toLowerCase());
  const obj = ex ? { ...ex, naLista: true, pego: false, pegoPreco: 0, qtd: 1 } : { id: uid(), nome, cat: P.catFiltro && P.catFiltro !== '__sem' ? P.catFiltro : '', unidade: '', preco: 0, naLista: true, qtd: 1, pego: false, pegoPreco: 0, pegoPor: '', hist: [], em: Date.now() };
  el.value = ''; P.buscaLista = '';
  await portalSave('compras', obj);
  $('#item-busca')?.focus();
}
function openItem(id) {
  const c = P.compras.find(x => x.id === id); if (!c) return;
  F = { kind: 'item', id, nome: c.nome, cat: c.cat || '', unidade: c.unidade, preco: c.preco ? (c.preco / 100).toFixed(2).replace('.', ',') : '', qtd: String(c.qtd) };
  const h = [...c.hist].reverse().slice(0, 12);
  openSheet(`
    <div class="sheet-head"><button class="icon-btn" data-action="close-sheet">✕</button><h2>Produto</h2><span></span></div>
    <label class="field"><span>Nome</span><input value="${esc(F.nome)}" maxlength="80" data-input="f" data-k="nome"></label>
    <div class="grid2"><label class="field"><span>Preço de referência</span><input inputmode="decimal" value="${esc(F.preco)}" data-input="f" data-k="preco" placeholder="0,00"></label>
    <label class="field"><span>Unidade</span><input value="${esc(F.unidade)}" maxlength="20" data-input="f" data-k="unidade" placeholder="kg, pacote, un…"></label></div>
    <label class="field"><span>Quantidade na lista</span><input inputmode="numeric" value="${esc(F.qtd)}" data-input="f" data-k="qtd"></label>
    <div class="field"><span>Categoria</span><div class="chips wrap" id="item-cats">${itemCatsHTML()}</div></div>
    <h3 class="section">Histórico de preço</h3>
    ${h.length ? h.map((x, i) => { const prev = h[i + 1]; return `<div class="row"><span class="row-main"><b>${money(x.p)}</b><small>${fmtDate(x.d)}</small></span>${prev && prev.p !== x.p ? setaPrecoFix(prev.p, x.p) : ''}</div>`; }).join('') : '<p class="muted small">O preço entra aqui toda vez que vocês marcarem o item como pego.</p>'}
    <div class="sheet-actions"><button class="btn ghost danger" data-action="item-apagar">Apagar produto</button><button class="btn primary grow" data-action="item-salvar">Salvar</button></div>
  `);
}
function itemCatsHTML() { return `<button class="chip ${!F.cat ? 'on' : ''}" data-action="item-cat" data-k="">Sem categoria</button>${todasCats().map(c => `<button class="chip ${F.cat === c ? 'on' : ''}" data-action="item-cat" data-k="${esc(c)}">${esc(c)}</button>`).join('')}<button class="chip ghost" data-action="item-cat-nova">＋ Nova</button>`; }
async function itemSalvar() {
  const c = P.compras.find(x => x.id === F.id); if (!c) return;
  const nome = normNome(F.nome || ''); if (!nome) return toast('Informe o nome.');
  const p = F.preco ? parseMoney(F.preco) : 0; if (isNaN(p) || p < 0) return toast('Preço inválido.');
  if (await portalSave('compras', { ...c, nome, cat: clip(F.cat, 30).trim(), unidade: clip(F.unidade, 20).trim(), preco: p, qtd: Math.min(999, Math.max(1, parseInt(F.qtd) || 1)) }, 'Produto salvo ✓')) closeSheet();
}
function pedirPreco(c) {
  F = { kind: 'pego', id: c.id, preco: ((c.pegoPreco || c.preco) / 100).toFixed(2).replace('.', ',') };
  openSheet(`
    <div class="sheet-head"><button class="icon-btn" data-action="close-sheet">✕</button><h2>${esc(c.nome)}</h2><span></span></div>
    <label class="field big"><span>Preço${c.unidade ? ' por ' + esc(c.unidade) : ''} hoje</span><input inputmode="decimal" value="${c.preco || c.pegoPreco ? esc(F.preco) : ''}" placeholder="0,00" data-input="f" data-k="preco" id="pego-preco"></label>
    ${c.preco ? `<p class="hint info">Último preço: ${money(c.preco)}. Se mudou, digite o novo e o app mostra se subiu ou baixou.</p>` : ''}
    <div class="sheet-actions"><button class="btn ghost" data-action="pego-sem">Sem preço</button><button class="btn primary grow" data-action="pego-ok">Peguei ✓</button></div>
  `);
  setTimeout(() => $('#pego-preco')?.select(), 50);
}
async function marcarPego(id, precoTxt) {
  const c = P.compras.find(x => x.id === id); if (!c) return;
  const p = precoTxt ? parseMoney(precoTxt) : 0;
  if (precoTxt && (isNaN(p) || p < 0)) return toast('Preço inválido.');
  const hist = [...c.hist];
  if (p) { const t = today(); const i = hist.findIndex(x => x.d === t); i >= 0 ? (hist[i] = { d: t, p }) : hist.push({ d: t, p }); }
  closeSheet();
  await portalSave('compras', { ...c, pego: true, pegoPreco: p, pegoPor: SESSION.user, preco: p || c.preco, hist: hist.slice(-60) });
}
function fecharCompra() {
  const pegos = P.compras.filter(c => c.naLista && c.pego);
  const total = pegos.reduce((s, c) => s + (c.pegoPreco || c.preco) * c.qtd, 0);
  F = { kind: 'caixa', total, valor: total ? (total / 100).toFixed(2).replace('.', ',') : '' };
  openSheet(`
    <div class="sheet-head"><button class="icon-btn" data-action="close-sheet">✕</button><h2>Fechar compra</h2><span></span></div>
    <p class="muted small">Pela lista deu <b>${money(total)}</b> (${pegos.length} ${pegos.length === 1 ? 'item' : 'itens'}). Se no caixa teve desconto, promoção ou algo pego por fora, digite o valor que realmente pagou.</p>
    <label class="field big"><span>Quanto deu no caixa?</span><input id="caixa-valor" inputmode="decimal" value="${esc(F.valor)}" data-input="f" data-k="valor" placeholder="0,00"></label>
    <p class="hint info" id="caixa-dif"></p>
    <div class="sheet-actions"><button class="btn primary grow" data-action="caixa-ok">Continuar e lançar</button></div>`);
  setTimeout(() => { const i = $('#caixa-valor'); if (i) { i.focus(); i.select(); } }, 200);
}
function caixaDif() { const v = parseMoney(F.valor); if (!v || isNaN(v)) return ''; const d = v - F.total; return d === 0 ? 'Bateu com a lista ✓' : d < 0 ? `${money(-d)} a menos que a lista (desconto/promoção)` : `${money(d)} a mais que a lista (itens por fora)`; }
function lancarCompra(valorCent) {
  const pegos = P.compras.filter(c => c.naLista && c.pego);
  P.fechando = pegos.map(c => c.id);
  const total = valorCent;
  openEntry(null, { fromCompra: true, type: 'out', category: 'mercado', amount: (total / 100).toFixed(2).replace('.', ','), motivo: `Mercado (${pegos.length} ${pegos.length === 1 ? 'item' : 'itens'})`, paraQue: pegos.map(c => (c.qtd > 1 ? c.qtd + '× ' : '') + c.nome).join(', ').slice(0, 300) });
  toast('Confira o valor do cupom e anexe a foto.', 3500);
}
async function compraLancada() {
  const ids = P.fechando || []; P.fechando = null;
  for (const id of ids) { const c = P.compras.find(x => x.id === id); if (c) await portalSave('compras', { ...c, naLista: false, pego: false, pegoPreco: 0, qtd: 1 }); }
  if (ids.length) toast('Compra lançada e lista limpa ✓');
}

/* ---------- Ações do Portal ---------- */
async function portalAction(a, d) {
  switch (a) {
    case 'notif-ok': try { await Notification.requestPermission(); } catch { } rerender(); return true;
    case 'recado-add': {
      const t = $('#recado-txt').value.trim(); if (!t) { toast('Escreva o recado.'); return true; }
      if (await portalSave('recados', { id: uid(), texto: t.slice(0, 1000), autor: SESSION.user, em: Date.now() }, 'Recado colado no mural 💌')) $('#recado-txt') && ($('#recado-txt').value = '');
      return true;
    }
    case 'recado-del': if (confirm('Tirar este recado do mural?')) await portalDelete('recados', d.id, 'Recado removido.'); return true;
    case 'tarefa-para': P.tarefaPara = d.k; $$('[data-action=tarefa-para]').forEach(b => b.classList.toggle('on', b.dataset.k === d.k)); return true;
    case 'tarefa-add': {
      const t = $('#tarefa-txt').value.trim(); if (!t) { toast('Escreva a tarefa.'); return true; }
      await portalSave('tarefas', { id: uid(), texto: t.slice(0, 200), autor: SESSION.user, para: P.tarefaPara || 'ambos', feita: false, feitaPor: '', em: Date.now() });
      return true;
    }
    case 'tarefa-del': if (confirm('Apagar esta tarefa?')) await portalDelete('tarefas', d.id); return true;
    case 'compras-tab': P.tab = d.k; rerender(); return true;
    case 'item-add': await itemAdd(); return true;
    case 'cat-filtro': P.catFiltro = P.catFiltro === d.k && d.k ? '' : d.k; rerender(); return true;
    case 'cats-gerir': abrirCats(); return true;
    case 'cat-criar': { const v = ($('#cat-nova')?.value || '').trim().slice(0, 30); if (!v) { toast('Escreva o nome.'); return true; } if (todasCats().some(c => c.toLowerCase() === v.toLowerCase())) { toast('Essa categoria já existe.'); return true; } if (await salvarCats([...P.compraCats, v])) { toast(`Categoria "${v}" criada ✓`); abrirCats(); } return true; }
    case 'cat-apagar': { const c = d.k; const n = P.compras.filter(x => x.cat === c); if (!confirm(`Apagar a categoria "${c}"?${n.length ? ` Os ${n.length} produto(s) dela ficam sem categoria.` : ''}`)) return true; for (const x of n) await fsSet('compras', { ...x, cat: '' }).then(() => { x.cat = ''; }).catch(() => {}); await salvarCats(P.compraCats.filter(x => x !== c)); if (P.catFiltro === c) P.catFiltro = ''; abrirCats(); rerender(); return true; }
    case 'item-cat': F.cat = d.k; $('#item-cats').innerHTML = itemCatsHTML(); return true;
    case 'item-cat-nova': { const v = (prompt('Nome da nova categoria:') || '').trim().slice(0, 30); if (!v) return true; if (!todasCats().some(c => c.toLowerCase() === v.toLowerCase())) await salvarCats([...P.compraCats, v]); F.cat = todasCats().find(c => c.toLowerCase() === v.toLowerCase()) || v; $('#item-cats').innerHTML = itemCatsHTML(); return true; }
    case 'item-edit': openItem(d.id); return true;
    case 'item-salvar': await itemSalvar(); return true;
    case 'item-apagar': if (confirm('Apagar este produto e o histórico de preço dele?')) { closeSheet(); await portalDelete('compras', F.id, 'Produto apagado.'); } return true;
    case 'item-tirar': { const c = P.compras.find(x => x.id === d.id); if (c) await portalSave('compras', { ...c, naLista: false, pego: false, pegoPreco: 0, qtd: 1 }, 'Tirado da lista (continua nos Produtos).'); return true; }
    case 'item-voltar': { const c = P.compras.find(x => x.id === d.id); P.buscaLista = ''; if (c) await portalSave('compras', { ...c, naLista: true, pego: false, pegoPreco: 0, qtd: 1 }, 'Voltou para a lista ✓'); return true; }
    case 'pego-ok': await marcarPego(F.id, F.preco); return true;
    case 'pego-sem': await marcarPego(F.id, ''); return true;
    case 'compra-fechar': fecharCompra(); return true;
    case 'caixa-ok': { const v = parseMoney(F.valor); if (!v || isNaN(v) || v <= 0) { toast('Digite o valor pago.'); return true; } lancarCompra(v); return true; }
  }
  return false;
}
async function portalInput(k, el) {
  if (k === 'prod-busca') { P.prodBusca = el.value; const l = $('#prod-lista'); if (l) l.innerHTML = prodListaHTML(); return true; }
  if (k === 'tarefa-ok') {
    const t = P.tarefas.find(x => x.id === el.dataset.id); if (!t) return true;
    await portalSave('tarefas', { ...t, feita: el.checked, feitaPor: el.checked ? SESSION.user : '' }, el.checked ? 'Feito! ✓' : '');
    return true;
  }
  if (k === 'item-pego') {
    const c = P.compras.find(x => x.id === el.dataset.id); if (!c) return true;
    if (el.checked) { el.checked = false; pedirPreco(c); }
    else await portalSave('compras', { ...c, pego: false, pegoPreco: 0, pegoPor: '' });
    return true;
  }
  return false;
}


/* =====================================================================
   PORTAL — parte 2: criptografia, chat, agenda, cardápio, viagens,
   relacionamento (memórias, sonhos, roletas), perfil/humor, utilidades
   ===================================================================== */
const OUTRO = () => SESSION.user === 'Henrique' ? 'Paula' : 'Henrique';
PORTAL_COLS.push('perfil', 'chat', 'agenda', 'cardapio', 'viagens', 'memorias', 'sonhos', 'roletas', 'util');
PORTAL_VIEWS.push('chat', 'agenda', 'cardapio', 'viagens', 'memorias', 'sonhos', 'roletas', 'perfil', 'util');
Object.assign(VIEWS, { chat: renderChat, agenda: renderAgenda, cardapio: renderCardapio, viagens: renderViagens, memorias: renderMemorias, sonhos: renderSonhos, roletas: renderRoletas, perfil: renderPerfil, util: renderUtil });
for (const c of PORTAL_COLS) P[c] = P[c] || [];
P.plain = {};

/* ---------- Limpeza genérica do que vem do banco ---------- */
function cleanAny(v, depth = 0) {
  if (v === null || typeof v === 'boolean') return v;
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v === 'string') return v.slice(0, 60000);
  if (depth > 4) return null;
  if (Array.isArray(v)) return v.slice(0, 200).map(x => cleanAny(x, depth + 1));
  if (typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v).slice(0, 60)) if (/^[\w-]{1,40}$/.test(k)) o[k] = cleanAny(x, depth + 1); return o; }
  return null;
}
const _cleanOld = cleanPortal;
const SECRETAS = ['recados', 'memorias', 'agenda'];
cleanPortal = function (col, o) {
  if (SECRETAS.includes(col) && o && o.enc) { if (!okFsId(o.id)) return null; return { id: o.id, enc: String(o.enc).slice(0, 900000), em: Number(o.em) || 0 }; }
  if (['recados', 'compras', 'tarefas'].includes(col)) return _cleanOld(col, o);
  if (!o || !okFsId(o.id)) return null;
  const r = cleanAny(o); r.id = o.id; return r;
};

/* ---------- Criptografia de ponta a ponta (ECDH P-256 + AES-GCM) ----------
   Cada um tem um par de chaves. A chave privada fica guardada no banco
   TRANCADA com a senha da pessoa (PBKDF2 310 mil rodadas). A chave do casal
   nasce da combinação das duas — nem o Google consegue ler. */
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function kek(pass, salt) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 310000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function fsMerge(col, id, obj) {
  const mask = Object.keys(obj).map(k => 'updateMask.fieldPaths=' + encodeURIComponent(k)).join('&');
  await fsReq('PATCH', `/${col}/${id}`, { fields: toFS(obj).mapValue.fields }, '?' + mask);
  await bumpVersion();
}
async function ensureKeys(user, pass) {
  try {
    const d = await fsReq('GET', '/perfil/' + user);
    const me = d ? docToObj(d) : {};
    if (me.wrapped && me.salt && me.pub) {
      const k = await kek(pass, unb64(me.salt));
      const w = unb64(me.wrapped);
      const pk = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: w.slice(0, 12) }, k, w.slice(12));
      P.priv = await crypto.subtle.importKey('pkcs8', pk, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveKey']);
      return true;
    }
    const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveKey']);
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await kek(pass, salt), await crypto.subtle.exportKey('pkcs8', kp.privateKey));
    const wrapped = new Uint8Array(12 + ct.byteLength); wrapped.set(iv); wrapped.set(new Uint8Array(ct), 12);
    await fsMerge('perfil', user, { pub: JSON.stringify(await crypto.subtle.exportKey('jwk', kp.publicKey)), wrapped: b64(wrapped), salt: b64(salt) });
    P.priv = await crypto.subtle.importKey('pkcs8', await crypto.subtle.exportKey('pkcs8', kp.privateKey), { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveKey']);
    return true;
  } catch (e) { console.warn('chaves', e); P.priv = null; return false; }
}
async function chaveCasal() {
  if (P.shared) return P.shared;
  const outro = P.perfil.find(p => p.id === OUTRO());
  if (!P.priv || !outro?.pub) return null;
  const pub = await crypto.subtle.importKey('jwk', JSON.parse(outro.pub), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  P.shared = await crypto.subtle.deriveKey({ name: 'ECDH', public: pub }, P.priv, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return P.shared;
}
async function cifrar(txt) {
  const k = await chaveCasal(); if (!k) throw new Error(`A criptografia liga quando ${OUTRO()} entrar no app atualizado pela primeira vez.`);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(txt));
  return b64(iv) + '.' + b64(ct);
}
async function decifrar(s) {
  try { const k = await chaveCasal(); if (!k || !s) return null; const [iv, ct] = s.split('.'); return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, k, unb64(ct))); }
  catch { return null; }
}
async function decifrarTudo() {
  for (const m of P.chat) if (m.enc && !(m.id in P.plain)) P.plain[m.id] = await decifrar(m.enc);
  P.plainEnc = P.plainEnc || {};
  for (const u of P.util) if (u.enc && P.plainEnc[u.id] !== u.enc) { P.plainEnc[u.id] = u.enc; const t = await decifrar(u.enc); try { P.plain[u.id] = t ? JSON.parse(t) : null; } catch { P.plain[u.id] = null; } }
}
const cifraPronta = () => !!(P.priv && P.perfil.find(p => p.id === OUTRO())?.pub);
function avisoCifra() {
  if (!P.priv) return `<div class="card alert soft"><b>🔒 Criptografia desligada neste celular</b><span>Saia e entre de novo com internet para ligar.</span></div>`;
  if (!cifraPronta()) return `<div class="card alert soft"><b>🔒 Aguardando ${OUTRO()}</b><span>Assim que ${OUTRO()} entrar no app atualizado, a área trancada liga para os dois.</span></div>`;
  return '';
}

/* ---------- Gancho: depois de carregar, decifra e confere lembretes ---------- */
const _portalLoad = portalLoad;
portalLoad = async function (force) {
  const antesChat = new Set(P.chat.map(m => m.id));
  await _portalLoad(force);
  P.shared = P.shared || null;
  await decifrarTudo();
  const novos = P.chat.filter(m => !antesChat.has(m.id) && m.de !== SESSION.user);
  if (antesChat.size && novos.length) avisar(`Mensagem de ${OUTRO()}`, P.plain[novos[novos.length - 1].id] || '🔒 mensagem');
  lembretesAgenda();
  if (['chat', 'util', 'hub'].includes(curView())) rerender();
};

/* ---------- Helpers de formulário em folha ---------- */
const dsKey = el => el.dataset.k;
function sheet(title, body, actions) {
  openSheet(`<div class="sheet-head"><button class="icon-btn" data-action="close-sheet">✕</button><h2>${title}</h2><span></span></div>${body}<div class="sheet-actions">${actions}</div>`);
}
const fld = (label, k, v = '', extra = '') => `<label class="field"><span>${label}</span><input value="${esc(v ?? '')}" data-input="f" data-k="${k}" ${extra}></label>`;
const area = (label, k, v = '', extra = '') => `<label class="field"><span>${label}</span><textarea rows="3" data-input="f" data-k="${k}" ${extra}>${esc(v ?? '')}</textarea></label>`;
const novoId = () => uid();

/* =================== CHAT =================== */
function renderChat() {
  const g = portalGate(); if (g) return `<h2 class="title">Chat</h2>${g}`;
  const msgs = [...P.chat].sort((a, b) => a.em - b.em).slice(-200);
  return `
  <h2 class="title">Chat 🔒</h2>
  ${avisoCifra()}
  <div class="chat" id="chat-box">${msgs.map(m => `<div class="bolha ${m.de === SESSION.user ? 'eu' : 'ele'}"><p>${P.plain[m.id] != null ? esc(P.plain[m.id]) : '<i>🔒 não deu para abrir</i>'}</p><small>${quando(m.em)}</small></div>`).join('') || emptyState('Nenhuma mensagem ainda.')}</div>
  <div class="chat-input"><textarea id="chat-txt" rows="1" maxlength="2000" placeholder="Mensagem para ${OUTRO()}…" ${cifraPronta() ? '' : 'disabled'}></textarea><button class="btn primary" data-action="chat-enviar" ${cifraPronta() ? '' : 'disabled'} aria-label="Enviar">➤</button></div>
  <p class="muted small center">Criptografia de ponta a ponta: só vocês dois conseguem ler.</p>`;
}
async function chatEnviar() {
  const el = $('#chat-txt'); const t = el.value.trim(); if (!t) return;
  try { const enc = await cifrar(t.slice(0, 2000)); const id = novoId(); P.plain[id] = t; el.value = ''; await portalSave('chat', { id, de: SESSION.user, enc, em: Date.now() }); setTimeout(() => { const b = $('#chat-box'); if (b) b.scrollTop = b.scrollHeight; window.scrollTo(0, document.body.scrollHeight); }, 50); }
  catch (e) { toast(e.message); }
}

/* =================== AGENDA DO CASAL =================== */
const TIPOS_AG = { compromisso: ['📌', 'Compromisso'], aniversario: ['🎂', 'Aniversário'], especial: ['💞', 'Data especial'] };
function proximaData(e, hoje = today()) {
  if (!e.anual) return e.data;
  const y = +hoje.slice(0, 4); let d = `${y}${e.data.slice(4)}`;
  if (d < hoje) d = `${y + 1}${e.data.slice(4)}`;
  return d;
}
const diasAte = d => Math.round((new Date(d + 'T12:00') - new Date(today() + 'T12:00')) / 86400000);
function proximosEventos(n = 30) {
  return P.agenda.filter(e => okDate(e.data)).map(e => ({ e, d: proximaData(e) })).filter(x => diasAte(x.d) >= 0 && diasAte(x.d) <= n).sort((a, b) => a.d.localeCompare(b.d) || (a.e.hora || '').localeCompare(b.e.hora || ''));
}
function lembretesAgenda() {
  for (const { e, d } of proximosEventos(1)) {
    const k = `cofre:lembrete:${e.id}:${d}`;
    if (localStorage.getItem(k)) continue;
    localStorage.setItem(k, '1');
    const dd = diasAte(d);
    avisar(`${TIPOS_AG[e.tipo]?.[0] || '📌'} ${dd === 0 ? 'Hoje' : 'Amanhã'}`, `${e.titulo}${e.hora ? ' às ' + e.hora : ''}`);
  }
}
function renderAgenda() {
  const g = portalGate(); if (g) return `<h2 class="title">Agenda do casal</h2>${g}`;
  const prox = proximosEventos(400);
  const quandoTxt = d => { const n = diasAte(d); return n === 0 ? 'Hoje' : n === 1 ? 'Amanhã' : n < 7 ? `Em ${n} dias` : fmtDate(d); };
  return `
  <h2 class="title">Agenda do casal</h2>
  <button class="btn primary full" data-action="ag-novo">+ Novo compromisso ou data</button>
  ${prox.map(({ e, d }) => `<div class="row" data-action="ag-edit" data-id="${e.id}"><span class="dir ev">${TIPOS_AG[e.tipo]?.[0] || '📌'}</span><span class="row-main"><b>${esc(e.titulo)}</b><small>${quandoTxt(d)}${e.hora ? ' · ' + esc(e.hora) : ''}${e.anual ? ' · todo ano' : ''}${e.quem && e.quem !== 'ambos' ? ' · ' + esc(e.quem) : ''}</small></span></div>`).join('') || emptyState('Nada marcado. Que tal colocar os aniversários?')}
  <p class="muted small center">Você recebe um aviso no dia anterior e no dia, quando abrir o app.</p>`;
}
function agForm(id) {
  const e = id ? P.agenda.find(x => x.id === id) : null;
  F = { kind: 'ag', id: e?.id || null, titulo: e?.titulo || '', data: e?.data || today(), hora: e?.hora || '', tipo: e?.tipo || 'compromisso', anual: !!e?.anual, quem: e?.quem || 'ambos', nota: e?.nota || '' };
  sheet(e ? 'Editar' : 'Novo na agenda', `
    ${fld('O quê', 'titulo', F.titulo, 'maxlength="80" placeholder="Ex.: Dentista, aniversário da mãe…"')}
    <div class="chips wrap">${Object.entries(TIPOS_AG).map(([k, [ic, l]]) => `<button class="chip ${F.tipo === k ? 'on' : ''}" data-action="f-chip" data-g="tipo" data-k="${k}">${ic} ${l}</button>`).join('')}</div>
    <div class="grid2">${fld('Data', 'data', F.data, 'type="date"')}${fld('Hora (opcional)', 'hora', F.hora, 'type="time"')}</div>
    <label class="check-row row"><input type="checkbox" data-input="f-check" data-k="anual" ${F.anual ? 'checked' : ''}><span class="row-main"><b>Repete todo ano</b><small>Aniversários e datas especiais</small></span></label>
    <div class="chips">${['ambos', 'Henrique', 'Paula'].map(p => `<button class="chip ${F.quem === p ? 'on' : ''}" data-action="f-chip" data-g="quem" data-k="${p}">${p === 'ambos' ? 'Os dois' : p}</button>`).join('')}</div>
    ${area('Observação', 'nota', F.nota, 'maxlength="500"')}`,
    `${e ? '<button class="btn ghost danger" data-action="ag-del">Apagar</button>' : ''}<button class="btn primary grow" data-action="ag-salvar">Salvar</button>`);
}
async function agSalvar() {
  if (!F.titulo.trim()) return toast('Escreva o que é.'); if (!okDate(F.data)) return toast('Data inválida.');
  const o = { id: F.id || novoId(), titulo: F.titulo.trim().slice(0, 80), data: F.data, hora: /^\d\d:\d\d$/.test(F.hora) ? F.hora : '', tipo: F.tipo, anual: !!F.anual, quem: F.quem, nota: F.nota.slice(0, 500), autor: SESSION.user, em: Date.now() };
  if (await portalSave('agenda', o, 'Salvo na agenda ✓')) closeSheet();
}

/* =================== CARDÁPIO DA SEMANA + IA =================== */
const DIAS = [['seg', 'Segunda'], ['ter', 'Terça'], ['qua', 'Quarta'], ['qui', 'Quinta'], ['sex', 'Sexta'], ['sab', 'Sábado'], ['dom', 'Domingo']];
const REFS = [['cafe', '☕ Café'], ['almoco', '🍛 Almoço'], ['janta', '🌙 Janta']];
const QUEM_COME = { ambos: '👫 Os dois', Henrique: '🙋‍♂️ Henrique', Paula: '🙋‍♀️ Paula' };
const slotTxt = v => typeof v === 'string' ? v : (v && v.t) || '';
const slotQuem = v => (v && typeof v === 'object' && QUEM_COME[v.q]) ? v.q : 'ambos';
const tagQuem = q => q === 'ambos' ? '' : `<span class="tag-quem q-${q === 'Henrique' ? 'h' : 'p'}">só ${q}</span>`;
function segundaDe(ds) { const d = new Date(ds + 'T12:00'); const w = (d.getDay() + 6) % 7; d.setDate(d.getDate() - w); return isoDate(d); }
P.semana = null;
function semanaDoc() { const id = 'sem-' + (P.semana || segundaDe(today())); return P.cardapio.find(c => c.id === id) || { id, dias: {}, extras: '', ia: null }; }
function renderCardapio() {
  const g = portalGate(); if (g) return `<h2 class="title">Cardápio</h2>${g}`;
  P.semana = P.semana || segundaDe(today());
  const doc = semanaDoc(), hojeK = DIAS[(new Date().getDay() + 6) % 7][0], ehEsta = P.semana === segundaDe(today());
  const ia = doc.ia;
  return `
  <h2 class="title">Cardápio da semana</h2>
  <div class="month-nav"><button class="icon-btn" data-action="card-sem" data-d="-7">‹</button><b>Semana de ${fmtDate(P.semana)}</b><button class="icon-btn" data-action="card-sem" data-d="7">›</button></div>
  ${DIAS.map(([k, l], i) => { const d = doc.dias?.[k] || {}; return `<div class="card dia-card ${ehEsta && k === hojeK ? 'hoje' : ''}"><div class="dia-head"><b>${l}</b><small>${fmtDate(addDias(P.semana, i))}</small></div>
    ${REFS.map(([r, rl]) => `<button class="ref" data-action="card-edit" data-dia="${k}" data-ref="${r}"><span>${rl}</span><b>${slotTxt(d[r]) ? esc(slotTxt(d[r])) + ' ' + tagQuem(slotQuem(d[r])) : '<i class="muted">toque para definir</i>'}</b></button>`).join('')}</div>`; }).join('')}
  <div class="card"><b>Receitas extras / lanches</b><p class="pre">${doc.extras ? esc(doc.extras) : '<span class="muted">Nada ainda.</span>'}</p><button class="btn ghost small" data-action="card-edit" data-dia="extras">Editar</button></div>
  ${blocoComOQueTenho()}
  <div class="card ia-card"><h3>✨ O que comprar para essa semana</h3>
    ${ia?.itens?.length ? `<p class="muted small">Sugestão da IA (${esc(ia.quando || '')}). Confira antes de comprar.</p>
      ${ia.porDia?.length ? ia.porDia.map(x => `<p class="ia-dia"><b>${esc(x.dia || '')}:</b> ${esc(x.prato || '')} — <span class="muted">não esqueça ${esc((x.comprar || []).join(', '))}</span></p>`).join('') : ''}
      <div class="chips wrap">${ia.itens.map(it => `<span class="chip">${esc(it)}</span>`).join('')}</div>
      ${ia.dica ? `<p class="hint info">${esc(ia.dica)}</p>` : ''}
      <button class="btn primary full" data-action="ia-lista">Mandar tudo para a lista de compras</button>` : '<p class="muted small">Monte o cardápio e peça para a IA listar os ingredientes. Ela já sabe que vocês não comem carne de porco.</p>'}
    <button class="btn ${ia?.itens?.length ? 'ghost' : 'primary'} full" data-action="ia-pedir" id="ia-btn">${ia?.itens?.length ? 'Pedir de novo' : 'Pedir sugestões para a IA'}</button></div>`;
}
const addDias = (ds, n) => { const d = new Date(ds + 'T12:00'); d.setDate(d.getDate() + n); return isoDate(d); };
function cardEdit(dia, ref) {
  const doc = semanaDoc();
  const v = dia === 'extras' ? null : doc.dias?.[dia]?.[ref];
  F = { kind: 'card', dia, ref, txt: dia === 'extras' ? doc.extras || '' : slotTxt(v), quem: slotQuem(v) };
  const nome = dia === 'extras' ? 'Receitas extras' : `${DIAS.find(d => d[0] === dia)[1]} · ${REFS.find(r => r[0] === ref)[1]}`;
  sheet(nome, dia === 'extras' ? area('Receitas, lanches, sobremesas…', 'txt', F.txt, 'maxlength="1500" rows="6"') : fld('O que vai ter', 'txt', F.txt, 'maxlength="120" placeholder="Ex.: Estrogonofe de frango"') +
    `<div class="field"><span>Quem vai comer?</span><div class="chips wrap">${Object.entries(QUEM_COME).map(([k, l]) => `<button class="chip ${F.quem === k ? 'on' : ''}" data-action="f-chip" data-g="quem" data-k="${k}">${l}</button>`).join('')}</div></div>`,
    `<button class="btn primary grow" data-action="card-salvar">Salvar</button>`);
}
async function cardSalvar() {
  const doc = structuredClone(semanaDoc()); doc.dias = doc.dias || {};
  if (F.dia === 'extras') doc.extras = F.txt.slice(0, 1500); else { doc.dias[F.dia] = doc.dias[F.dia] || {}; doc.dias[F.dia][F.ref] = F.txt.trim() ? { t: F.txt.trim().slice(0, 120), q: QUEM_COME[F.quem] ? F.quem : 'ambos' } : ''; }
  doc.em = Date.now();
  if (await portalSave('cardapio', doc)) closeSheet();
}
async function iaPedir() {
  const doc = semanaDoc();
  const linhas = DIAS.map(([k, l]) => { const d = doc.dias?.[k] || {}; const p = REFS.map(([r, rl]) => slotTxt(d[r]) ? `${rl.slice(2)}: ${slotTxt(d[r])} (${slotQuem(d[r]) === 'ambos' ? '2 pessoas' : '1 pessoa, só ' + slotQuem(d[r])})` : '').filter(Boolean).join('; '); return p ? `${l}: ${p}` : ''; }).filter(Boolean);
  if (!linhas.length && !doc.extras) return toast('Coloque pelo menos um prato no cardápio.');
  const naLista = P.compras.filter(c => c.naLista).map(c => c.nome);
  const prompt = `Você ajuda um casal brasileiro a fazer compras de mercado. Eles NÃO comem carne de porco (nem bacon, linguiça de porco, presunto, pernil, banha). Se algum prato normalmente leva porco, sugira a troca.
Cardápio da semana:
${linhas.join('\n')}
${doc.extras ? 'Receitas extras: ' + doc.extras : ''}
Já está na lista de compras: ${naLista.join(', ') || 'nada'}.
Responda SOMENTE em JSON, em português, no formato:
{"porDia":[{"dia":"Segunda","prato":"...","comprar":["frango","creme de leite"]}],"itens":["lista única e sem repetição dos ingredientes a comprar, com quantidade aproximada respeitando quantas pessoas comem cada refeição, sem itens que já estão na lista"],"dica":"uma dica curta"}`;
  const b = $('#ia-btn'); if (b) { b.disabled = true; b.textContent = 'Pensando…'; }
  try {
    const r = await scriptCall('ia', { prompt });
    const j = lerJSONdaIA(r.texto);
    const ia = { quando: new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }), modelo: r.modelo,
      porDia: (j.porDia || []).slice(0, 21).map(x => ({ dia: String(x.dia || '').slice(0, 20), prato: String(x.prato || '').slice(0, 120), comprar: (x.comprar || []).slice(0, 15).map(s => String(s).slice(0, 60)) })),
      itens: (j.itens || []).slice(0, 60).map(s => String(s).slice(0, 60)), dica: String(j.dica || '').slice(0, 300) };
    await portalSave('cardapio', { ...structuredClone(doc), ia, em: Date.now() }, 'Sugestões prontas ✨');
  } catch (e) { toast(e.message || 'A IA não respondeu.', 4500); rerender(); }
}
async function iaParaLista() {
  const ia = semanaDoc().ia; if (!ia?.itens?.length) return;
  let n = 0;
  for (const it of ia.itens) {
    const nome = normNome(it); if (!nome) continue;
    const ex = P.compras.find(c => c.nome.toLowerCase() === nome.toLowerCase());
    if (ex?.naLista) continue;
    await portalSave('compras', ex ? { ...ex, naLista: true, pego: false, pegoPreco: 0, qtd: 1 } : { id: novoId(), nome, unidade: '', preco: 0, naLista: true, qtd: 1, pego: false, pegoPreco: 0, pegoPor: '', hist: [], em: Date.now() });
    n++;
  }
  toast(`${n} ite${n === 1 ? 'm foi' : 'ns foram'} para a lista ✓`);
}

/* =================== VIAGENS (fora da parte fiscal) =================== */
function renderViagens() {
  const g = portalGate(); if (g) return `<h2 class="title">Viagens</h2>${g}`;
  if (P.viagemAberta) return renderViagem(P.viagens.find(v => v.id === P.viagemAberta));
  const vs = [...P.viagens].sort((a, b) => (a.ida || '9').localeCompare(b.ida || '9'));
  return `
  <h2 class="title">Viagens ✈</h2>
  <button class="btn primary full" data-action="vg-novo">+ Planejar viagem</button>
  ${vs.map(v => { const t = (v.gastos || []).reduce((s, x) => s + (x.valor || 0), 0); return `<div class="row" data-action="vg-abrir" data-id="${v.id}"><span class="dir ev">✈</span><span class="row-main"><b>${esc(v.nome)}</b><small>${esc(v.destino || '')}${v.ida ? ' · ' + fmtDate(v.ida) : ''}${v.ida && diasAte(v.ida) > 0 ? ` · faltam ${diasAte(v.ida)} dias` : ''}</small></span><b>${money(t)}</b></div>`; }).join('') || emptyState('Nenhuma viagem planejada ainda.')}
  <p class="muted small center">Os valores das viagens são só planejamento: não entram nas finanças nem nos relatórios do contador.</p>`;
}
function renderViagem(v) {
  if (!v) { P.viagemAberta = null; return renderViagens(); }
  const total = (v.gastos || []).reduce((s, x) => s + (x.valor || 0), 0), orc = v.orcamento || 0;
  return `
  <button class="btn ghost small" data-action="vg-voltar">‹ Viagens</button>
  <h2 class="title">${esc(v.nome)}</h2>
  <p class="muted">${esc(v.destino || '')}${v.ida ? ` · ${fmtDate(v.ida)}${v.volta ? ' a ' + fmtDate(v.volta) : ''}` : ''}</p>
  <div class="card">${orc ? bar('Previsto x orçamento', total, orc) : `<b>Total previsto: ${money(total)}</b>`}</div>
  <h3 class="section">Gastos previstos</h3>
  ${(v.gastos || []).map((x, i) => `<div class="row"><span class="row-main"><b>${esc(x.desc)}</b></span><b>${money(x.valor)}</b><button class="x-inline" data-action="vg-gdel" data-i="${i}">×</button></div>`).join('')}
  <div class="card add-item"><input id="vg-gdesc" maxlength="60" placeholder="Hotel, passagem, comida…"><input id="vg-gval" inputmode="decimal" placeholder="0,00" style="max-width:100px"><button class="btn primary" data-action="vg-gadd">+</button></div>
  <h3 class="section">Checklist</h3>
  ${(v.check || []).map((x, i) => `<label class="row check-row task ${x.ok ? 'done' : ''}"><input type="checkbox" data-input="vg-ck" data-i="${i}" ${x.ok ? 'checked' : ''}><span class="row-main"><b>${esc(x.t)}</b></span><button class="x-inline" data-action="vg-cdel" data-i="${i}">×</button></label>`).join('')}
  <div class="card add-item"><input id="vg-ctxt" maxlength="80" placeholder="Levar carregador, reservar hotel…"><button class="btn primary" data-action="vg-cadd">+</button></div>
  <div class="sheet-actions"><button class="btn ghost danger" data-action="vg-del">Apagar viagem</button><button class="btn ghost grow" data-action="vg-editar">Editar dados</button></div>`;
}
function vgForm(id) {
  const v = id ? P.viagens.find(x => x.id === id) : null;
  F = { kind: 'vg', id: v?.id || null, nome: v?.nome || '', destino: v?.destino || '', ida: v?.ida || '', volta: v?.volta || '', orcamento: v?.orcamento ? (v.orcamento / 100).toFixed(2).replace('.', ',') : '' };
  sheet(v ? 'Editar viagem' : 'Nova viagem', `${fld('Nome', 'nome', F.nome, 'maxlength="60" placeholder="Ex.: Praia em janeiro"')}${fld('Destino', 'destino', F.destino, 'maxlength="60"')}
    <div class="grid2">${fld('Ida', 'ida', F.ida, 'type="date"')}${fld('Volta', 'volta', F.volta, 'type="date"')}</div>${fld('Orçamento total (opcional)', 'orcamento', F.orcamento, 'inputmode="decimal" placeholder="0,00"')}`,
    `<button class="btn primary grow" data-action="vg-salvar">Salvar</button>`);
}
async function vgUpd(fn) { const v = structuredClone(P.viagens.find(x => x.id === P.viagemAberta)); if (!v) return; fn(v); v.em = Date.now(); await portalSave('viagens', v); }

/* =================== RELACIONAMENTO =================== */
function relHead(t) { return `<div class="rel-head"><h2 class="title">${t}</h2></div>`; }
// Memórias
function renderMemorias() {
  const g = portalGate(); if (g) return `<div class="rel">${relHead('Memórias')}${g}</div>`;
  const ms = [...P.memorias].sort((a, b) => b.data.localeCompare(a.data));
  const porMes = {}; for (const m of ms) (porMes[m.data.slice(0, 7)] ||= []).push(m);
  return `<div class="rel">
  ${relHead('Nossas memórias 💕')}
  <button class="btn primary full" data-action="mem-novo">+ Guardar um momento</button>
  ${Object.entries(porMes).map(([mes, l]) => `<h3 class="section">${MESES[+mes.slice(5) - 1]} ${mes.slice(0, 4)}</h3>${l.map(m => `<div class="card mem" data-action="mem-edit" data-id="${m.id}">
    ${(m.thumbs || []).length ? `<div class="mem-fotos">${m.thumbs.map((t, i) => /^data:image\/(jpeg|png|webp);base64,/.test(t) ? `<img src="${t}" alt="" data-action="mem-foto" data-id="${m.id}" data-i="${i}">` : '').join('')}</div>` : ''}${(m.fotos || []).some(f => String(f).startsWith('local:')) ? '<small class="muted">⏳ foto aguardando envio ao Drive</small>' : ''}
    <b>${esc(m.titulo)}</b><small>${fmtDateLong(m.data)} · ${esc(m.autor)}</small>${m.texto ? `<p>${esc(m.texto)}</p>` : ''}</div>`).join('')}`).join('') || emptyState('Guardem aqui os momentos especiais de vocês.')}
  <p class="muted small center">As fotos originais vão para a pasta "Álbum do Casal" no Google Drive. Enquanto não sobem, ficam guardadas no celular de quem tirou. Toque numa foto para ver em tamanho grande.</p></div>`;
}
async function miniatura(file, max = 360) {
  const img = await createImageBitmap(file); const s = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.7);
}
function memForm(id) {
  const m = id ? P.memorias.find(x => x.id === id) : null;
  F = { kind: 'mem', id: m?.id || null, titulo: m?.titulo || '', data: m?.data || today(), texto: m?.texto || '', fotosItens: (m?.thumbs || []).map((t, i) => ({ t, d: (m.fotos || [])[i] || '' })) };
  drawMem(!!m);
}
function drawMem(edit) {
  sheet(edit ? 'Memória' : 'Novo momento', `${fld('Título', 'titulo', F.titulo, 'maxlength="80" placeholder="Ex.: Nosso primeiro encontro"')}${fld('Dia', 'data', F.data, 'type="date"')}${area('Conte como foi', 'texto', F.texto, 'maxlength="2000" rows="4"')}
    <div class="mem-fotos edit">${F.fotosItens.map((x, i) => `<div><img src="${x.t}" alt=""><button class="x-inline" data-action="mem-fdel" data-i="${i}">×</button></div>`).join('')}</div>
    ${F.fotosItens.length < 4 ? `<label class="btn ghost full">📷 Adicionar fotos<input type="file" accept="image/*" multiple hidden data-input="mem-fotos"></label>` : ''}`,
    `${edit ? '<button class="btn ghost danger" data-action="mem-del">Apagar</button>' : ''}<button class="btn primary grow" data-action="mem-salvar">Salvar</button>`);
}
async function memSalvar() {
  if (!F.titulo.trim()) return toast('Dê um título.'); if (!okDate(F.data)) return toast('Data inválida.');
  const id = F.id || novoId(), its = F.fotosItens.slice(0, 4);
  for (const x of its) if (x.file) { try { const meta = await saveFile(x.file, x.file.name || 'foto.jpg'); x.d = 'local:' + meta.id; } catch { x.d = ''; } delete x.file; }
  const old = P.memorias.find(x => x.id === id);
  if (await portalSave('memorias', { id, titulo: F.titulo.trim().slice(0, 80), data: F.data, texto: F.texto.slice(0, 2000), thumbs: its.map(x => x.t), fotos: its.map(x => x.d || ''), autor: old?.autor || SESSION.user, em: Date.now() }, 'Memória guardada 💕')) { closeSheet(); albumSync(); }
}
// Sonhos
function renderSonhos() {
  const g = portalGate(); if (g) return `<div class="rel">${relHead('Sonhos')}${g}</div>`;
  const ab = P.sonhos.filter(s => !s.feito).sort((a, b) => (a.prazo || '9').localeCompare(b.prazo || '9')), fe = P.sonhos.filter(s => s.feito);
  const row = s => `<label class="row check-row task ${s.feito ? 'done' : ''}"><input type="checkbox" data-input="sonho-ok" data-id="${s.id}" ${s.feito ? 'checked' : ''}><span class="row-main"><b>${s.tipo === 'objetivo' ? '🎯' : '✨'} ${esc(s.texto)}</b><small>${s.prazo ? 'até ' + esc(s.prazo) + ' · ' : ''}${esc(s.autor)}</small></span><button class="x-inline" data-action="sonho-del" data-id="${s.id}">×</button></label>`;
  return `<div class="rel">
  ${relHead('Sonhos e objetivos ✨')}
  <div class="card"><input id="sonho-txt" class="inp" maxlength="140" placeholder="Viajar para…, nossa casa própria, um cachorro…">
    <div class="chips">${[['sonho', '✨ Sonho'], ['objetivo', '🎯 Objetivo']].map(([k, l]) => `<button class="chip ${(P.sonhoTipo || 'sonho') === k ? 'on' : ''}" data-action="sonho-tipo" data-k="${k}">${l}</button>`).join('')}<input id="sonho-prazo" class="inp small-inp" maxlength="20" placeholder="Prazo (ex.: 2028)"></div>
    <button class="btn primary full" data-action="sonho-add">Sonhar junto</button></div>
  ${ab.map(row).join('') || emptyState('Qual é o primeiro sonho de vocês?')}
  ${fe.length ? `<h3 class="section">Realizados 🎉</h3>${fe.map(row).join('')}` : ''}</div>`;
}
// Roletas
const ROLETA_PADRAO = { encontros: ['Cinema', 'Piquenique', 'Jantar fora', 'Noite de jogos', 'Cozinhar juntos', 'Caminhada ao pôr do sol', 'Sorveteria', 'Maratona de série'], comidas: ['Pizza', 'Hambúrguer', 'Japonesa', 'Açaí', 'Pastel', 'Marmita caseira', 'Esfiha', 'Churrasco'] };
function roletaOpcoes(t) { const d = P.roletas.find(r => r.id === t); return d?.opcoes?.length ? d.opcoes : ROLETA_PADRAO[t]; }
function renderRoletas() {
  const g = portalGate(); if (g) return `<div class="rel">${relHead('Roletas')}${g}</div>`;
  const t = P.roletaTipo || 'encontros', ops = roletaOpcoes(t);
  const cores = ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)', 'var(--c5)', 'var(--c6)', 'var(--c7)', 'var(--c8)'];
  const n = ops.length, fatias = ops.map((o, i) => `${cores[i % 8]} ${i * 360 / n}deg ${(i + 1) * 360 / n}deg`).join(',');
  return `<div class="rel">
  ${relHead('Roletas 🎡')}
  <div class="seg"><button class="${t === 'encontros' ? 'on' : ''}" data-action="rol-tipo" data-k="encontros">💑 Encontros</button><button class="${t === 'comidas' ? 'on' : ''}" data-action="rol-tipo" data-k="comidas">🍕 O que pedir</button></div>
  <div class="roleta-wrap"><div class="seta">▼</div><div class="roleta" id="roleta" style="background:conic-gradient(${fatias});transform:rotate(${P.rolAng || 0}deg)">${ops.map((o, i) => `<span style="transform:translate(-50%,-50%) rotate(${(i + 0.5) * 360 / n}deg) translateY(calc(min(300px, 80vw) * -0.3)) rotate(-90deg)">${esc(o.slice(0, 14))}</span>`).join('')}</div></div>
  <button class="btn primary full big" data-action="rol-girar">Girar!</button>
  <div id="rol-res" class="rol-res">${P.rolRes ? `🎉 ${esc(P.rolRes)}` : ''}</div>
  <h3 class="section">Opções</h3>
  ${ops.map((o, i) => `<div class="row"><span class="row-main"><b>${esc(o)}</b></span><button class="x-inline" data-action="rol-del" data-i="${i}">×</button></div>`).join('')}
  <div class="card add-item"><input id="rol-txt" maxlength="40" placeholder="Nova opção"><button class="btn primary" data-action="rol-add">+</button></div></div>`;
}
async function rolSalvar(t, ops) { await portalSave('roletas', { id: t, opcoes: ops.slice(0, 24), em: Date.now() }); }
function rolGirar() {
  const ops = roletaOpcoes(P.roletaTipo || 'encontros'), n = ops.length;
  const i = crypto.getRandomValues(new Uint32Array(1))[0] % n;
  const alvo = 360 - (i + 0.5) * 360 / n;
  P.rolAng = (Math.ceil((P.rolAng || 0) / 360) + 5) * 360 + alvo;
  const r = $('#roleta'); if (r) { r.style.transition = 'transform 3.2s cubic-bezier(.17,.67,.2,1)'; r.style.transform = `rotate(${P.rolAng}deg)`; }
  $('#rol-res').textContent = '';
  setTimeout(() => { P.rolRes = ops[i]; const e = $('#rol-res'); if (e) e.textContent = '🎉 ' + ops[i]; }, 3300);
}

/* =================== PERFIL E HUMOR =================== */
const HUMORES = [
  ['feliz', '😄', 'Feliz', ['Aproveite e planeje algo gostoso juntos', 'Comemore com ela/ele o que deu certo', 'Elogie — o clima está ótimo para isso']],
  ['apaixonado', '🥰', 'Apaixonado(a)', ['Retribua o carinho', 'Mande um recado fofo no mural', 'Proponha um encontro']],
  ['grato', '🙏', 'Grato(a)', ['Compartilhe também algo pelo qual é grato', 'Ouça com atenção', 'Agradeça de volta']],
  ['animado', '🤩', 'Animado(a)', ['Pergunte o que está deixando assim', 'Entre na empolgação', 'Ajude a planejar']],
  ['tranquilo', '😌', 'Tranquilo(a)', ['Um momento calmo juntos cai bem', 'Bom dia para conversas importantes', 'Não precisa de nada especial']],
  ['brincalhao', '😜', 'Brincalhão(ona)', ['Entre na brincadeira', 'Proponha um jogo', 'Ria junto']],
  ['carente', '🥺', 'Carente', ['Abraço demorado', 'Fique perto, deixe o celular de lado', 'Diga o quanto ela/ele é importante']],
  ['cansado', '😴', 'Cansado(a)', ['Assuma uma tarefa da casa hoje', 'Deixe descansar sem cobrança', 'Prepare algo para comer']],
  ['sonolento', '🥱', 'Com sono', ['Evite conversas longas agora', 'Silêncio e um cobertor', 'Deixe dormir um pouco mais']],
  ['estressado', '😤', 'Estressado(a)', ['Ouça sem tentar resolver na hora', 'Tire uma tarefa das costas dela/dele', 'Ofereça uma pausa: banho, chá, caminhada']],
  ['ansioso', '😰', 'Ansioso(a)', ['Pergunte se quer falar ou só companhia', 'Respire junto, devagar', 'Ajude a quebrar o problema em passos pequenos']],
  ['preocupado', '😟', 'Preocupado(a)', ['Pergunte o que está pesando', 'Mostre que estão juntos nisso', 'Não minimize a preocupação']],
  ['triste', '😢', 'Triste', ['Esteja presente, sem pressa', 'Pergunte como pode ajudar', 'Um abraço vale mais que conselho']],
  ['chateado', '😞', 'Chateado(a)', ['Pergunte com calma o que aconteceu', 'Dê espaço se ela/ele pedir', 'Evite brincadeiras agora']],
  ['irritado', '😠', 'Irritado(a)', ['Fale baixo e com calma', 'Dê um tempo antes de discutir', 'Não leve para o pessoal']],
  ['magoado', '💔', 'Magoado(a)', ['Se foi com você, peça desculpas sinceras', 'Ouça até o fim', 'Mostre com atitudes']],
  ['sobrecarregado', '🤯', 'Sobrecarregado(a)', ['Divida as tarefas', 'Pergunte o que pode tirar da lista', 'Lembre que não precisa dar conta de tudo']],
  ['doente', '🤒', 'Indisposto(a)', ['Cuide: água, chá, remédio na hora', 'Assuma a casa hoje', 'Pergunte se precisa de médico']],
  ['com-fome', '🍔', 'Com fome', ['Comida primeiro, conversa depois', 'Faça ou peça algo gostoso', 'Use a roleta de comidas']],
  ['entediado', '😑', 'Entediado(a)', ['Gire a roleta de encontros', 'Proponha algo novo', 'Saiam para dar uma volta']],
  ['saudade', '🥹', 'Com saudade', ['Ligue ou mande áudio', 'Marque um tempo só de vocês', 'Relembre uma memória boa']],
  ['focado', '🎯', 'Focado(a)', ['Evite interromper', 'Leve um café ou água', 'Comemore depois que terminar']],
  ['inseguro', '😶', 'Inseguro(a)', ['Reforce o que admira nela/nele', 'Escute sem julgar', 'Mostre que está do lado']],
  ['confuso', '😵‍💫', 'Confuso(a)', ['Ajude a organizar as ideias', 'Pergunte o que precisa decidir', 'Tenha paciência']],
];
const humorDe = k => HUMORES.find(h => h[0] === k);
function meuPerfil() { return P.perfil.find(p => p.id === SESSION.user) || { id: SESSION.user }; }
function outroPerfil() { return P.perfil.find(p => p.id === OUTRO()) || { id: OUTRO() }; }
function dicasOrdenadas(perfilAlvo, hk) {
  const h = humorDe(hk); if (!h) return [];
  const votos = (perfilAlvo.votos || {})[hk] || {};
  return h[3].map((t, i) => ({ t, i, s: Number(votos[i]) || 0 })).sort((a, b) => b.s - a.s);
}
function cardHumorOutro() {
  const o = outroPerfil(), h = humorDe(o.humor);
  if (!h || !o.humorEm || Date.now() - o.humorEm > 36 * 3600e3) return '';
  const dicas = dicasOrdenadas(o, o.humor).slice(0, 2);
  return `<a class="card humor-outro" href="#perfil">${o.foto && /^data:image\/jpeg;base64,/.test(o.foto) ? `<img class="avatar" src="${o.foto}" alt="">` : `<span class="avatar">${h[1]}</span>`}
    <div><small>${esc(o.nome || OUTRO())} está</small><b>${h[1]} ${h[2]}</b><small class="muted">${dicas.map(d => esc(d.t)).join(' · ')}</small></div></a>`;
}
function renderPerfil() {
  const g = portalGate(); if (g) return `<h2 class="title">Perfil</h2>${g}`;
  const me = meuPerfil(), o = outroPerfil(), ho = humorDe(o.humor);
  return `
  <h2 class="title">Perfil e humor</h2>
  <div class="card perfil-top">
    <label class="avatar big">${me.foto && /^data:image\/jpeg;base64,/.test(me.foto) ? `<img src="${me.foto}" alt="">` : '📷'}<input type="file" accept="image/*" hidden data-input="perfil-foto"></label>
    <div class="grow"><input class="inp" id="perfil-nome" maxlength="30" value="${esc(me.nome || SESSION.user)}"><button class="btn ghost small" data-action="perfil-nome">Salvar nome</button></div>
  </div>
  <h3 class="section">Como você está hoje?</h3>
  <div class="humores">${HUMORES.map(([k, e, l]) => `<button class="humor ${me.humor === k && me.humorEm && Date.now() - me.humorEm < 36 * 3600e3 ? 'on' : ''}" data-action="humor-set" data-k="${k}"><span>${e}</span><small>${l}</small></button>`).join('')}</div>
  ${ho && o.humorEm && Date.now() - o.humorEm < 36 * 3600e3 ? `<h3 class="section">${esc(o.nome || OUTRO())} está ${ho[1]} ${ho[2]}</h3>
    <p class="muted small">Dicas — marque o que funcionou. O app aprende e mostra primeiro o que dá certo com ${esc(o.nome || OUTRO())}.</p>
    ${dicasOrdenadas(o, o.humor).map(d => `<div class="row"><span class="row-main"><b>${esc(d.t)}</b>${d.s ? `<small>funcionou ${d.s}×</small>` : ''}</span><button class="btn ghost small" data-action="dica-voto" data-i="${d.i}" data-v="1">👍</button><button class="btn ghost small" data-action="dica-voto" data-i="${d.i}" data-v="-1">👎</button></div>`).join('')}` : `<p class="muted small">${OUTRO()} ainda não marcou o humor de hoje.</p>`}
  <div class="card note"><b>Senha</b><p>Por segurança, a senha não pode ser trocada pelo app. Para trocar, peça a quem cuida do servidor (Code.gs + Firebase).</p></div>`;
}

/* =================== UTILIDADES =================== */
const UTIL_TIPOS = { wifi: ['📶', 'Wi-Fi'], doc: ['🪪', 'Documento'], assin: ['🔁', 'Assinatura'] };
function renderUtil() {
  const g = portalGate(); if (g) return `<h2 class="title">Utilidades</h2>${g}`;
  const t = P.utilTipo || 'wifi';
  const itens = P.util.filter(u => u.tipo === t).sort((a, b) => (a.nome || '').localeCompare(b.nome || ''));
  const totalAss = P.util.filter(u => u.tipo === 'assin').reduce((s, u) => s + (u.valor || 0), 0);
  return `
  <h2 class="title">Utilidades</h2>
  <div class="seg tabs3">${Object.entries(UTIL_TIPOS).map(([k, [ic, l]]) => `<button class="${t === k ? 'on' : ''}" data-action="util-tab" data-k="${k}">${ic} ${l}${k === 'assin' ? 's' : k === 'doc' ? 's' : ''}</button>`).join('')}</div>
  ${t !== 'assin' ? avisoCifra() : ''}
  <button class="btn primary full" data-action="util-novo" ${t !== 'assin' && !cifraPronta() ? 'disabled' : ''}>+ Adicionar</button>
  ${t === 'assin' && itens.length ? `<div class="card"><b>Total por mês: ${money(totalAss)}</b></div>` : ''}
  ${itens.map(u => { const s = P.plain[u.id];
    if (t === 'wifi') return `<div class="row"><span class="dir">📶</span><span class="row-main"><b>${esc(s?.rede || '🔒')}</b><small class="secret" data-action="util-ver" data-id="${u.id}">${P.vendo === u.id ? esc(s?.senha || '') : '•••••••• (toque para ver)'}</small></span><button class="btn ghost small" data-action="util-copiar" data-id="${u.id}">Copiar</button><button class="x-inline" data-action="util-edit" data-id="${u.id}">✎</button></div>`;
    if (t === 'doc') return `<div class="row" data-action="util-edit" data-id="${u.id}"><span class="dir">🪪</span><span class="row-main"><b>${esc(s?.nome || '🔒')}</b><small>${esc(s?.dono || '')}${s?.validade ? ' · vence ' + fmtDate(s.validade) : ''}</small></span></div>`;
    return `<div class="row" data-action="util-edit" data-id="${u.id}"><span class="dir">🔁</span><span class="row-main"><b>${esc(u.nome)}</b><small>dia ${esc(String(u.dia || '—'))}${u.quem ? ' · ' + esc(u.quem) : ''}</small></span><b>${money(u.valor || 0)}</b></div>`;
  }).join('') || emptyState('Nada aqui ainda.')}
  ${t !== 'assin' ? '<p class="muted small center">🔒 Tudo aqui é trancado no celular antes de ir para a internet: só vocês dois conseguem ler.</p>' : ''}
  ${t === 'doc' ? '<p class="muted small center">Para guardar a FOTO do documento, use Documentos (vai para o seu Drive). Aqui ficam os números e datas.</p>' : ''}`;
}
function utilForm(id) {
  const u = id ? P.util.find(x => x.id === id) : null, t = u?.tipo || P.utilTipo || 'wifi', s = u ? P.plain[u.id] || {} : {};
  F = { kind: 'util', id: u?.id || null, tipo: t, ...s, nome: t === 'assin' ? u?.nome || '' : s.nome || '', valor: u?.valor ? (u.valor / 100).toFixed(2).replace('.', ',') : '', dia: u?.dia || '', quem: u?.quem || '' };
  const body = t === 'wifi' ? `${fld('Nome da rede', 'rede', F.rede, 'maxlength="60"')}${fld('Senha', 'senha', F.senha, 'maxlength="100" autocomplete="off"')}${fld('Onde', 'local', F.local, 'maxlength="60" placeholder="Casa, casa da mãe…"')}`
    : t === 'doc' ? `${fld('Documento', 'nome', F.nome, 'maxlength="60" placeholder="CNH, RG, cartão do SUS, seguro…"')}${fld('De quem', 'dono', F.dono, 'maxlength="30"')}${fld('Número', 'numero', F.numero, 'maxlength="60" autocomplete="off"')}${fld('Validade', 'validade', F.validade, 'type="date"')}${area('Observações', 'obs', F.obs, 'maxlength="500"')}`
    : `${fld('Serviço', 'nome', F.nome, 'maxlength="40" placeholder="Netflix, Spotify…"')}<div class="grid2">${fld('Valor por mês', 'valor', F.valor, 'inputmode="decimal" placeholder="0,00"')}${fld('Dia da cobrança', 'dia', F.dia, 'inputmode="numeric" maxlength="2"')}</div>${fld('Quem paga', 'quem', F.quem, 'maxlength="20"')}`;
  sheet((u ? 'Editar ' : 'Novo ') + UTIL_TIPOS[t][1].toLowerCase(), body, `${u ? '<button class="btn ghost danger" data-action="util-del">Apagar</button>' : ''}<button class="btn primary grow" data-action="util-salvar">Salvar</button>`);
}
async function utilSalvar() {
  const id = F.id || novoId();
  if (F.tipo === 'assin') {
    if (!F.nome.trim()) return toast('Informe o serviço.'); const v = F.valor ? parseMoney(F.valor) : 0; if (isNaN(v)) return toast('Valor inválido.');
    if (await portalSave('util', { id, tipo: 'assin', nome: F.nome.trim().slice(0, 40), valor: v, dia: Math.min(31, Math.max(0, parseInt(F.dia) || 0)), quem: (F.quem || '').slice(0, 20), em: Date.now() }, 'Salvo ✓')) closeSheet();
    return;
  }
  const dados = F.tipo === 'wifi' ? { rede: (F.rede || '').slice(0, 60), senha: (F.senha || '').slice(0, 100), local: (F.local || '').slice(0, 60) }
    : { nome: (F.nome || '').slice(0, 60), dono: (F.dono || '').slice(0, 30), numero: (F.numero || '').slice(0, 60), validade: okDate(F.validade) ? F.validade : '', obs: (F.obs || '').slice(0, 500) };
  if (!(dados.rede || dados.nome)) return toast('Preencha o nome.');
  try { const enc = await cifrar(JSON.stringify(dados)); P.plain[id] = dados; if (await portalSave('util', { id, tipo: F.tipo, enc, em: Date.now() }, '🔒 Salvo e trancado ✓')) closeSheet(); }
  catch (e) { toast(e.message); }
}

/* =================== HUB: ativa os quadrados =================== */
const ATIVAR = { _cardapio: ['cardapio', 'Semana e IA'], _viagens: ['viagens', 'Planejar e orçar'], _chat: ['chat', '🔒 Só vocês leem'], _agenda: ['agenda', 'Lembretes e datas'], _memorias: ['memorias', 'Nossos momentos'], _sonhos: ['sonhos', 'Sonhar junto'], _roleta: ['roletas', 'Encontros e comida'], _util: ['util', 'Wi-Fi, docs, assinaturas'] };
for (const g of HUB) for (const it of g.items) if (ATIVAR[it[0]]) { const [v, sub] = ATIVAR[it[0]]; it[0] = v; it[3] = sub; }
HUB.find(g => g.sec === 'Utilidades').items.splice(1, 0, ['perfil', '😊', 'Perfil e humor', 'Como você está hoje']);
const _renderHub = renderHub;
renderHub = function () {
  const html = _renderHub();
  const prox = proximosEventos(7).slice(0, 3);
  const extra = `${cardHumorOutro()}${!meuPerfil().humorEm || Date.now() - meuPerfil().humorEm > 20 * 3600e3 ? `<a class="card alert soft" href="#perfil"><b>😊 Como você está hoje?</b><span>Marque seu humor para ${OUTRO()} saber</span></a>` : ''}
  ${prox.length ? `<a class="card" href="#agenda"><small class="muted">Próximos dias</small>${prox.map(({ e, d }) => `<p class="ag-mini">${TIPOS_AG[e.tipo]?.[0] || '📌'} <b>${esc(e.titulo)}</b> · ${diasAte(d) === 0 ? 'hoje' : diasAte(d) === 1 ? 'amanhã' : fmtDate(d)}${e.hora ? ' ' + esc(e.hora) : ''}</p>`).join('')}</a>` : ''}`;
  return html.replace('<h3 class="section">Finanças</h3>', extra + '<h3 class="section">Finanças</h3>');
};
VIEWS.hub = renderHub;

/* =================== Ações =================== */
const _portalAction = portalAction;
portalAction = async function (a, d) {
  if (await _portalAction(a, d)) return true;
  switch (a) {
    case 'chat-enviar': await chatEnviar(); return true;
    case 'f-chip': F[d.g] = d.k; $$(`[data-action=f-chip][data-g=${d.g}]`).forEach(b => b.classList.toggle('on', b.dataset.k === d.k)); return true;
    case 'ag-novo': agForm(null); return true;
    case 'ag-edit': agForm(d.id); return true;
    case 'ag-salvar': await agSalvar(); return true;
    case 'ag-del': if (confirm('Apagar da agenda?')) { const id = F.id; closeSheet(); await portalDelete('agenda', id); } return true;
    case 'card-sem': P.semana = addDias(P.semana || segundaDe(today()), +d.d); rerender(); return true;
    case 'card-edit': cardEdit(d.dia, d.ref); return true;
    case 'card-salvar': await cardSalvar(); return true;
    case 'ia-pedir': await iaPedir(); return true;
    case 'ia-lista': await iaParaLista(); return true;
    case 'vg-novo': vgForm(null); return true;
    case 'vg-abrir': P.viagemAberta = d.id; rerender(); return true;
    case 'vg-voltar': P.viagemAberta = null; rerender(); return true;
    case 'vg-editar': vgForm(P.viagemAberta); return true;
    case 'vg-salvar': {
      if (!F.nome.trim()) { toast('Dê um nome à viagem.'); return true; }
      const orc = F.orcamento ? parseMoney(F.orcamento) : 0; if (isNaN(orc)) { toast('Orçamento inválido.'); return true; }
      const v = F.id ? structuredClone(P.viagens.find(x => x.id === F.id)) : { id: novoId(), gastos: [], check: [] };
      Object.assign(v, { nome: F.nome.trim().slice(0, 60), destino: F.destino.slice(0, 60), ida: okDate(F.ida) ? F.ida : '', volta: okDate(F.volta) ? F.volta : '', orcamento: orc, em: Date.now() });
      if (await portalSave('viagens', v)) { closeSheet(); P.viagemAberta = v.id; rerender(); }
      return true;
    }
    case 'vg-del': if (confirm('Apagar esta viagem?')) { const id = P.viagemAberta; P.viagemAberta = null; await portalDelete('viagens', id); } return true;
    case 'vg-gadd': { const ds = $('#vg-gdesc').value.trim(), v = parseMoney($('#vg-gval').value); if (!ds || !v || isNaN(v)) { toast('Descreva e informe o valor.'); return true; } await vgUpd(x => (x.gastos = x.gastos || []).push({ desc: ds.slice(0, 60), valor: v })); return true; }
    case 'vg-gdel': await vgUpd(x => x.gastos.splice(+d.i, 1)); return true;
    case 'vg-cadd': { const t = $('#vg-ctxt').value.trim(); if (!t) return true; await vgUpd(x => (x.check = x.check || []).push({ t: t.slice(0, 80), ok: false })); return true; }
    case 'vg-cdel': await vgUpd(x => x.check.splice(+d.i, 1)); return true;
    case 'mem-novo': memForm(null); return true;
    case 'mem-edit': memForm(d.id); return true;
    case 'mem-fdel': F.fotosItens.splice(+d.i, 1); drawMem(!!F.id); return true;
    case 'mem-foto': await verFotoAlbum(d.id, +d.i); return true;
    case 'mem-salvar': await memSalvar(); return true;
    case 'mem-del': if (confirm('Apagar esta memória?')) { const id = F.id; closeSheet(); await portalDelete('memorias', id); } return true;
    case 'sonho-tipo': P.sonhoTipo = d.k; $$('[data-action=sonho-tipo]').forEach(b => b.classList.toggle('on', b.dataset.k === d.k)); return true;
    case 'sonho-add': { const t = $('#sonho-txt').value.trim(); if (!t) { toast('Escreva o sonho.'); return true; } await portalSave('sonhos', { id: novoId(), texto: t.slice(0, 140), tipo: P.sonhoTipo || 'sonho', prazo: $('#sonho-prazo').value.trim().slice(0, 20), feito: false, autor: SESSION.user, em: Date.now() }, 'Sonho guardado ✨'); return true; }
    case 'sonho-del': if (confirm('Apagar este sonho?')) await portalDelete('sonhos', d.id); return true;
    case 'rol-tipo': P.roletaTipo = d.k; P.rolRes = ''; P.rolAng = 0; rerender(); return true;
    case 'rol-girar': rolGirar(); return true;
    case 'rol-add': { const t = $('#rol-txt').value.trim(); if (!t) return true; const tp = P.roletaTipo || 'encontros'; await rolSalvar(tp, [...roletaOpcoes(tp), t.slice(0, 40)]); return true; }
    case 'rol-del': { const tp = P.roletaTipo || 'encontros', ops = [...roletaOpcoes(tp)]; if (ops.length <= 2) { toast('A roleta precisa de pelo menos 2 opções.'); return true; } ops.splice(+d.i, 1); await rolSalvar(tp, ops); return true; }
    case 'humor-set': try { await fsMerge('perfil', SESSION.user, { humor: d.k, humorEm: Date.now() }); await portalLoad(true); toast(`${humorDe(d.k)[1]} ${OUTRO()} vai ver no Portal`); } catch (e) { toast('Não salvou: ' + e.message); } return true;
    case 'perfil-nome': { const n = $('#perfil-nome').value.trim().slice(0, 30); if (!n) return true; try { await fsMerge('perfil', SESSION.user, { nome: n }); await portalLoad(true); toast('Nome salvo ✓'); } catch (e) { toast(e.message); } return true; }
    case 'dica-voto': {
      const o = outroPerfil(), hk = o.humor; const votos = structuredClone(o.votos || {}); votos[hk] = votos[hk] || {}; votos[hk][d.i] = (Number(votos[hk][d.i]) || 0) + (+d.v);
      try { await fsMerge('perfil', OUTRO(), { votos }); await portalLoad(true); toast(+d.v > 0 ? 'Anotado: isso funciona 💚' : 'Anotado: melhor evitar'); } catch (e) { toast(e.message); } return true;
    }
    case 'util-tab': P.utilTipo = d.k; P.vendo = null; rerender(); return true;
    case 'util-novo': utilForm(null); return true;
    case 'util-edit': utilForm(d.id); return true;
    case 'util-ver': P.vendo = P.vendo === d.id ? null : d.id; rerender(); clearTimeout(P.vendoT); P.vendoT = setTimeout(() => { P.vendo = null; if (curView() === 'util') rerender(); }, 20000); return true;
    case 'util-copiar': { const s = P.plain[d.id]?.senha; if (s) { try { await navigator.clipboard.writeText(s); toast('Senha copiada ✓'); } catch { toast('Não deu para copiar.'); } } return true; }
    case 'util-salvar': await utilSalvar(); return true;
    case 'util-del': if (confirm('Apagar este item?')) { const id = F.id; closeSheet(); await portalDelete('util', id); } return true;
  }
  return false;
};
const _portalInput = portalInput;
portalInput = async function (k, el) {
  if (await _portalInput(k, el)) return true;
  if (k === 'sonho-ok') { const s = P.sonhos.find(x => x.id === el.dataset.id); if (s) await portalSave('sonhos', { ...s, feito: el.checked }, el.checked ? 'Realizado! 🎉' : ''); return true; }
  if (k === 'vg-ck') { await vgUpd(x => { x.check[+el.dataset.i].ok = el.checked; }); return true; }
  if (k === 'mem-fotos') {
    for (const f of [...el.files].slice(0, 4 - F.fotosItens.length)) { if (!/^image\/(jpeg|png|webp|gif|heic|heif)$/.test(f.type) || f.size > 14e6) { toast('Foto muito grande ou formato não aceito.'); continue; } try { F.fotosItens.push({ t: await miniatura(f), file: f }); } catch { } }
    drawMem(!!F.id); return true;
  }
  if (k === 'perfil-foto') {
    const f = el.files[0]; if (!f || !/^image\//.test(f.type)) return true;
    try { const foto = await miniatura(f, 160); await fsMerge('perfil', SESSION.user, { foto }); await portalLoad(true); toast('Foto atualizada ✓'); } catch (e) { toast('Não salvou a foto.'); }
    return true;
  }
  return false;
};
document.addEventListener('keydown', ev => {
  if (ev.key === 'Enter' && !ev.shiftKey && ev.target.id === 'chat-txt') { ev.preventDefault(); chatEnviar(); }
});

/* ---------- Álbum: envia as fotos originais para o Drive (pasta "Álbum do Casal") ---------- */
let albumRodando = false;
async function albumSync() {
  if (albumRodando || !navigator.onLine || !driveReady()) return;
  albumRodando = true;
  try {
    for (const m of P.memorias) {
      const fotos = [...(m.fotos || [])]; let mudou = false;
      for (let i = 0; i < fotos.length; i++) {
        const f = String(fotos[i] || ''); if (!f.startsWith('local:')) continue;
        const localId = f.slice(6); const rec = await dbGet('files', localId); if (!rec?.blob) continue; // está no celular do outro
        const [y, mo] = m.data.split('-');
        const r = await scriptCall('albumUp', { fileId: localId, mime: rec.mime || 'image/jpeg', name: `${m.data} - ${m.titulo} - ${i + 1} [${localId.slice(0, 8)}].${(rec.mime || 'image/jpeg').split('/')[1].replace('jpeg', 'jpg')}`, path: [y, `${mo} - ${MESES[+mo - 1]}`], data: await blobToB64(rec.blob) });
        if (r.ok && r.driveId) { fotos[i] = r.driveId; mudou = true; await deleteFile(localId); }
      }
      if (mudou) { const atual = P.memorias.find(x => x.id === m.id); if (atual) await portalSave('memorias', { ...atual, fotos }); }
    }
  } catch (e) { console.warn('album', e); }
  finally { albumRodando = false; }
}
async function verFotoAlbum(memId, i) {
  const m = P.memorias.find(x => x.id === memId); if (!m) return;
  const f = String((m.fotos || [])[i] || ''); let url = m.thumbs[i];
  try {
    if (f.startsWith('local:')) { const rec = await dbGet('files', f.slice(6)); if (rec?.blob) url = URL.createObjectURL(rec.blob); }
    else if (f) { toast('Abrindo foto…'); const r = await scriptCall('albumGet', { driveId: f }); if (r.ok) url = URL.createObjectURL(b64ToBlob(r.data, r.mime)); }
  } catch { toast('Sem internet: mostrando a miniatura.'); }
  openSheet(`<div class="sheet-head"><button class="icon-btn" data-action="close-sheet">✕</button><h2>${esc(m.titulo)}</h2><span></span></div><img class="foto-grande" src="${url}" alt="">`);
}
const _portalStart2 = portalStart;
portalStart = function () { _portalStart2(); setTimeout(albumSync, 8000); setInterval(() => { if (document.visibilityState === 'visible') albumSync(); }, 120000); };

/* ---------- "O que dá pra fazer hoje?" — receitas com o que tem em casa ---------- */
P.tenho = { quem: 'ambos', refeicao: 'almoco', ingredientes: (() => { try { return localStorage.getItem('cofre:tenho') || ''; } catch { return ''; } })(), res: null, carregando: false };
const REF_TENHO = [['cafe', '☕ Café'], ['almoco', '🍛 Almoço'], ['lanche', '🥪 Lanche'], ['janta', '🌙 Janta']];
function blocoComOQueTenho() {
  const t = P.tenho, r = t.res;
  return `<div class="card ia-card tenho"><h3>🧑‍🍳 O que dá pra fazer hoje?</h3>
    <p class="muted small">Escreva o que tem em casa e a IA monta receitas com isso. Sem carne de porco.</p>
    <textarea id="tenho-txt" class="inp" rows="3" maxlength="800" placeholder="Ex.: frango, arroz, batata, cebola, creme de leite, ovos">${esc(t.ingredientes)}</textarea>
    <div class="chips wrap">${REF_TENHO.map(([k, l]) => `<button class="chip ${t.refeicao === k ? 'on' : ''}" data-action="tenho-ref" data-k="${k}">${l}</button>`).join('')}</div>
    <div class="chips wrap">${Object.entries(QUEM_COME).map(([k, l]) => `<button class="chip ${t.quem === k ? 'on' : ''}" data-action="tenho-quem" data-k="${k}">${l}</button>`).join('')}</div>
    <button class="btn primary full" data-action="tenho-pedir" ${t.carregando ? 'disabled' : ''}>${t.carregando ? 'Pensando…' : 'Ver o que dá pra fazer'}</button>
    ${r?.receitas?.length ? r.receitas.map((x, i) => `<div class="receita">
      <b>${esc(x.nome)}</b><small class="muted">${esc(x.tempo || '')}${x.dificuldade ? ' · ' + esc(x.dificuldade) : ''}</small>
      ${x.usa?.length ? `<p class="small">✅ Usa: ${esc(x.usa.join(', '))}</p>` : ''}
      ${x.falta?.length ? `<p class="small">🛒 Falta: ${esc(x.falta.join(', '))}</p>` : '<p class="small">👌 Dá pra fazer só com o que tem</p>'}
      ${x.passos?.length ? `<details><summary>Modo de preparo</summary><ol>${x.passos.map(p => `<li>${esc(p)}</li>`).join('')}</ol></details>` : ''}
      <div class="row-btns"><button class="btn small primary" data-action="tenho-usar" data-i="${i}">Colocar no cardápio de hoje</button>${x.falta?.length ? `<button class="btn small ghost" data-action="tenho-falta" data-i="${i}">Faltantes → lista</button>` : ''}</div>
    </div>`).join('') : ''}
  </div>`;
}
async function tenhoPedir() {
  const t = P.tenho; t.ingredientes = ($('#tenho-txt')?.value || '').trim().slice(0, 800);
  try { localStorage.setItem('cofre:tenho', t.ingredientes); } catch { }
  if (!t.ingredientes) return toast('Escreva o que tem em casa.');
  const ref = REF_TENHO.find(r => r[0] === t.refeicao)[1].slice(2);
  const pessoas = t.quem === 'ambos' ? '2 pessoas (o casal)' : `1 pessoa (só ${t.quem})`;
  const prompt = `Você é uma cozinheira brasileira prática ajudando um casal. A refeição é para ${pessoas}. Eles NÃO comem carne de porco (nem bacon, linguiça de porco, presunto, pernil, banha) — nunca sugira nada com porco.
Ingredientes que eles têm em casa: ${t.ingredientes}.
Refeição: ${ref}.
Sugira até 3 receitas caseiras e simples, priorizando as que usam SÓ o que eles têm (pode considerar que têm sal, óleo, água, alho e temperos básicos). Se uma receita precisar de algo a mais, liste em "falta".
Responda SOMENTE em JSON, em português, assim:
{"receitas":[{"nome":"...","tempo":"30 min","dificuldade":"fácil","usa":["frango","batata"],"falta":[],"passos":["passo curto 1","passo curto 2"]}]}`;
  t.carregando = true; rerender();
  try {
    const r = await scriptCall('ia', { prompt });
    const j = lerJSONdaIA(r.texto);
    t.res = { receitas: (j.receitas || []).slice(0, 3).map(x => ({ nome: String(x.nome || '').slice(0, 80), tempo: String(x.tempo || '').slice(0, 20), dificuldade: String(x.dificuldade || '').slice(0, 20),
      usa: (x.usa || []).slice(0, 15).map(v => String(v).slice(0, 40)), falta: (x.falta || []).slice(0, 10).map(v => String(v).slice(0, 40)), passos: (x.passos || []).slice(0, 12).map(v => String(v).slice(0, 220)) })).filter(x => x.nome) };
    if (!t.res.receitas.length) toast('A IA não achou receitas. Tente com mais ingredientes.');
  } catch (e) { toast(e.message || 'A IA não respondeu.', 4500); }
  finally { t.carregando = false; rerender(); }
}
async function tenhoUsar(i) {
  const x = P.tenho.res?.receitas?.[i]; if (!x) return;
  const hoje = today(), seg = segundaDe(hoje), diaK = DIAS[(new Date().getDay() + 6) % 7][0];
  const ref = P.tenho.refeicao === 'lanche' ? null : P.tenho.refeicao;
  const id = 'sem-' + seg, doc = structuredClone(P.cardapio.find(c => c.id === id) || { id, dias: {}, extras: '', ia: null });
  doc.dias = doc.dias || {};
  if (ref) { doc.dias[diaK] = doc.dias[diaK] || {}; doc.dias[diaK][ref] = { t: x.nome.slice(0, 120), q: P.tenho.quem }; }
  else doc.extras = ((doc.extras ? doc.extras + '\n' : '') + 'Lanche: ' + x.nome).slice(0, 1500);
  doc.em = Date.now();
  P.semana = seg;
  await portalSave('cardapio', doc, `${x.nome} no cardápio de hoje ✓`);
}
async function tenhoFalta(i) {
  const x = P.tenho.res?.receitas?.[i]; if (!x?.falta?.length) return; let n = 0;
  for (const it of x.falta) {
    const nome = normNome(it); if (!nome) continue;
    const ex = P.compras.find(c => c.nome.toLowerCase() === nome.toLowerCase()); if (ex?.naLista) continue;
    await portalSave('compras', ex ? { ...ex, naLista: true, pego: false, pegoPreco: 0, qtd: 1 } : { id: novoId(), nome, unidade: '', preco: 0, naLista: true, qtd: 1, pego: false, pegoPreco: 0, pegoPor: '', hist: [], em: Date.now() }); n++;
  }
  toast(`${n} ite${n === 1 ? 'm foi' : 'ns foram'} para a lista ✓`);
}
const _portalAction3 = portalAction;
portalAction = async function (a, d) {
  if (await _portalAction3(a, d)) return true;
  switch (a) {
    case 'tenho-ref': P.tenho.ingredientes = $('#tenho-txt')?.value ?? P.tenho.ingredientes; P.tenho.refeicao = d.k; $$('[data-action=tenho-ref]').forEach(b => b.classList.toggle('on', b.dataset.k === d.k)); return true;
    case 'tenho-pedir': await tenhoPedir(); return true;
    case 'tenho-quem': P.tenho.ingredientes = $('#tenho-txt')?.value ?? P.tenho.ingredientes; P.tenho.quem = d.k; $$('[data-action=tenho-quem]').forEach(b => b.classList.toggle('on', b.dataset.k === d.k)); return true;
    case 'tenho-usar': await tenhoUsar(+d.i); return true;
    case 'tenho-falta': await tenhoFalta(+d.i); return true;
  }
  return false;
};
document.addEventListener('input', ev => { if (ev.target.id === 'tenho-txt') P.tenho.ingredientes = ev.target.value; });

/* ---------- Recados, memórias e agenda também trancados (ponta a ponta) ---------- */
const _decCache = {};
async function aposCarregar() {
  P.shared = P.shared || null;
  const migrar = [];
  for (const col of SECRETAS) {
    const out = [];
    for (const o of P[col]) {
      if (!o.enc) { out.push(o); if (cifraPronta()) migrar.push([col, o]); continue; }
      let dec = _decCache[o.enc];
      if (dec === undefined) { const t = await decifrar(o.enc); try { dec = t ? JSON.parse(t) : null; } catch { dec = null; } if (dec) _decCache[o.enc] = dec; }
      if (!dec) { out.push(col === 'recados' ? { id: o.id, texto: '🔒 Entre de novo no app para ler', autor: '', em: o.em } : col === 'memorias' ? { id: o.id, titulo: '🔒', data: today(), texto: '', thumbs: [], fotos: [], autor: '', em: o.em, _trancado: true } : { id: o.id, titulo: '🔒', data: '', em: o.em, _trancado: true }); continue; }
      const limpo = col === 'recados' ? _cleanOld('recados', { ...cleanAny(dec), id: o.id }) : { ...cleanAny(dec), id: o.id };
      if (limpo) out.push(limpo);
    }
    P[col] = out;
  }
  for (const [col, o] of migrar.slice(0, 30)) { try { await fsSet(col, await paraBanco(col, o)); } catch (e) { console.warn('migrar', e); } }
}
async function paraBanco(col, obj) {
  if (!SECRETAS.includes(col) || !cifraPronta()) return obj;
  const { id, ...resto } = obj;
  return { id, enc: await cifrar(JSON.stringify(resto)), em: Number(obj.em) || Date.now() };
}
portalSave = async function (col, obj, okMsg) {
  if (obj._trancado) { toast('Este item está trancado. Entre de novo no app para editar.'); return false; }
  try {
    await fsSet(col, await paraBanco(col, obj));
    const i = P[col].findIndex(x => x.id === obj.id); i >= 0 ? (P[col][i] = obj) : P[col].push(obj);
    rerender(); if (okMsg) toast(okMsg); return true;
  } catch (e) { toast('Não salvou: ' + (navigator.onLine ? e.message : 'sem internet')); return false; }
};

/* Lê a resposta da IA mesmo com "enfeites" (```json, texto antes/depois) */
function lerJSONdaIA(txt) {
  let t = String(txt || '').replace(/```(?:json)?/gi, '').trim();
  try { return JSON.parse(t); } catch { }
  const i = t.indexOf('{'), f = t.lastIndexOf('}');
  if (i >= 0 && f > i) { try { return JSON.parse(t.slice(i, f + 1)); } catch { } }
  throw new Error('A IA se enrolou na resposta. Toque de novo que ela tenta outra vez.');
}


/* =====================================================================
   PORTAL — parte 3: Informações de emergência e "Onde estamos" (localização ao vivo)
   ===================================================================== */
PORTAL_VIEWS.push('emergencia', 'onde');
Object.assign(VIEWS, { emergencia: renderEmergencia, onde: renderOnde });
HUB.find(g => g.sec === 'Utilidades').items.unshift(['emergencia', '🚑', 'Emergência', 'Alergias, sangue, contatos']);
HUB.find(g => g.sec === 'Relacionamento').items.unshift(['onde', '📍', 'Onde estamos', 'Distância entre vocês']);

/* ---------- EMERGÊNCIA ----------
   Guardado trancado (criptografia do casal) no banco e uma cópia no celular,
   para abrir mesmo sem internet depois de entrar no app. */
const SANGUE = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'Não sei'];
const EMERG_CAMPOS = [
  ['nomeCompleto', 'Nome completo', 'input'], ['nascimento', 'Data de nascimento', 'date'], ['sangue', 'Tipo sanguíneo', 'sangue'],
  ['alergias', 'Alergias (remédios, comidas, picadas…)', 'area'], ['remedios', 'Remédios que usa', 'area'], ['condicoes', 'Condições de saúde / cirurgias', 'area'],
  ['plano', 'Plano de saúde (nome e carteirinha)', 'input'], ['sus', 'Cartão do SUS', 'input'], ['hospital', 'Hospital / médico de preferência', 'input'], ['obs', 'Outras observações (doador, gravidez, deficiência…)', 'area'],
];
const emergLocalKey = () => 'cofre:emerg-cache:' + SESSION.user;
function emergDe(quem) {
  const doc = P.util.find(u => u.id === 'emerg-' + quem);
  if (doc && P.plain[doc.id]) return P.plain[doc.id];
  try { const c = JSON.parse(localStorage.getItem(emergLocalKey()) || '{}'); return c[quem] || null; } catch { return null; }
}
function emergCachear() {
  const c = {}; for (const q of ['Henrique', 'Paula']) { const d = P.util.find(u => u.id === 'emerg-' + q); if (d && P.plain[d.id]) c[q] = P.plain[d.id]; }
  if (Object.keys(c).length) try { localStorage.setItem(emergLocalKey(), JSON.stringify(c)); } catch { }
}
const telLink = t => { const n = String(t || '').replace(/[^\d+]/g, ''); return n.length >= 8 ? `tel:${n}` : ''; };
function cardEmerg(quem) {
  const e = emergDe(quem), eu = quem === SESSION.user;
  const linha = (rot, v, forte) => v ? `<div class="em-linha ${forte ? 'forte' : ''}"><small>${rot}</small><b>${esc(v)}</b></div>` : '';
  return `<div class="card emerg">
    <div class="em-top"><h3>${eu ? 'Eu' : esc(quem)}${e?.nomeCompleto ? ` · <span class="muted">${esc(e.nomeCompleto)}</span>` : ''}</h3><button class="btn ghost small" data-action="em-edit" data-q="${quem}">✎ Editar</button></div>
    ${e ? `
      <div class="em-sangue"><span>🩸</span><div><small>Tipo sanguíneo</small><b>${esc(e.sangue || '—')}</b></div>${e.nascimento ? `<div><small>Nascimento</small><b>${fmtDate(e.nascimento)}</b></div>` : ''}</div>
      ${linha('⚠️ Alergias', e.alergias || 'Nenhuma informada', true)}
      ${linha('💊 Remédios', e.remedios)}${linha('🩺 Condições de saúde', e.condicoes)}
      ${linha('🏥 Plano de saúde', e.plano)}${linha('🪪 Cartão do SUS', e.sus)}${linha('🏨 Hospital / médico', e.hospital)}${linha('📝 Observações', e.obs)}
      ${(e.contatos || []).filter(c => c.nome || c.tel).length ? `<h4>📞 Contatos de emergência</h4>${e.contatos.filter(c => c.nome || c.tel).map(c => `<a class="row em-contato" ${telLink(c.tel) ? `href="${telLink(c.tel)}"` : ''}><span class="row-main"><b>${esc(c.nome || '')}</b><small>${[c.rel, c.tel].filter(Boolean).map(esc).join(' · ')}</small></span>${telLink(c.tel) ? '<span class="btn small primary">Ligar</span>' : ''}</a>`).join('')}` : ''}`
    : `<p class="muted">Nada preenchido ainda.${eu ? ' Toque em Editar e preencha agora — leva 2 minutos.' : ''}</p>`}
  </div>`;
}
function renderEmergencia() {
  const g = portalGate();
  const off = !navigator.onLine || g;
  return `
  <h2 class="title">🚑 Emergência</h2>
  <div class="em-192"><a class="btn big" href="tel:192">🚑 SAMU 192</a><a class="btn big" href="tel:193">🚒 Bombeiros 193</a><a class="btn big" href="tel:190">🚓 Polícia 190</a></div>
  ${off ? '<p class="hint info">Sem conexão: mostrando a última cópia salva neste celular.</p>' : avisoCifra()}
  ${cardEmerg(OUTRO())}
  ${cardEmerg(SESSION.user)}
  <p class="muted small center">🔒 Trancado com a criptografia do casal: só vocês dois leem. Fica uma cópia neste celular para abrir mesmo sem internet (depois de entrar no app com a senha).</p>`;
}
function emForm(quem) {
  const e = emergDe(quem) || {};
  F = { kind: 'emerg', quem, ...Object.fromEntries(EMERG_CAMPOS.map(([k]) => [k, e[k] || ''])), contatos: [0, 1, 2].map(i => ({ nome: e.contatos?.[i]?.nome || '', tel: e.contatos?.[i]?.tel || '', rel: e.contatos?.[i]?.rel || '' })) };
  sheet(`Emergência · ${quem === SESSION.user ? 'eu' : esc(quem)}`, EMERG_CAMPOS.map(([k, l, t]) =>
    t === 'sangue' ? `<div class="field"><span>${l}</span><div class="chips wrap">${SANGUE.map(s => `<button class="chip ${F.sangue === s ? 'on' : ''}" data-action="f-chip" data-g="sangue" data-k="${s}">${s}</button>`).join('')}</div></div>`
      : t === 'area' ? area(l, k, F[k], 'maxlength="600" rows="2"') : fld(l, k, F[k], t === 'date' ? 'type="date"' : 'maxlength="120"')).join('') +
    `<h3 class="section">Contatos de emergência</h3>${F.contatos.map((c, i) => `<div class="grid3">${fld('Nome', `c${i}nome`, c.nome, 'maxlength="40"')}${fld('Telefone', `c${i}tel`, c.tel, 'inputmode="tel" maxlength="20"')}${fld('Quem é', `c${i}rel`, c.rel, 'maxlength="20" placeholder="mãe, irmão…"')}</div>`).join('')}`,
    `<button class="btn primary grow" data-action="em-salvar">Salvar e trancar 🔒</button>`);
}
async function emSalvar() {
  const dados = Object.fromEntries(EMERG_CAMPOS.map(([k, , t]) => [k, String(F[k] || '').slice(0, t === 'area' ? 600 : 120)]));
  if (!okDate(dados.nascimento)) dados.nascimento = '';
  if (!SANGUE.includes(dados.sangue)) dados.sangue = '';
  dados.contatos = [0, 1, 2].map(i => ({ nome: String(F[`c${i}nome`] ?? F.contatos[i].nome).slice(0, 40), tel: String(F[`c${i}tel`] ?? F.contatos[i].tel).slice(0, 20), rel: String(F[`c${i}rel`] ?? F.contatos[i].rel).slice(0, 20) }));
  try {
    const id = 'emerg-' + F.quem, enc = await cifrar(JSON.stringify(dados));
    P.plain[id] = dados;
    if (await portalSave('util', { id, tipo: 'emerg', enc, em: Date.now() }, '🔒 Informações de emergência salvas')) { emergCachear(); closeSheet(); }
  } catch (e) { toast(e.message); }
}

/* ---------- ONDE ESTAMOS (localização ao vivo, só com o app aberto) ---------- */
const LOC = { watch: null, ultimoEnvio: 0, ultimaPos: null, outro: null, outroEm: 0, timer: null };
function distKm(a, b) {
  const R = 6371, r = x => x * Math.PI / 180, dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function rumo(a, b) {
  const r = x => x * Math.PI / 180, y = Math.sin(r(b.lng - a.lng)) * Math.cos(r(b.lat)), x = Math.cos(r(a.lat)) * Math.sin(r(b.lat)) - Math.sin(r(a.lat)) * Math.cos(r(b.lat)) * Math.cos(r(b.lng - a.lng));
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}
const fmtDist = km => km < 1 ? `${Math.round(km * 1000)} metros` : `${km.toFixed(km < 10 ? 1 : 0).replace('.', ',')} km`;
function fraseDist(km) {
  if (km < 0.05) return 'Vocês estão juntinhos 💞';
  if (km < 0.5) return 'Pertinho, quase dá pra ouvir 🥰';
  if (km < 5) return 'Na mesma região 💕';
  if (km < 50) return 'Um pouquinho longe, mas o coração tá perto ❤️';
  return 'Longe no mapa, juntos no coração 💌';
}
const meuLocAtivo = () => !!LOC.watch;
function outroLoc() {
  const o = outroPerfil();
  if (!o.locAtivo || !o.loc) return null;
  const k = o.loc + '|' + o.locEm;
  if (LOC._k !== k) { LOC._k = k; decifrar(o.loc).then(t => { try { LOC.outro = t ? JSON.parse(t) : null; LOC.outroEm = o.locEm; if (curView() === 'onde') rerender(); } catch { } }); }
  return LOC.outro && Date.now() - (o.locEm || 0) < 6 * 3600e3 ? LOC.outro : null;
}
async function enviarLoc(pos, forcar) {
  const p = { lat: +pos.coords.latitude.toFixed(5), lng: +pos.coords.longitude.toFixed(5), acc: Math.round(pos.coords.accuracy || 0) };
  const mexeu = !LOC.ultimaPos || distKm(LOC.ultimaPos, p) > 0.03;
  LOC.ultimaPos = p;
  if (!forcar && Date.now() - LOC.ultimoEnvio < (mexeu ? 15000 : 60000)) { if (curView() === 'onde') atualizarOnde(); return; }
  LOC.ultimoEnvio = Date.now();
  try { await fsMerge('perfil', SESSION.user, { loc: await cifrar(JSON.stringify(p)), locEm: Date.now(), locAtivo: true }); } catch (e) { console.warn('loc', e); }
  if (curView() === 'onde') atualizarOnde();
}
function ligarLoc() {
  if (!('geolocation' in navigator)) return toast('Este celular não permite localização.');
  if (!cifraPronta()) return toast(`A localização é trancada: precisa que ${OUTRO()} tenha entrado no app atualizado.`);
  LOC.watch = navigator.geolocation.watchPosition(p => enviarLoc(p, LOC.ultimoEnvio === 0), err => {
    toast(err.code === 1 ? 'Permita a localização para o app nas configurações do celular.' : 'Não consegui pegar a localização.');
    desligarLoc();
  }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 });
  clearInterval(LOC.timer); LOC.timer = setInterval(() => { if (curView() === 'onde' && document.visibilityState === 'visible') portalLoad(); }, 6000);
  rerender(); toast(`📍 ${OUTRO()} agora vê onde você está`);
}
async function desligarLoc() {
  if (LOC.watch != null) navigator.geolocation.clearWatch(LOC.watch);
  LOC.watch = null; LOC.ultimoEnvio = 0; clearInterval(LOC.timer);
  try { await fsMerge('perfil', SESSION.user, { locAtivo: false, loc: '' }); } catch { }
  rerender();
}
/* Mapa de ruas (OpenStreetMap), desenhado sem biblioteca: só imagens de mapa e os corações por cima */
function mercator(lat, lng, z) {
  const n = 256 * 2 ** z, s = Math.sin(lat * Math.PI / 180);
  return { x: (lng + 180) / 360 * n, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n };
}
function mapaHTML(pontos) {
  const W = Math.min(window.innerWidth - 40, 440), H = 280, pad = 60;
  let z = 17;
  if (pontos.length > 1) for (; z > 3; z--) {
    const a = mercator(pontos[0].lat, pontos[0].lng, z), b = mercator(pontos[1].lat, pontos[1].lng, z);
    if (Math.abs(a.x - b.x) <= W - pad * 2 && Math.abs(a.y - b.y) <= H - pad * 2) break;
  } else z = 16;
  const px = pontos.map(p => mercator(p.lat, p.lng, z));
  const cx = px.reduce((s, p) => s + p.x, 0) / px.length, cy = px.reduce((s, p) => s + p.y, 0) / px.length;
  const x0 = cx - W / 2, y0 = cy - H / 2, max = 2 ** z;
  let tiles = '';
  for (let tx = Math.floor(x0 / 256); tx <= Math.floor((x0 + W) / 256); tx++)
    for (let ty = Math.floor(y0 / 256); ty <= Math.floor((y0 + H) / 256); ty++) {
      if (ty < 0 || ty >= max) continue;
      const wx = ((tx % max) + max) % max;
      tiles += `<img src="https://tile.openstreetmap.org/${z}/${wx}/${ty}.png" style="left:${Math.round(tx * 256 - x0)}px;top:${Math.round(ty * 256 - y0)}px" alt="" loading="lazy" referrerpolicy="strict-origin-when-cross-origin">`;
    }
  const pos = px.map(p => ({ x: Math.round(p.x - x0), y: Math.round(p.y - y0) }));
  const linha = pos.length > 1 ? `<svg class="mapa-linha" width="${W}" height="${H}"><line x1="${pos[0].x}" y1="${pos[0].y}" x2="${pos[1].x}" y2="${pos[1].y}"/></svg>` : '';
  const marc = pontos.map((p, i) => `<span class="mapa-pin ${p.eu ? 'eu' : 'ele'}" style="left:${pos[i].x}px;top:${pos[i].y}px"><i>${p.eu ? '💗' : '💖'}</i><small>${esc(p.nome)}</small></span>`).join('');
  return `<div class="mapa" style="width:${W}px;height:${H}px">${tiles}${linha}${marc}<a class="mapa-cred" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a></div>`;
}
function atualizarOnde() { const el = $('#onde-box'); if (el) el.innerHTML = ondeBox(); }
function ondeBox() {
  const eu = LOC.ultimaPos, ele = outroLoc(), nome = esc(outroPerfil().nome || OUTRO());
  if (eu && ele) {
    const km = distKm(eu, ele);
    return `${mapaHTML([{ ...eu, eu: true, nome: 'você' }, { ...ele, nome }])}
      <div class="dist"><b>${fmtDist(km)}</b><span>de distância</span><p>${fraseDist(km)}</p></div>
      <p class="muted small center">${nome} atualizou ${quando(LOC.outroEm)}</p>
      <a class="btn ghost full" href="https://www.google.com/maps/search/?api=1&query=${ele.lat},${ele.lng}" target="_blank" rel="noopener">Ver ${nome} no mapa</a>`;
  }
  if (ele && !eu) return `${mapaHTML([{ ...ele, nome }])}
    <p class="center"><b>${nome} está compartilhando com você 💕</b><br><span class="muted small">Ligue o seu também para ver a distância entre vocês.</span></p>
    <a class="btn ghost full" href="https://www.google.com/maps/search/?api=1&query=${ele.lat},${ele.lng}" target="_blank" rel="noopener">Ver ${nome} no mapa</a>`;
  if (eu && !ele) return `${mapaHTML([{ ...eu, eu: true, nome: 'você' }])}
    <p class="center"><b>Você está compartilhando 📍</b><br><span class="muted small">Esperando ${nome} ligar também…</span></p>`;
  return `<div class="radar so off"><span class="eu">🤍</span></div><p class="center muted">Ninguém compartilhando agora.</p>`;
}
function renderOnde() {
  const g = portalGate(); if (g) return `<div class="rel">${relHead('Onde estamos')}${g}</div>`;
  return `<div class="rel">
  ${relHead('Onde estamos 📍')}
  ${avisoCifra()}
  <div class="card onde" id="onde-box">${ondeBox()}</div>
  ${meuLocAtivo() ? `<button class="btn ghost full big" data-action="loc-off">Parar de compartilhar</button>` : `<button class="btn primary full big" data-action="loc-on" ${cifraPronta() ? '' : 'disabled'}>💗 Compartilhar onde estou</button>`}
  <p class="muted small center">Funciona enquanto o app estiver aberto. A localização é trancada: só vocês dois veem. Ao fechar o app, o outro vê a última posição e a hora.</p>
  <p class="muted small center">Para acompanhar 24h, use também o Google Maps → foto do perfil → Compartilhamento de local.</p></div>`;
}

/* ---------- Ganchos ---------- */
const _portalLoad3 = portalLoad;
portalLoad = async function (force) { await _portalLoad3(force); emergCachear(); if (curView() === 'onde') atualizarOnde(); };
const _portalAction4 = portalAction;
portalAction = async function (a, d) {
  if (await _portalAction4(a, d)) return true;
  switch (a) {
    case 'em-edit': emForm(d.q); return true;
    case 'em-salvar': await emSalvar(); return true;
    case 'loc-on': ligarLoc(); return true;
    case 'loc-off': await desligarLoc(); return true;
  }
  return false;
};
const _fbLogout3 = fbLogout;
fbLogout = function () { if (LOC.watch != null) { navigator.geolocation.clearWatch(LOC.watch); LOC.watch = null; } clearInterval(LOC.timer); try { localStorage.removeItem(emergLocalKey()); } catch { } _fbLogout3(); };
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && LOC.watch != null && navigator.geolocation) navigator.geolocation.getCurrentPosition(p => enviarLoc(p, true), () => { }, { maximumAge: 10000 }); });

/* ---------- Backup diário do Portal no Drive (dados trancados continuam trancados) ---------- */
async function backupPortal() {
  const hoje = today(); if (gset('portalBackup') === hoje || !navigator.onLine || !driveReady()) return;
  try {
    const cols = {};
    for (const c of PORTAL_COLS) cols[c] = await fsList(c);
    const r = await scriptCall('portalBackup', { dados: JSON.stringify({ app: 'portal-do-casal', em: new Date().toISOString(), por: SESSION.user, cols }) });
    if (r.ok) gset('portalBackup', hoje);
  } catch (e) { console.warn('backup portal', e); }
}
const _portalStart3 = portalStart;
portalStart = function () { _portalStart3(); setTimeout(backupPortal, 20000); };


/* =====================================================================
   PORTAL — parte 4: Calendário do casal (mês) com obrigações, eventos e lembretes
   ===================================================================== */
Object.assign(TIPOS_AG, { obrigacao: ['📋', 'Obrigação'], evento: ['🎉', 'Evento'], lembrete: ['🔔', 'Lembrete'] });
const ORDEM_TIPOS = ['obrigacao', 'compromisso', 'evento', 'lembrete', 'aniversario', 'especial'];
const REPETE = { nao: 'Não repete', semanal: 'Toda semana', mensal: 'Todo mês (mesmo dia)', mensalDia: 'Todo mês (mesmo dia da semana)', anual: 'Todo ano' };
const DIAS_EXT = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const ORD_TXT = { 1: '1º', 2: '2º', 3: '3º', 4: '4º', '-1': 'último' };
const ordFem = (n, wd) => (wd === 0 || wd === 6) ? ORD_TXT[n] : ({ 1: '1ª', 2: '2ª', 3: '3ª', 4: '4ª', '-1': 'última' })[n];
function nthPadrao(ds) { const d = +ds.slice(8), [y, m] = ds.split('-').map(Number), ult = new Date(y, m, 0).getDate(); return d + 7 > ult ? -1 : Math.ceil(d / 7); }
function repeteTxt(e) {
  const r = repeteDe(e); if (r !== 'mensalDia') return REPETE[r] || '';
  const wd = new Date(e.data + 'T12:00').getDay(), n = e.nth || nthPadrao(e.data);
  return `${(wd === 0 || wd === 6) ? 'todo' : 'toda'} ${ordFem(n, wd)} ${DIAS_EXT[wd]} do mês`;
}
const repeteDe = e => e.repete || (e.anual ? 'anual' : 'nao');
PORTAL_VIEWS.push('cal');
VIEWS.cal = renderCalCasal;

/* Em quais dias de um mês o item aparece */
function diasDoMes(e, mes) {
  if (!okDate(e.data)) return [];
  const [y, m] = mes.split('-').map(Number), ult = new Date(y, m, 0).getDate(), r = repeteDe(e);
  if (e.data.slice(0, 7) > mes && r !== 'nao') return [];
  if (r === 'nao') return e.data.slice(0, 7) === mes ? [e.data] : [];
  if (r === 'anual') { const d = `${mes}-${e.data.slice(8)}`; return e.data.slice(5, 7) === mes.slice(5) && d >= e.data ? [d] : []; }
  if (r === 'mensalDia') {
    const wd = new Date(e.data + 'T12:00').getDay(), n = e.nth || nthPadrao(e.data);
    const pri = new Date(y, m - 1, 1).getDay(), primeiro = 1 + ((wd - pri + 7) % 7);
    let dia = n > 0 ? primeiro + (n - 1) * 7 : (() => { let x = primeiro; while (x + 7 <= ult) x += 7; return x; })();
    if (dia > ult) return [];
    const d = `${mes}-${pad(dia)}`; return d >= e.data ? [d] : [];
  }
  if (r === 'mensal') { const d = `${mes}-${pad(Math.min(+e.data.slice(8), ult))}`; return d >= e.data ? [d] : []; }
  if (r === 'semanal') {
    const out = [], base = new Date(e.data + 'T12:00'), w = base.getDay();
    for (let d = 1; d <= ult; d++) { const ds = `${mes}-${pad(d)}`; if (ds >= e.data && new Date(ds + 'T12:00').getDay() === w) out.push(ds); }
    return out;
  }
  return [];
}
function itensDoDia(ds) {
  return P.agenda.filter(e => !e._trancado && diasDoMes(e, ds.slice(0, 7)).includes(ds))
    .sort((a, b) => (a.hora || '99').localeCompare(b.hora || '99') || ORDEM_TIPOS.indexOf(a.tipo) - ORDEM_TIPOS.indexOf(b.tipo));
}
const feitoEm = (e, ds) => (e.feitos || []).includes(ds);
/* Próximas ocorrências (substitui a versão só-anual) */
proximaData = function (e, hoje = today()) {
  for (let i = 0; i < 14; i++) { const mes = shiftMonth(hoje.slice(0, 7), i); const d = diasDoMes(e, mes).find(x => x >= hoje); if (d) return d; }
  return e.data;
};
function atrasadas() {
  const hoje = today(), out = [];
  for (const e of P.agenda) {
    if (e._trancado || e.tipo !== 'obrigacao') continue;
    for (let i = -2; i <= 0; i++) for (const d of diasDoMes(e, shiftMonth(hoje.slice(0, 7), i))) if (d < hoje && !feitoEm(e, d)) out.push({ e, d });
  }
  return out.sort((a, b) => a.d.localeCompare(b.d));
}

P.calMes = null; P.calDia = null;
function renderCalCasal() {
  const g = portalGate(); if (g) return `<h2 class="title">Calendário do casal</h2>${g}`;
  const mes = P.calMes || today().slice(0, 7), dia = P.calDia || (mes === today().slice(0, 7) ? today() : mes + '-01');
  const [y, m] = mes.split('-').map(Number), ult = new Date(y, m, 0).getDate(), off = new Date(y, m - 1, 1).getDay();
  const porDia = {};
  for (const e of P.agenda) if (!e._trancado) for (const d of diasDoMes(e, mes)) (porDia[d] ||= []).push(e);
  let cells = '';
  for (let i = 0; i < off; i++) cells += '<span class="cc vazio"></span>';
  for (let d = 1; d <= ult; d++) {
    const ds = `${mes}-${pad(d)}`, its = (porDia[ds] || []).sort((a, b) => ORDEM_TIPOS.indexOf(a.tipo) - ORDEM_TIPOS.indexOf(b.tipo));
    const pend = its.some(e => e.tipo === 'obrigacao' && !feitoEm(e, ds));
    cells += `<button class="cc ${ds === today() ? 'hoje' : ''} ${ds === dia ? 'sel' : ''} ${pend && ds < today() ? 'atraso' : ''}" data-action="cc-dia" data-d="${ds}"><b>${d}</b><span class="cc-ic">${its.slice(0, 3).map(e => TIPOS_AG[e.tipo]?.[0] || '📌').join('')}${its.length > 3 ? '+' : ''}</span></button>`;
  }
  const lista = itensDoDia(dia), atr = atrasadas();
  return `
  <h2 class="title">Calendário do casal</h2>
  ${atr.length ? `<div class="card alert soft"><b>📋 ${atr.length} obrigaç${atr.length > 1 ? 'ões' : 'ão'} atrasada${atr.length > 1 ? 's' : ''}</b><span>${atr.slice(0, 3).map(x => `${esc(x.e.titulo)} (${fmtDate(x.d)})`).join(' · ')}</span></div>` : ''}
  <div class="month-nav"><button class="icon-btn" data-action="cc-mes" data-d="-1">‹</button><b>${MESES[m - 1]} ${y}</b><button class="icon-btn" data-action="cc-mes" data-d="1">›</button></div>
  <div class="card cal-casal"><div class="cc-sem">${['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map(x => `<span>${x}</span>`).join('')}</div><div class="cc-grid">${cells}</div>
    <div class="cc-leg">${ORDEM_TIPOS.map(k => `<span>${TIPOS_AG[k][0]} ${TIPOS_AG[k][1]}</span>`).join('')}</div></div>
  <div class="dia-head2"><h3>${fmtDateLong(dia)}</h3><button class="btn primary small" data-action="ag-novo-dia" data-d="${dia}">+ Adicionar</button></div>
  ${lista.map(e => {
    const ob = e.tipo === 'obrigacao', ok = feitoEm(e, dia);
    return `<div class="row ag-item ${ok ? 'done' : ''}">
      ${ob ? `<input type="checkbox" class="big-check" data-input="ob-feito" data-id="${e.id}" data-d="${dia}" ${ok ? 'checked' : ''} aria-label="Feito">` : `<span class="dir ev">${TIPOS_AG[e.tipo]?.[0] || '📌'}</span>`}
      <span class="row-main" data-action="ag-edit" data-id="${e.id}"><b>${ob ? '📋 ' : ''}${esc(e.titulo)}</b><small>${e.hora ? esc(e.hora) + ' · ' : ''}${TIPOS_AG[e.tipo]?.[1] || ''}${repeteDe(e) !== 'nao' ? ' · ' + repeteTxt(e).toLowerCase() : ''}${e.quem && e.quem !== 'ambos' ? ' · ' + esc(e.quem) : ''}${ok && e.feitoPor?.[dia] ? ` · feito por ${esc(e.feitoPor[dia])}` : ''}</small>${e.nota ? `<small class="muted">${esc(e.nota)}</small>` : ''}</span></div>`;
  }).join('') || `<p class="muted center">Nada marcado neste dia.</p>`}
  <p class="muted small center">Compartilhado: o que um marca, o outro vê. Os lembretes avisam na véspera e no dia, quando o app é aberto.</p>`;
}

/* Formulário da agenda com os novos tipos e repetição */
agForm = function (id, dataPadrao) {
  const e = id ? P.agenda.find(x => x.id === id) : null;
  F = { kind: 'ag', id: e?.id || null, titulo: e?.titulo || '', data: e?.data || dataPadrao || today(), hora: e?.hora || '', tipo: e?.tipo || 'compromisso', repete: e ? repeteDe(e) : 'nao', nth: e?.nth || 0, quem: e?.quem || 'ambos', nota: e?.nota || '', feitos: e?.feitos || [], feitoPor: e?.feitoPor || {} };
  agDesenhar();
};
function agDesenhar() {
  const e = F.id ? P.agenda.find(x => x.id === F.id) : null;
  const sh = $('#sheet'), y = sh?.classList.contains('open') ? sh.scrollTop : 0;
  sheet(e ? 'Editar' : 'Novo no calendário', `
    ${fld('O quê', 'titulo', F.titulo, 'maxlength="80" placeholder="Ex.: Pagar a luz, dentista, aniversário da mãe…"')}
    <div class="chips wrap">${ORDEM_TIPOS.map(k => `<button class="chip ${F.tipo === k ? 'on' : ''}" data-action="f-chip" data-g="tipo" data-k="${k}">${TIPOS_AG[k][0]} ${TIPOS_AG[k][1]}</button>`).join('')}</div>
    <div class="grid2">${fld('Data', 'data', F.data, 'type="date"')}${fld('Hora (opcional)', 'hora', F.hora, 'type="time"')}</div>
    <div class="field"><span>Repete</span><div class="chips wrap">${Object.entries(REPETE).map(([k, l]) => `<button class="chip ${F.repete === k ? 'on' : ''}" data-action="f-chip" data-g="repete" data-k="${k}">${l}</button>`).join('')}</div></div>
    ${F.repete === 'mensalDia' && okDate(F.data) ? (() => { const wd = new Date(F.data + 'T12:00').getDay(), n = F.nth || nthPadrao(F.data); return `<div class="field"><span>Qual ${DIAS_EXT[wd]} do mês? <small class="muted">(o dia da semana vem da data escolhida)</small></span><div class="chips wrap">${[1, 2, 3, 4, -1].map(k => `<button class="chip ${n === k ? 'on' : ''}" data-action="ag-nth" data-k="${k}">${ordFem(k, wd)} ${DIAS_EXT[wd]}</button>`).join('')}</div><p class="hint info">Vai aparecer ${repeteTxt({ data: F.data, repete: 'mensalDia', nth: n })}. Próximas: ${[0, 1, 2].map(i => diasDoMes({ data: F.data, repete: 'mensalDia', nth: n }, shiftMonth(F.data.slice(0, 7), i))[0]).filter(Boolean).map(d => d.slice(8) + '/' + d.slice(5, 7)).join(', ')}</p></div>`; })() : ''}
    <div class="field"><span>Para quem</span><div class="chips">${['ambos', 'Henrique', 'Paula'].map(p => `<button class="chip ${F.quem === p ? 'on' : ''}" data-action="f-chip" data-g="quem" data-k="${p}">${p === 'ambos' ? 'Os dois' : p}</button>`).join('')}</div></div>
    ${area('Observação', 'nota', F.nota, 'maxlength="500"')}
    <p class="hint info">📋 Obrigação ganha um quadradinho para marcar como feita (ex.: pagar conta, levar o carro na revisão). Se passar do dia sem marcar, aparece como atrasada.</p>`,
    `${e ? '<button class="btn ghost danger" data-action="ag-del">Apagar</button>' : ''}<button class="btn primary grow" data-action="ag-salvar">Salvar</button>`);
  if (y) sh.scrollTop = y;
}
agSalvar = async function () {
  if (!F.titulo.trim()) return toast('Escreva o que é.'); if (!okDate(F.data)) return toast('Data inválida.');
  const o = { id: F.id || novoId(), titulo: F.titulo.trim().slice(0, 80), data: F.data, hora: /^\d\d:\d\d$/.test(F.hora) ? F.hora : '', tipo: TIPOS_AG[F.tipo] ? F.tipo : 'compromisso',
    repete: REPETE[F.repete] ? F.repete : 'nao', nth: F.repete === 'mensalDia' ? (F.nth || nthPadrao(F.data)) : 0, anual: F.repete === 'anual', quem: F.quem, nota: F.nota.slice(0, 500), feitos: (F.feitos || []).filter(okDate).slice(-120), feitoPor: F.feitoPor || {}, autor: SESSION.user, em: Date.now() };
  if (await portalSave('agenda', o, 'Salvo no calendário ✓')) { closeSheet(); P.calDia = o.data; P.calMes = o.data.slice(0, 7); rerender(); }
};
/* Lembretes: obrigações pendentes também avisam */
lembretesAgenda = function () {
  for (const { e, d } of proximosEventos(1)) {
    if (e.tipo === 'obrigacao' && feitoEm(e, d)) continue;
    if (e.quem && e.quem !== 'ambos' && e.quem !== SESSION.user && e.tipo === 'obrigacao') continue;
    const k = `cofre:lembrete:${e.id}:${d}:${diasAte(d)}`;
    if (localStorage.getItem(k)) continue;
    localStorage.setItem(k, '1');
    avisar(`${TIPOS_AG[e.tipo]?.[0] || '📌'} ${diasAte(d) === 0 ? 'Hoje' : 'Amanhã'}`, `${e.titulo}${e.hora ? ' às ' + e.hora : ''}`);
  }
};

/* Hub: "Calendário do casal" no lugar da agenda; o das finanças fica com nome próprio */
for (const g of HUB) for (const it of g.items) {
  if (it[0] === 'agenda') { it[0] = 'cal'; it[1] = '📅'; it[2] = 'Calendário do casal'; it[3] = 'Obrigações, eventos, lembretes'; }
  if (it[0] === 'calendario') { it[2] = 'Calendário das finanças'; it[3] = 'Seus lançamentos por dia'; }
}
const _renderHub4 = renderHub;
renderHub = function () {
  let h = _renderHub4();
  const atr = atrasadas();
  if (atr.length) h = h.replace('<h3 class="section">Finanças</h3>', `<a class="card alert soft" href="#cal"><b>📋 ${atr.length} obrigaç${atr.length > 1 ? 'ões' : 'ão'} atrasada${atr.length > 1 ? 's' : ''}</b><span>${atr.slice(0, 2).map(x => esc(x.e.titulo)).join(' · ')}</span></a><h3 class="section">Finanças</h3>`);
  return h.replace(/href="#agenda"/g, 'href="#cal"');
};
VIEWS.hub = renderHub;

const _portalAction5 = portalAction;
portalAction = async function (a, d) {
  switch (a) {
    case 'cc-mes': P.calMes = shiftMonth(P.calMes || today().slice(0, 7), +d.d); P.calDia = P.calMes + '-01'; rerender(); return true;
    case 'cc-dia': P.calDia = d.d; rerender(); return true;
    case 'ag-novo-dia': agForm(null, d.d); return true;
    case 'ag-novo': agForm(null, P.calDia); return true;
    case 'ag-edit': agForm(d.id); return true;
    case 'ag-salvar': await agSalvar(); return true;
  }
  return _portalAction5(a, d);
};
const _portalInput5 = portalInput;
portalInput = async function (k, el) {
  if (k === 'ob-feito') {
    const e = P.agenda.find(x => x.id === el.dataset.id); if (!e) return true;
    const d = el.dataset.d, feitos = new Set(e.feitos || []), feitoPor = { ...(e.feitoPor || {}) };
    if (el.checked) { feitos.add(d); feitoPor[d] = SESSION.user; } else { feitos.delete(d); delete feitoPor[d]; }
    for (const k2 of Object.keys(feitoPor)) if (!feitos.has(k2)) delete feitoPor[k2];
    await portalSave('agenda', { ...e, feitos: [...feitos].sort().slice(-120), feitoPor }, el.checked ? 'Feito ✓' : '');
    return true;
  }
  return _portalInput5(k, el);
};


/* =====================================================================
   PORTAL — parte 5: Utilidades reorganizadas (Documentos, Senhas, Wi-Fi, Assinaturas)
   ===================================================================== */
UTIL_TIPOS.senha = ['🔑', 'Senha'];
const UTIL_MENU = [
  ['doc', '🪪', 'Meus documentos', 'RG, CNH, CPF, cartões, seguros — com foto'],
  ['senha', '🔑', 'Senhas', 'Sites e aplicativos'],
  ['wifi', '📶', 'Wi-Fi', 'Redes e senhas'],
  ['assin', '🔁', 'Assinaturas', 'Netflix, Spotify, quanto custa'],
];
const DONOS = { ambos: '👫 Dos dois', Henrique: 'Henrique', Paula: 'Paula' };
P.utilTipo = null; P.utilBusca = '';

renderUtil = function () {
  const g = portalGate(); if (g) return `<h2 class="title">Utilidades</h2>${g}`;
  const t = P.utilTipo;
  if (!t) {
    const conta = k => P.util.filter(u => u.tipo === k).length;
    return `
    <h2 class="title">Utilidades</h2>
    ${avisoCifra()}
    <div class="util-menu">${UTIL_MENU.map(([k, ic, nome, sub]) => `<button class="util-btn" data-action="util-tab" data-k="${k}"><i>${ic}</i><span><b>${nome}</b><small>${sub}</small></span><em>${conta(k) || ''}</em></button>`).join('')}</div>
    <a class="util-btn emerg-link" href="#emergencia"><i>🚑</i><span><b>Emergência</b><small>Alergias, tipo sanguíneo, contatos</small></span></a>
    <p class="muted small center">🔒 Documentos, senhas e Wi-Fi são trancados no celular antes de ir para a internet: só vocês dois conseguem abrir.</p>`;
  }
  const [, ic, nome] = UTIL_MENU.find(m => m[0] === t);
  const q = P.utilBusca.trim().toLowerCase();
  const nomeDe = u => (t === 'assin' ? u.nome : (P.plain[u.id]?.nome || P.plain[u.id]?.servico || P.plain[u.id]?.rede || '')) || '';
  let itens = P.util.filter(u => u.tipo === t).sort((a, b) => nomeDe(a).localeCompare(nomeDe(b)));
  if (q) itens = itens.filter(u => (nomeDe(u) + ' ' + (P.plain[u.id]?.usuario || '') + ' ' + (P.plain[u.id]?.dono || '')).toLowerCase().includes(q));
  const totalAss = P.util.filter(u => u.tipo === 'assin').reduce((s, u) => s + (u.valor || 0), 0);
  const secreto = t !== 'assin';
  const linha = u => {
    const s = P.plain[u.id] || {}, vendo = P.vendo === u.id;
    if (t === 'wifi') return `<div class="card util-item"><div class="ui-top"><b>📶 ${esc(s.rede || '🔒')}</b><button class="x-inline" data-action="util-edit" data-id="${u.id}" aria-label="Editar">✎</button></div>
      ${s.local ? `<small class="muted">${esc(s.local)}</small>` : ''}
      <div class="ui-campo"><small>Senha</small><code data-action="util-ver" data-id="${u.id}">${vendo ? esc(s.senha || '') : '••••••••'}</code><button class="btn small ghost" data-action="util-copiar" data-id="${u.id}" data-c="senha">Copiar</button></div></div>`;
    if (t === 'senha') return `<div class="card util-item"><div class="ui-top"><b>🔑 ${esc(s.servico || '🔒')}</b><button class="x-inline" data-action="util-edit" data-id="${u.id}" aria-label="Editar">✎</button></div>
      ${s.dono && s.dono !== 'ambos' ? `<small class="muted">de ${esc(s.dono)}</small>` : ''}
      ${s.usuario ? `<div class="ui-campo"><small>Usuário / e-mail</small><code>${esc(s.usuario)}</code><button class="btn small ghost" data-action="util-copiar" data-id="${u.id}" data-c="usuario">Copiar</button></div>` : ''}
      <div class="ui-campo"><small>Senha</small><code data-action="util-ver" data-id="${u.id}">${vendo ? esc(s.senha || '') : '••••••••'}</code><button class="btn small ghost" data-action="util-copiar" data-id="${u.id}" data-c="senha">Copiar</button></div>
      ${s.link && /^https?:\/\//i.test(s.link) ? `<a class="btn small ghost" href="${esc(s.link)}" target="_blank" rel="noopener noreferrer">Abrir site ↗</a>` : ''}
      ${s.obs ? `<small class="muted">${esc(s.obs)}</small>` : ''}</div>`;
    if (t === 'doc') return `<div class="card util-item" data-action="util-abrir" data-id="${u.id}"><div class="ui-top"><b>🪪 ${esc(s.nome || '🔒')}</b><small class="muted">${s.dono && s.dono !== 'ambos' ? esc(s.dono) : ''}</small></div>
      <small class="muted">${s.numero ? 'Nº ' + (vendo ? esc(s.numero) : '•••• ' + esc(String(s.numero).slice(-3))) : ''}${s.validade ? ` · vence ${fmtDate(s.validade)}${s.validade < today() ? ' ⚠️ vencido' : diasAte(s.validade) < 60 ? ' ⏳ vence logo' : ''}` : ''}</small>
      ${pdfValido(s.pdf) ? '<small>📄 PDF anexado</small>' : ''}
      ${(s.fotos || []).length ? `<div class="doc-thumbs">${s.fotos.map(f => /^data:image\/jpeg;base64,/.test(f) ? `<img src="${f}" alt="">` : '').join('')}</div>` : ''}</div>`;
    return `<div class="row" data-action="util-edit" data-id="${u.id}"><span class="dir">🔁</span><span class="row-main"><b>${esc(u.nome)}</b><small>dia ${esc(String(u.dia || '—'))}${u.quem ? ' · ' + esc(u.quem) : ''}</small></span><b>${money(u.valor || 0)}</b></div>`;
  };
  return `
  <button class="btn ghost small" data-action="util-tab" data-k="">‹ Utilidades</button>
  <h2 class="title">${ic} ${nome}</h2>
  ${secreto ? avisoCifra() : ''}
  <div class="util-acoes">${itens.length > 4 || q ? `<input class="inp" id="util-busca" placeholder="Buscar…" value="${esc(P.utilBusca)}">` : ''}<button class="btn primary" data-action="util-novo" ${secreto && !cifraPronta() ? 'disabled' : ''}>+ Adicionar</button></div>
  ${t === 'assin' && itens.length ? `<div class="card"><b>Total por mês: ${money(totalAss)}</b> <small class="muted">· por ano ${money(totalAss * 12)}</small></div>` : ''}
  ${itens.map(linha).join('') || emptyState(q ? 'Nada encontrado.' : 'Nada aqui ainda.')}
  ${secreto ? '<p class="muted small center">Toque nos ••• para mostrar por 20 segundos.</p>' : ''}`;
};

VIEWS.util = renderUtil;
const _imgParaJPEG = async (file, max = 1000) => {
  const img = await createImageBitmap(file); const s = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.62);
};
utilForm = function (id) {
  const u = id ? P.util.find(x => x.id === id) : null, t = u?.tipo || P.utilTipo || 'wifi', s = u ? P.plain[u.id] || {} : {};
  F = { kind: 'util', id: u?.id || null, tipo: t, ...s, fotos: [...(s.fotos || [])], dono: s.dono || 'ambos',
    nome: t === 'assin' ? u?.nome || '' : s.nome || '', valor: u?.valor ? (u.valor / 100).toFixed(2).replace('.', ',') : '', dia: u?.dia || '', quem: u?.quem || '' };
  drawUtilForm(!!u);
};
function drawUtilForm(edit) {
  const t = F.tipo;
  const donos = `<div class="field"><span>De quem é</span><div class="chips">${Object.entries(DONOS).map(([k, l]) => `<button class="chip ${F.dono === k ? 'on' : ''}" data-action="f-chip" data-g="dono" data-k="${k}">${l}</button>`).join('')}</div></div>`;
  const body = t === 'wifi' ? `${fld('Nome da rede', 'rede', F.rede, 'maxlength="60"')}${fld('Senha', 'senha', F.senha, 'maxlength="100" autocomplete="off"')}${fld('Onde', 'local', F.local, 'maxlength="60" placeholder="Casa, casa da mãe…"')}`
    : t === 'senha' ? `${fld('Site ou aplicativo', 'servico', F.servico, 'maxlength="60" placeholder="Ex.: Netflix, banco, Gov.br"')}${fld('Usuário / e-mail / CPF', 'usuario', F.usuario, 'maxlength="100" autocomplete="off"')}${fld('Senha', 'senha', F.senha, 'maxlength="120" autocomplete="new-password"')}${fld('Link (opcional)', 'link', F.link, 'maxlength="200" placeholder="https://"')}${donos}${area('Observações', 'obs', F.obs, 'maxlength="400" placeholder="Ex.: senha do cartão NÃO vai aqui"')}`
    : t === 'doc' ? `${fld('Documento', 'nome', F.nome, 'maxlength="60" placeholder="CNH, RG, CPF, cartão do SUS, seguro…"')}${donos}${fld('Número', 'numero', F.numero, 'maxlength="60" autocomplete="off"')}<div class="grid2">${fld('Emissão', 'emissao', F.emissao, 'type="date"')}${fld('Validade', 'validade', F.validade, 'type="date"')}</div>${area('Observações', 'obs', F.obs, 'maxlength="500"')}
      <div class="field"><span>Fotos (frente e verso)</span><div class="doc-thumbs edit">${F.fotos.map((f, i) => `<div><img src="${f}" alt=""><button class="x-inline" data-action="doc-fdel" data-i="${i}">×</button></div>`).join('')}</div>
      ${F.fotos.length < 2 ? `<label class="btn ghost full">📷 Adicionar foto<input type="file" accept="image/*" hidden data-input="doc-foto"></label>` : ''}</div>
      <div class="field"><span>PDF do documento</span>${F.pdf ? `<div class="row"><span class="dir">📄</span><span class="row-main"><b>${esc(F.pdfNome || 'documento.pdf')}</b><small>${Math.round(F.pdf.length * 0.75 / 1024)} KB</small></span><button class="x-inline" data-action="doc-pdfdel" aria-label="Tirar PDF">×</button></div>`
        : `<label class="btn ghost full">📎 Anexar PDF<input type="file" accept="application/pdf" hidden data-input="doc-pdf"></label>`}<small class="muted">Até 650 KB (um RG/CNH digitalizado costuma ter bem menos).</small></div>`
    : `${fld('Serviço', 'nome', F.nome, 'maxlength="40" placeholder="Netflix, Spotify…"')}<div class="grid2">${fld('Valor por mês', 'valor', F.valor, 'inputmode="decimal" placeholder="0,00"')}${fld('Dia da cobrança', 'dia', F.dia, 'inputmode="numeric" maxlength="2"')}</div>${fld('Quem paga', 'quem', F.quem, 'maxlength="20"')}`;
  sheet((edit ? 'Editar ' : 'Novo: ') + UTIL_MENU.find(m => m[0] === t)[2].toLowerCase(), body, `${edit ? '<button class="btn ghost danger" data-action="util-del">Apagar</button>' : ''}<button class="btn primary grow" data-action="util-salvar">Salvar${t !== 'assin' ? ' 🔒' : ''}</button>`);
}
utilSalvar = async function () {
  const id = F.id || novoId();
  if (F.tipo === 'assin') {
    if (!F.nome.trim()) return toast('Informe o serviço.'); const v = F.valor ? parseMoney(F.valor) : 0; if (isNaN(v)) return toast('Valor inválido.');
    if (await portalSave('util', { id, tipo: 'assin', nome: F.nome.trim().slice(0, 40), valor: v, dia: Math.min(31, Math.max(0, parseInt(F.dia) || 0)), quem: (F.quem || '').slice(0, 20), em: Date.now() }, 'Salvo ✓')) closeSheet();
    return;
  }
  const dono = DONOS[F.dono] ? F.dono : 'ambos';
  const dados = F.tipo === 'wifi' ? { rede: (F.rede || '').slice(0, 60), senha: (F.senha || '').slice(0, 100), local: (F.local || '').slice(0, 60) }
    : F.tipo === 'senha' ? { servico: (F.servico || '').slice(0, 60), usuario: (F.usuario || '').slice(0, 100), senha: (F.senha || '').slice(0, 120), link: /^https?:\/\//i.test(F.link || '') ? F.link.slice(0, 200) : '', obs: (F.obs || '').slice(0, 400), dono }
    : { nome: (F.nome || '').slice(0, 60), dono, numero: (F.numero || '').slice(0, 60), emissao: okDate(F.emissao) ? F.emissao : '', validade: okDate(F.validade) ? F.validade : '', obs: (F.obs || '').slice(0, 500), fotos: (F.fotos || []).filter(f => /^data:image\/jpeg;base64,/.test(f)).slice(0, 2),
        pdf: pdfValido(F.pdf) ? F.pdf : '', pdfNome: String(F.pdfNome || '').replace(/[^\w .()-]/g, '').slice(0, 80) };
  if (!(dados.rede || dados.nome || dados.servico)) return toast('Preencha o nome.');
  try {
    const enc = await cifrar(JSON.stringify(dados));
    if (enc.length > 950000) return toast('Ficou grande demais: tire uma das fotos ou use um PDF menor.');
    P.plain[id] = dados;
    if (await portalSave('util', { id, tipo: F.tipo, enc, em: Date.now() }, '🔒 Salvo e trancado ✓')) closeSheet();
  } catch (e) { toast(e.message); }
};
function abrirDoc(id) {
  const u = P.util.find(x => x.id === id), s = P.plain[id]; if (!u || !s) return;
  sheet(`🪪 ${esc(s.nome)}`, `
    ${s.dono && s.dono !== 'ambos' ? `<p class="muted">de ${esc(s.dono)}</p>` : ''}
    ${s.numero ? `<div class="ui-campo"><small>Número</small><code>${esc(s.numero)}</code><button class="btn small ghost" data-action="util-copiar" data-id="${id}" data-c="numero">Copiar</button></div>` : ''}
    ${s.emissao ? `<p><small class="muted">Emissão</small> ${fmtDate(s.emissao)}</p>` : ''}${s.validade ? `<p><small class="muted">Validade</small> ${fmtDate(s.validade)}${s.validade < today() ? ' ⚠️ vencido' : ''}</p>` : ''}
    ${s.obs ? `<p class="pre">${esc(s.obs)}</p>` : ''}
    ${pdfValido(s.pdf) ? `<div class="row-btns"><button class="btn primary grow" data-action="doc-pdf-abrir" data-id="${id}">📄 Abrir PDF</button><button class="btn ghost" data-action="doc-pdf-baixar" data-id="${id}">⬇ Baixar</button></div>` : ''}
    ${(s.fotos || []).map(f => /^data:image\/jpeg;base64,/.test(f) ? `<img class="foto-grande" src="${f}" alt="">` : '').join('')}`,
    `<button class="btn ghost grow" data-action="util-edit" data-id="${id}">✎ Editar</button>`);
}

const _portalAction6 = portalAction;
portalAction = async function (a, d) {
  switch (a) {
    case 'util-tab': P.utilTipo = d.k || null; P.vendo = null; P.utilBusca = ''; rerender(); return true;
    case 'util-abrir': abrirDoc(d.id); return true;
    case 'util-edit': closeSheet(); utilForm(d.id); return true;
    case 'util-salvar': await utilSalvar(); return true;
    case 'doc-fdel': F.fotos.splice(+d.i, 1); drawUtilForm(!!F.id); return true;
    case 'doc-pdfdel': F.pdf = ''; F.pdfNome = ''; drawUtilForm(!!F.id); return true;
    case 'doc-pdf-abrir': case 'doc-pdf-baixar': {
      const s2 = P.plain[d.id]; if (!pdfValido(s2?.pdf)) return true;
      const url = URL.createObjectURL(b64ToBlob(s2.pdf.split(',')[1], 'application/pdf'));
      if (a === 'doc-pdf-abrir') { const w = window.open(url, '_blank'); if (!w) location.assign(url); }
      else { const l = document.createElement('a'); l.href = url; l.download = (s2.pdfNome || (s2.nome || 'documento') + '.pdf').replace(/\.pdf$/i, '') + '.pdf'; document.body.appendChild(l); l.click(); l.remove(); }
      setTimeout(() => URL.revokeObjectURL(url), 60000); return true;
    }
    case 'util-copiar': { const v = P.plain[d.id]?.[d.c || 'senha']; if (v) { try { await navigator.clipboard.writeText(v); toast('Copiado ✓ (some da área de transferência em 30 s)'); setTimeout(() => navigator.clipboard.writeText('').catch(() => {}), 30000); } catch { toast('Não deu para copiar.'); } } return true; }
  }
  return _portalAction6(a, d);
};
const _portalInput6 = portalInput;
portalInput = async function (k, el) {
  if (k === 'doc-pdf') {
    const f = el.files[0]; if (!f) return true;
    if (f.type !== 'application/pdf' && !/\.pdf$/i.test(f.name)) { toast('Escolha um arquivo PDF.'); return true; }
    if (f.size > 650 * 1024) { toast(`PDF grande demais (${Math.round(f.size / 1024)} KB). O limite é 650 KB.`); return true; }
    const url = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(String(fr.result)); fr.readAsDataURL(f); });
    const pdf = 'data:application/pdf;base64,' + url.split(',')[1];
    if (!pdfValido(pdf)) { toast('Esse arquivo não parece um PDF de verdade.'); return true; }
    F.pdf = pdf; F.pdfNome = f.name; drawUtilForm(!!F.id); return true;
  }
  if (k === 'doc-foto') {
    const f = el.files[0]; if (!f || !/^image\//.test(f.type)) return true;
    try { F.fotos.push(await _imgParaJPEG(f)); drawUtilForm(!!F.id); } catch { toast('Não consegui ler a foto.'); }
    return true;
  }
  return _portalInput6(k, el);
};
document.addEventListener('input', ev => { if (ev.target.id === 'util-busca') { P.utilBusca = ev.target.value; clearTimeout(P._ub); P._ub = setTimeout(() => { const pos = ev.target.selectionStart; rerender(); const b = $('#util-busca'); if (b) { b.focus(); b.setSelectionRange(pos, pos); } }, 300); } });
for (const g of HUB) for (const it of g.items) if (it[0] === 'util') { it[1] = '🗂️'; it[2] = 'Documentos e senhas'; it[3] = 'Docs, senhas, Wi-Fi, assinaturas'; }

/* Aceita só PDF de verdade: começa com "%PDF" (JVBER em base64) */
function pdfValido(d) { return typeof d === 'string' && d.length < 900000 && /^data:application\/pdf;base64,JVBER[A-Za-z0-9+/=]+$/.test(d); }

/* =====================================================================
   PLANNER — um para cada pessoa, privado (fica só no aparelho e no
   arquivo de dados pessoal no Drive; nunca vai para o Firebase do casal)
   ===================================================================== */
HUB.unshift({ sec: 'Meu Planner', items: [['planner', '📒', 'Planner', 'Só você vê: dia, tarefas, hábitos…']] });

/* ---------- Armazenamento ---------- */
const PL = { cache: null, timer: null, cron: null, estudoIni: null };
function plDados() {
  if (PL.cache) return PL.cache;
  let d; try { d = JSON.parse(setting('planner') || 'null'); } catch { d = null; }
  if (!d || typeof d !== 'object') d = {};
  d.itens = d.itens && typeof d.itens === 'object' ? d.itens : {};
  d.del = d.del && typeof d.del === 'object' ? d.del : {};
  return (PL.cache = d);
}
function plGravar() {
  const d = plDados(); const lim = Date.now() - 120 * 864e5;
  for (const k in d.del) if (d.del[k] < lim) delete d.del[k];
  try { setting('planner', JSON.stringify(d)); } catch { toast('Memória do aparelho cheia: apague fotos antigas do diário.', 5000); }
  markDirty();
}
const plTodos = m => Object.values(plDados().itens).filter(o => !m || o.m === m);
const plGet = id => plDados().itens[id];
function plSet(o) {
  if (!o.id) o.id = 'p' + uid();
  o.u = Date.now(); plDados().itens[o.id] = o; delete plDados().del[o.id]; plGravar(); return o;
}
function plDel(id) { const d = plDados(); delete d.itens[id]; d.del[id] = Date.now(); plGravar(); }
function plDia(ds = today()) { return plGet('dia-' + ds) || { id: 'dia-' + ds, m: 'dia', ds }; }
function plDiaSet(ds, patch) { return plSet({ ...plDia(ds), ...patch }); }
function plCfg() { return { agua: 8, cor: '', modulos: null, fonte: 1, ...(plGet('cfg')?.v || {}) }; }
function aguaCfg() { const c = plCfg(); const meta = +c.aguaMl > 0 ? +c.aguaMl : (+c.agua > 0 ? +c.agua * 250 : 2000); const copo = +c.copoMl > 0 ? +c.copoMl : 250; return { meta, copo, copos: Math.max(1, Math.ceil(meta / copo)) }; }
const mlTxt = ml => ml >= 1000 ? `${(ml / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} L` : `${Math.round(ml)} ml`;
const aguaMlDia = d => (+d.agua || 0) * (+d.copo || aguaCfg().copo);
function plCfgSet(patch) { plSet({ id: 'cfg', m: 'cfg', v: { ...plCfg(), ...patch } }); }

/* sincronização junto com as finanças pessoais (arquivo privado de cada um no Drive) */
function plExport() { const d = plDados(); return { itens: d.itens, del: d.del }; }
function plMerge(r) {
  if (!r || typeof r !== 'object') return { n: 0, frente: Object.keys(plDados().itens).length > 0 };
  const d = plDados(); let n = 0, frente = false;
  const ri = r.itens && typeof r.itens === 'object' ? r.itens : {}, rd = r.del && typeof r.del === 'object' ? r.del : {};
  for (const [id, t] of Object.entries(rd)) if (/^[\w-]{1,80}$/.test(id) && Number.isFinite(t) && t > (d.del[id] || 0)) { d.del[id] = t; if (d.itens[id] && (d.itens[id].u || 0) <= t) { delete d.itens[id]; n++; } }
  for (const [id, o] of Object.entries(ri)) {
    if (!/^[\w-]{1,80}$/.test(id) || !o || typeof o !== 'object' || o.id !== id || typeof o.m !== 'string') continue;
    if ((d.del[id] || 0) >= (o.u || 0)) continue;
    if (!d.itens[id] || (o.u || 0) > (d.itens[id].u || 0)) { d.itens[id] = o; n++; }
  }
  for (const [id, o] of Object.entries(d.itens)) if (!ri[id] || (ri[id].u || 0) < (o.u || 0)) { frente = true; break; }
  if (!frente) for (const id in d.del) if (!(id in rd)) { frente = true; break; }
  if (n) { try { setting('planner', JSON.stringify(d)); } catch {} }
  return { n, frente };
}

/* ---------- Utilidades ---------- */
const DSEM = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const dsDe = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const plAdd = (ds, n) => { const [y, m, d] = ds.split('-').map(Number); return dsDe(new Date(y, m - 1, d + n)); };
const plDiff = (a, b) => Math.round((new Date(b + 'T12:00') - new Date(a + 'T12:00')) / 864e5);
const plSeg = ds => { const d = new Date(ds + 'T12:00'); return plAdd(ds, -((d.getDay() + 6) % 7)); };
const fmtCurta = ds => { const d = new Date(ds + 'T12:00'); return `${DSEM[d.getDay()]} ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`; };
const fmtMin = m => m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, '0') : ''}` : `${m} min`;
const tags = t => [...new Set((String(t || '').match(/#[\p{L}\d_-]+/gu) || []).map(x => x.toLowerCase()))];
const plSub = () => location.hash.split('/')[1] || '';
const plIr = (m, extra) => { location.hash = '#planner' + (m ? '/' + m : '') + (extra ? '/' + extra : ''); };
const HUM = [['5', '😄', 'Ótimo'], ['4', '🙂', 'Bem'], ['3', '😐', 'Normal'], ['2', '😕', 'Pra baixo'], ['1', '😢', 'Mal']];
const humEmoji = k => (HUM.find(h => h[0] === String(k)) || [])[1] || '';

/* ---------- Módulos ---------- */
const PL_MODS = [
  ['hoje', '🏠', 'Hoje'], ['tarefas', '✅', 'Tarefas'], ['habitos', '🌱', 'Hábitos'], ['academia', '🏋️', 'Academia'], ['rotinas', '⏰', 'Rotinas'],
  ['agenda', '📅', 'Agenda'], ['objetivos', '🎯', 'Objetivos'], ['estudos', '📚', 'Estudos'], ['trabalho', '💼', 'Trabalho'],
  ['casa', '🏡', 'Casa'], ['saude', '💪', 'Saúde'], ['autocuidado', '💇', 'Autocuidado'], ['feminina', '❤️', 'Saúde feminina'],
  ['espiritual', '📖', 'Espiritual'], ['diario', '📔', 'Diário'], ['humor', '😊', 'Humor'], ['hobbies', '🎨', 'Hobbies'],
  ['datas', '🎉', 'Datas importantes'], ['stats', '📈', 'Estatísticas'], ['busca', '🔎', 'Pesquisa'], ['linha', '🕒', 'Linha do tempo'], ['config', '⚙️', 'Personalização'],
];
function plModsVisiveis() {
  const c = plCfg(); const ordem = Array.isArray(c.modulos) ? c.modulos : null;
  let l = PL_MODS.filter(m => !(c.ocultos || (CFG.owner === 'Paula' ? [] : ['feminina'])).includes(m[0]));
  if (ordem) l.sort((a, b) => ((ordem.indexOf(a[0]) + 1) || 99) - ((ordem.indexOf(b[0]) + 1) || 99));
  return l;
}

/* ---------- Coleções genéricas (formulário + lista) ---------- */
const PL_COLS = {
  projeto: { nome: 'Projeto', campos: [['nome', 'Nome', 'texto'], ['cor', 'Cor', 'sel', ['🔵', '🟢', '🟡', '🟠', '🔴', '🟣']], ['notas', 'Notas', 'area']], tit: o => `${o.cor || '🔵'} ${o.nome}` },
  materia: { nome: 'Matéria', campos: [['nome', 'Nome', 'texto'], ['prof', 'Professor(a)', 'texto'], ['dias', 'Dias de estudo', 'dias']], tit: o => o.nome, sub: o => [o.prof, (o.dias || []).map(d => DSEM[d]).join(', ')].filter(Boolean).join(' · ') },
  prova: { nome: 'Prova ou trabalho', campos: [['tipo', 'Tipo', 'sel', ['Prova', 'Trabalho', 'Revisão']], ['titulo', 'Título', 'texto'], ['materia', 'Matéria', 'materia'], ['data', 'Data', 'data'], ['nota', 'Nota tirada', 'texto'], ['feito', 'Concluído', 'check']], tit: o => `${o.tipo || 'Prova'}: ${o.titulo}`, sub: o => [o.data && fmtCurta(o.data), plMateriaNome(o.materia), o.nota && 'nota ' + o.nota].filter(Boolean).join(' · '), data: 'data' },
  anotacao: { nome: 'Anotação', campos: [['titulo', 'Título', 'texto'], ['materia', 'Matéria', 'materia'], ['texto', 'Texto', 'area']], tit: o => o.titulo || 'Anotação', sub: o => [plMateriaNome(o.materia), (o.texto || '').slice(0, 60)].filter(Boolean).join(' · ') },
  cliente: { nome: 'Cliente', campos: [['nome', 'Nome do cliente', 'texto'], ['tel', 'WhatsApp (com DDD)', 'texto'], ['contato', 'Falar com (se for outra pessoa, ex.: pai, mãe)', 'texto'], ['notas', 'Observações', 'area']], tit: o => o.nome, sub: o => [o.contato && 'falar com ' + o.contato, o.tel].filter(Boolean).join(' · ') },
  pendencia: { nome: 'Pendência', campos: [['texto', 'O que fazer', 'texto'], ['cliente', 'Cliente', 'cliente'], ['data', 'Prazo', 'data'], ['feito', 'Feito', 'check']], tit: o => o.texto, sub: o => [plClienteNome(o.cliente), o.data && 'até ' + fmtCurta(o.data)].filter(Boolean).join(' · '), data: 'data' },
  compromisso: { nome: 'Compromisso de trabalho', campos: [['titulo', 'O quê', 'texto'], ['cliente', 'Cliente', 'cliente'], ['data', 'Data', 'data'], ['hora', 'Hora', 'hora'], ['local', 'Local', 'texto']], tit: o => o.titulo, sub: o => [o.data && fmtCurta(o.data), o.hora, plClienteNome(o.cliente), o.local].filter(Boolean).join(' · '), data: 'data' },
  manutencao: { nome: 'Manutenção', campos: [['nome', 'O quê (ex.: trocar filtro)', 'texto'], ['cada', 'Repetir a cada (dias)', 'num'], ['ultima', 'Última vez', 'data']], tit: o => o.nome, sub: o => plProxTxt(o) },
  estoque: { nome: 'Item de estoque', campos: [['nome', 'Produto', 'texto'], ['qtd', 'Quantidade em casa', 'num'], ['min', 'Avisar quando tiver menos de', 'num']], tit: o => o.nome, sub: o => `${o.qtd || 0} em casa${o.min ? ` · mínimo ${o.min}` : ''}${(+o.qtd || 0) < (+o.min || 0) ? ' · ⚠ acabando' : ''}` },
  consulta: { nome: 'Consulta', campos: [['quem', 'Médico / especialidade', 'texto'], ['data', 'Data', 'data'], ['hora', 'Hora', 'hora'], ['local', 'Local', 'texto'], ['notas', 'Anotações', 'area']], tit: o => o.quem, sub: o => [o.data && fmtCurta(o.data), o.hora, o.local].filter(Boolean).join(' · '), data: 'data' },
  exercicio: { nome: 'Exercício', campos: [['data', 'Data', 'data'], ['tipo', 'Tipo', 'texto'], ['min', 'Minutos', 'num'], ['notas', 'Notas', 'texto']], tit: o => o.tipo || 'Exercício', sub: o => [o.data && fmtCurta(o.data), o.min && fmtMin(+o.min)].filter(Boolean).join(' · '), data: 'data' },
  medida: { nome: 'Medidas', campos: [['data', 'Data', 'data'], ['peso', 'Peso (kg)', 'num'], ['cintura', 'Cintura (cm)', 'num'], ['quadril', 'Quadril (cm)', 'num'], ['braco', 'Braço (cm)', 'num'], ['coxa', 'Coxa (cm)', 'num']], tit: o => o.peso ? `${o.peso} kg` : 'Medidas', sub: o => [o.data && fmtCurta(o.data), o.cintura && `cintura ${o.cintura}`, o.quadril && `quadril ${o.quadril}`].filter(Boolean).join(' · '), data: 'data' },
  cuidado: { nome: 'Cuidado', campos: [['nome', 'Cuidado (ex.: hidratação)', 'texto'], ['grupo', 'Grupo', 'sel', ['Skincare', 'Cabelo', 'Unhas', 'Sobrancelha', 'Depilação', 'Outro']], ['cada', 'Repetir a cada (dias)', 'num'], ['ultima', 'Última vez', 'data']], tit: o => o.nome, sub: o => [o.grupo, plProxTxt(o)].filter(Boolean).join(' · ') },
  produto: { nome: 'Produto favorito', campos: [['nome', 'Produto', 'texto'], ['para', 'Para quê', 'texto'], ['onde', 'Onde comprar / preço', 'texto']], tit: o => o.nome, sub: o => [o.para, o.onde].filter(Boolean).join(' · ') },
  oracao: { nome: 'Pedido de oração', campos: [['texto', 'Pedido', 'area'], ['por', 'Por quem', 'texto'], ['resp', 'Respondida', 'check']], tit: o => (o.resp ? '🙌 ' : '🙏 ') + (o.texto || '').slice(0, 80), sub: o => o.por || '' },
  devocional: { nome: 'Devocional', campos: [['data', 'Data', 'data'], ['ref', 'Passagem', 'texto'], ['texto', 'O que aprendi', 'area']], tit: o => o.ref || 'Devocional', sub: o => [o.data && fmtCurta(o.data), (o.texto || '').slice(0, 50)].filter(Boolean).join(' · '), data: 'data' },
  midia: { nome: 'Item', campos: [['tipo', 'Tipo', 'sel', ['Livro', 'Filme', 'Série', 'Jogo', 'Desenho', 'Artesanato', 'Projeto']], ['nome', 'Nome', 'texto'], ['status', 'Status', 'sel', ['Quero', 'Fazendo', 'Concluído']], ['nota', 'Nota (0–10)', 'num'], ['notas', 'Comentários', 'area']], tit: o => o.nome, sub: o => [o.tipo, o.status, o.nota && `nota ${o.nota}`].filter(Boolean).join(' · ') },
  desejo: { nome: 'Wishlist', campos: [['nome', 'O quê', 'texto'], ['preco', 'Preço aproximado', 'texto'], ['link', 'Onde / link', 'texto'], ['tenho', 'Já consegui', 'check']], tit: o => (o.tenho ? '✓ ' : '') + o.nome, sub: o => [o.preco, o.link].filter(Boolean).join(' · ') },
  data: { nome: 'Data importante', campos: [['nome', 'O quê (ex.: aniversário da mãe)', 'texto'], ['tipo', 'Tipo', 'sel', ['Aniversário', 'Evento', 'Consulta', 'Data especial']], ['data', 'Data', 'data'], ['anual', 'Repete todo ano', 'check']], tit: o => o.nome, sub: o => plDataTxt(o).replace(/^ · /, '') },
};
function plMateriaNome(id) { return id ? plGet(id)?.nome || '' : ''; }
function plClienteNome(id) { return id ? plGet(id)?.nome || '' : ''; }
function plProx(o) { return o.ultima && +o.cada > 0 ? plAdd(o.ultima, +o.cada) : null; }
function plProxTxt(o) { const p = plProx(o); if (!p) return o.ultima ? `última ${fmtCurta(o.ultima)}` : 'ainda não feito'; const d = plDiff(today(), p); return d < 0 ? `⚠ atrasado ${-d} dia(s)` : d === 0 ? 'é hoje' : `próxima em ${d} dia(s)`; }
function plDataProx(o) { if (!o.data) return null; if (!o.anual) return o.data; const h = today(); let p = h.slice(0, 4) + o.data.slice(4); if (p < h) p = (+h.slice(0, 4) + 1) + o.data.slice(4); return p; }
function plDataTxt(o) { const p = plDataProx(o); if (!p) return o.tipo || ''; const d = plDiff(today(), p); return `${o.tipo || ''} · ${fmtCurta(p)} · ${d === 0 ? 'é hoje! 🎉' : d < 0 ? 'já passou' : `faltam ${d} dia(s)`}`; }

function plForm(col, id, preset = {}) {
  const o = id ? { ...plGet(id) } : { m: col, ...preset };
  F = { kind: 'pl', col, o }; plFormDraw();
}
function plFormDraw() {
  const { col, o } = F, def = PL_COLS[col], id = o.id;
  const campo = ([k, label, tipo, ops]) => {
    const v = o[k] ?? '';
    if (tipo === 'area') return `<label class="field"><span>${label}</span><textarea rows="4" data-input="pl-f" data-k="${k}">${esc(v)}</textarea></label>`;
    if (tipo === 'check') return `<label class="check-row"><input type="checkbox" data-input="pl-f" data-k="${k}" ${v ? 'checked' : ''}><span>${label}</span></label>`;
    if (tipo === 'sel') return `<div class="field"><span>${label}</span><div class="chips wrap">${ops.map(x => `<button class="chip ${v === x ? 'on' : ''}" data-action="pl-fsel" data-k="${k}" data-v="${esc(x)}">${esc(x)}</button>`).join('')}</div></div>`;
    if (tipo === 'dias') return `<div class="field"><span>${label}</span><div class="chips wrap">${DSEM.map((x, i) => `<button class="chip ${(v || []).includes(i) ? 'on' : ''}" data-action="pl-fdia" data-k="${k}" data-v="${i}">${x}</button>`).join('')}</div></div>`;
    if (tipo === 'materia' || tipo === 'cliente') { const l = plTodos(tipo); return `<div class="field"><span>${label}</span><div class="chips wrap"><button class="chip ${!v ? 'on' : ''}" data-action="pl-fsel" data-k="${k}" data-v="">Nenhum</button>${l.map(x => `<button class="chip ${v === x.id ? 'on' : ''}" data-action="pl-fsel" data-k="${k}" data-v="${x.id}">${esc(x.nome)}</button>`).join('')}</div></div>`; }
    const t = tipo === 'data' ? 'date' : tipo === 'hora' ? 'time' : 'text';
    return `<label class="field"><span>${label}</span><input type="${t}" ${tipo === 'num' ? 'inputmode="decimal"' : ''} value="${esc(v)}" data-input="pl-f" data-k="${k}"></label>`;
  };
  openSheet(`<div class="sheet-head"><button class="icon-btn" data-action="close-sheet">✕</button><h2>${id ? '' : 'Novo: '}${def.nome}</h2><span></span></div>
    ${def.campos.map(campo).join('')}
    <div class="sheet-actions">${id ? '<button class="btn ghost danger" data-action="pl-apagar">Apagar</button>' : ''}<button class="btn primary grow" data-action="pl-salvar">Salvar</button></div>`);
}
function plFormRedraw() { const sh = $('#sheet'), y = sh.scrollTop; plFormDraw(); sh.scrollTop = y; }
function plLista(col, filtro = () => true, ordem) {
  const def = PL_COLS[col]; let l = plTodos(col).filter(filtro);
  l.sort(ordem || ((a, b) => def.data ? String(a[def.data] || '9').localeCompare(String(b[def.data] || '9')) : String(def.tit(a)).localeCompare(String(def.tit(b)))));
  return l.length ? l.map(o => `<div class="row" data-action="pl-edit" data-col="${col}" data-id="${o.id}" role="button"><span class="row-main"><b>${esc(def.tit(o))}</b>${def.sub ? `<small>${esc(def.sub(o))}</small>` : ''}</span><span class="muted">›</span></div>`).join('') : `<p class="muted small">Nada ainda.</p>`;
}
const plBtnNovo = (col, txt, preset = '') => `<button class="btn ghost full" data-action="pl-novo" data-col="${col}" data-preset="${esc(preset)}">＋ ${txt || PL_COLS[col].nome}</button>`;
const plSec = (t, corpo, extra = '') => `<section class="card pl-sec"><div class="pl-sec-h"><h3>${t}</h3>${extra}</div>${corpo}</section>`;

/* ---------- Tarefas ---------- */
const TAB_TAREFAS = [['inbox', 'Inbox'], ['hoje', 'Hoje'], ['amanha', 'Amanhã'], ['semana', 'Semana'], ['algum', 'Algum dia'], ['feitas', 'Feitas']];
function tarefaNa(t, aba) {
  const h = today();
  if (aba === 'feitas') return t.feita;
  if (t.feita) return false;
  if (aba === 'inbox') return !t.data && !t.algum;
  if (aba === 'algum') return !!t.algum && !t.data;
  if (!t.data) return false;
  if (aba === 'hoje') return t.data <= h;
  if (aba === 'amanha') return t.data === plAdd(h, 1);
  if (aba === 'semana') return t.data > h && t.data <= plAdd(plSeg(h), 6);
  return false;
}
function tarefaLinha(t) {
  const proj = t.proj ? plGet(t.proj) : null, sub = (t.check || []);
  const atras = t.data && t.data < today() && !t.feita;
  return `<div class="row item ${t.feita ? 'done' : ''} prio${t.prio || 0}">
    <input type="checkbox" class="big-check" data-input="pl-tarefa" data-id="${t.id}" ${t.feita ? 'checked' : ''} aria-label="Concluir">
    <span class="row-main" data-action="pl-tarefa-edit" data-id="${t.id}"><b>${t.prio >= 2 ? '🔥 ' : t.prio === 1 ? '❗ ' : ''}${esc(t.texto)}</b>
    <small>${[t.data && (atras ? `⚠ ${fmtCurta(t.data)}` : fmtCurta(t.data)), t.hora, proj && `${proj.cor || '🔵'} ${proj.nome}`, sub.length && `☑ ${sub.filter(x => x.ok).length}/${sub.length}`, ...tags(t.texto)].filter(Boolean).map(esc).join(' · ')}</small></span></div>`;
}
function renderPlTarefas() {
  const aba = PL.abaTarefa || 'hoje', proj = PL.projFiltro || '';
  let l = plTodos('tarefa').filter(t => proj ? t.proj === proj : tarefaNa(t, aba));
  if (proj && aba !== 'feitas') l = l.filter(t => !t.feita);
  l.sort((a, b) => (b.prio || 0) - (a.prio || 0) || String(a.data || '9').localeCompare(String(b.data || '9')) || (a.ord || 0) - (b.ord || 0));
  const projs = plTodos('projeto');
  return `
  <div class="card add-item"><input id="pl-tarefa-nova" maxlength="200" placeholder="Nova tarefa… (use #etiqueta)" autocomplete="off"><button class="btn primary" data-action="pl-tarefa-add">+</button></div>
  <div class="chips scroll-x">${TAB_TAREFAS.map(([k, l2]) => `<button class="chip ${!proj && aba === k ? 'on' : ''}" data-action="pl-aba-tarefa" data-k="${k}">${l2} <small>${plTodos('tarefa').filter(t => tarefaNa(t, k)).length || ''}</small></button>`).join('')}</div>
  <div class="chips scroll-x">${projs.map(p => `<button class="chip ${proj === p.id ? 'on' : ''}" data-action="pl-proj" data-id="${p.id}">${esc((p.cor || '🔵') + ' ' + p.nome)}</button>`).join('')}<button class="chip ghost" data-action="pl-novo" data-col="projeto">＋ Projeto</button></div>
  ${proj ? `<p class="muted small">Projeto <b>${esc(plGet(proj)?.nome || '')}</b> · <button class="link" data-action="pl-edit" data-col="projeto" data-id="${proj}">editar projeto</button></p>` : ''}
  ${l.map(tarefaLinha).join('') || emptyState(aba === 'hoje' ? 'Nada para hoje. Que tal puxar algo da Inbox?' : 'Nenhuma tarefa aqui.')}`;
}
function tarefaForm(id, preset = {}) {
  const t = id ? { ...plGet(id) } : { m: 'tarefa', texto: '', prio: 0, check: [], ...preset };
  F = { kind: 'pltarefa', o: t };
  drawTarefaForm();
}
function drawTarefaForm() {
  const t = F.o, h = today();
  const quando = t.feita ? '' : t.algum ? 'algum' : !t.data ? 'inbox' : t.data === h ? 'hoje' : t.data === plAdd(h, 1) ? 'amanha' : 'data';
  openSheet(`<div class="sheet-head"><button class="icon-btn" data-action="close-sheet">✕</button><h2>${t.id ? 'Tarefa' : 'Nova tarefa'}</h2><span></span></div>
    <label class="field"><span>Tarefa</span><input value="${esc(t.texto)}" maxlength="200" data-input="pl-tf" data-k="texto"></label>
    <div class="field"><span>Quando</span><div class="chips wrap">${[['inbox', 'Inbox'], ['hoje', 'Hoje'], ['amanha', 'Amanhã'], ['algum', 'Algum dia'], ['data', '📅 Escolher data']].map(([k, l]) => `<button class="chip ${quando === k ? 'on' : ''}" data-action="pl-tf-quando" data-k="${k}">${l}</button>`).join('')}</div></div>
    ${quando === 'data' || (t.data && !['hoje', 'amanha'].includes(quando)) ? `<label class="field"><span>Data</span><input type="date" value="${esc(t.data || '')}" data-input="pl-tf" data-k="data"></label>` : ''}
    <label class="field"><span>Hora (opcional, para lembrete)</span><input type="time" value="${esc(t.hora || '')}" data-input="pl-tf" data-k="hora"></label>
    <div class="field"><span>Prioridade</span><div class="chips wrap">${[[0, 'Normal'], [1, '❗ Importante'], [2, '🔥 Urgente']].map(([k, l]) => `<button class="chip ${(t.prio || 0) === k ? 'on' : ''}" data-action="pl-tf-prio" data-k="${k}">${l}</button>`).join('')}</div></div>
    <div class="field"><span>Projeto</span><div class="chips wrap"><button class="chip ${!t.proj ? 'on' : ''}" data-action="pl-tf-proj" data-k="">Nenhum</button>${plTodos('projeto').map(p => `<button class="chip ${t.proj === p.id ? 'on' : ''}" data-action="pl-tf-proj" data-k="${p.id}">${esc((p.cor || '🔵') + ' ' + p.nome)}</button>`).join('')}</div></div>
    <div class="field"><span>Checklist</span>${(t.check || []).map((c, i) => `<div class="row item ${c.ok ? 'done' : ''}"><input type="checkbox" data-input="pl-tf-ck" data-i="${i}" ${c.ok ? 'checked' : ''}><span class="row-main"><b>${esc(c.t)}</b></span><button class="x-inline" data-action="pl-tf-ckdel" data-i="${i}">×</button></div>`).join('')}
      <div class="card add-item"><input id="pl-ck-novo" maxlength="120" placeholder="Adicionar passo"><button class="btn" data-action="pl-tf-ckadd">+</button></div></div>
    <div class="sheet-actions">${t.id ? '<button class="btn ghost danger" data-action="pl-tf-del">Apagar</button>' : ''}<button class="btn primary grow" data-action="pl-tf-salvar">Salvar</button></div>`);
}

/* ---------- Hábitos ---------- */
function habitoFeito(h, ds = today()) { return !!(h.dias || {})[ds]; }
function habitoHoje(h, ds = today()) { const d = new Date(ds + 'T12:00').getDay(); return !h.semana?.length || h.semana.includes(d); }
function sequencia(h) {
  let n = 0, ds = today(); if (!habitoFeito(h, ds)) ds = plAdd(ds, -1);
  for (let i = 0; i < 1000; i++) { if (!habitoHoje(h, ds)) { ds = plAdd(ds, -1); continue; } if (!habitoFeito(h, ds)) break; n++; ds = plAdd(ds, -1); }
  return n;
}
function melhorSeq(h) { const ds = Object.keys(h.dias || {}).sort(); let best = 0, cur = 0, prev = null; for (const d of ds) { cur = prev && plDiff(prev, d) === 1 ? cur + 1 : 1; best = Math.max(best, cur); prev = d; } return best; }
function habitoLinha(h, ds = today()) {
  const ult7 = [...Array(7)].map((_, i) => plAdd(ds, i - 6));
  return `<div class="row item ${habitoFeito(h, ds) ? 'done' : ''}">
    <input type="checkbox" class="big-check" data-input="pl-habito" data-id="${h.id}" data-ds="${ds}" ${habitoFeito(h, ds) ? 'checked' : ''}>
    <span class="row-main" data-action="pl-habito-edit" data-id="${h.id}"><b>${esc((h.icone || '🌱') + ' ' + h.nome)}</b>
    <small>🔥 ${sequencia(h)} dia(s) seguidos${h.hora ? ' · ⏰ ' + h.hora : ''} · <span class="hab-7">${ult7.map(d => `<i class="${habitoFeito(h, d) ? 'ok' : habitoHoje(h, d) ? '' : 'off'}"></i>`).join('')}</span></small></span></div>`;
}
function renderPlHabitos() {
  const l = plTodos('habito').sort((a, b) => (a.ord || 0) - (b.ord || 0) || a.nome.localeCompare(b.nome));
  const hoje = l.filter(h => habitoHoje(h));
  return `<p class="muted small">Marque todo dia. A sequência 🔥 conta os dias seguidos sem falhar (dias fora da programação não quebram).</p>
    ${hoje.map(h => habitoLinha(h)).join('') || emptyState('Crie seu primeiro hábito: beber água, ler 10 páginas, orar…')}
    ${l.length > hoje.length ? `<h3 class="section">Não programados para hoje</h3>${l.filter(h => !habitoHoje(h)).map(h => habitoLinha(h)).join('')}` : ''}
    <button class="btn ghost full" data-action="pl-habito-edit" data-id="">＋ Novo hábito</button>
    <div class="chips wrap"><span class="muted small">Modelos:</span>${[['💧', 'Beber água'], ['📖', 'Ler 10 páginas'], ['🙏', 'Orar'], ['🏃', 'Caminhar 30 min'], ['🧴', 'Skincare'], ['😴', 'Dormir antes das 23h']].map(([i, n]) => `<button class="chip" data-action="pl-habito-modelo" data-i="${i}" data-n="${n}">${i} ${n}</button>`).join('')}</div>`;
}
function habitoForm(id) { openSheetHabito(id ? { ...plGet(id) } : { m: 'habito', nome: '', icone: '🌱', semana: [], dias: {} }, id); }

/* ---------- Academia ---------- */
const TECNICAS = ['Normal', 'Drop-set', 'Rest-pause', 'Isometria (pausa)', 'Bi-set', 'Super-série', 'Pirâmide', 'Até a falha', 'Negativa lenta', 'Parciais alongadas', 'Cluster'];
const TEC_INFO = {
  'Drop-set': 'Na última série, ao falhar, tire 20–30% da carga e continue sem descanso.',
  'Rest-pause': 'Ao falhar, descanse 10–15 s e faça mais repetições com a mesma carga (1–2 vezes).',
  'Isometria (pausa)': 'Segure 1–3 s parado no ponto indicado (no topo ou na parte alongada).',
  'Bi-set': 'Dois exercícios seguidos, sem descanso entre eles; descansa só depois do segundo.',
  'Super-série': 'Dois exercícios de músculos opostos seguidos (ex.: bíceps e tríceps).',
  'Pirâmide': 'Aumenta a carga e diminui as repetições a cada série.',
  'Até a falha': 'Vá até não conseguir mais uma repetição com boa execução.',
  'Negativa lenta': 'Desça em 3–4 s controlando o peso.',
  'Parciais alongadas': 'Ao falhar, faça meias-repetições só na parte em que o músculo está alongado.',
  'Cluster': 'Divida a série em blocos curtos com 10–20 s de pausa entre eles.',
};
const E = (nome, series, reps, desc, tec = 'Normal', obs = '') => ({ nome, series, reps, carga: '', desc, tec, obs });
const OBS_GERAL = 'Pare a 0–2 repetições da falha. Quando fizer o topo da faixa em todas as séries, aumente a carga.';
function treinosSugeridos(dono) {
  const P2 = dono === 'Paula';
  if (P2) return [
    { nome: 'Inferiores A — glúteos e quadríceps', dias: [1], ex: [
      E('Agachamento livre (ou no Smith)', 4, '6–10', '2–3 min', 'Normal', 'Desça o máximo que conseguir mantendo a coluna neutra. Trabalha glúteo e quadríceps.'),
      E('Hip thrust com barra', 4, '8–12', '2 min', 'Isometria (pausa)', 'Segure 1–2 s lá em cima apertando o glúteo.'),
      E('Leg press 45°', 3, '10–15', '90 s', 'Normal', 'Pés na altura média da plataforma.'),
      E('Cadeira extensora', 3, '12–15', '90 s', 'Drop-set', 'Drop-set só na última série.'),
      E('Cadeira abdutora', 3, '15–20', '60–90 s', 'Normal', 'Tronco levemente inclinado à frente pega mais o glúteo.'),
      E('Panturrilha em pé', 3, '10–15', '60–90 s', 'Isometria (pausa)', 'Pausa de 2 s embaixo, com a panturrilha alongada. Em pé dá mais resultado que sentado.'),
    ] },
    { nome: 'Superiores A — costas, peito, ombros e braços', dias: [2], ex: [
      E('Puxada frontal (pulldown)', 3, '8–12', '2 min', 'Normal', 'Puxe a barra até o queixo, cotovelos para baixo.'),
      E('Supino com halteres (ou máquina)', 3, '8–12', '2 min'),
      E('Remada baixa no cabo', 3, '10–12', '90 s', 'Normal', 'Deixe as escápulas irem à frente no alongamento.'),
      E('Desenvolvimento com halteres', 3, '10–12', '90 s'),
      E('Elevação lateral', 3, '12–15', '60–90 s'),
      E('Tríceps francês no cabo (acima da cabeça)', 2, '10–15', '90 s', 'Normal', 'Braço acima da cabeça faz o tríceps crescer mais que na polia comum.'),
      E('Rosca direta com halteres', 2, '10–15', '90 s'),
    ] },
    { nome: 'Inferiores B — posterior de coxa e glúteos', dias: [4], ex: [
      E('Levantamento terra romeno (stiff)', 4, '8–10', '2–3 min', 'Negativa lenta', 'Quadril para trás, joelhos levemente dobrados, desça em 3 s.'),
      E('Agachamento búlgaro', 3, '8–12 cada perna', '90 s–2 min', 'Normal', 'Tronco inclinado à frente foca mais no glúteo.'),
      E('Cadeira flexora sentada', 3, '10–15', '90 s', 'Normal', 'A sentada faz o posterior crescer mais que a deitada.'),
      E('Hip thrust na máquina ou Smith', 3, '10–15', '90 s', 'Rest-pause', 'Rest-pause na última série.'),
      E('Glúteo no cabo (coice)', 3, '12–15 cada perna', '60–90 s'),
      E('Panturrilha em pé', 3, '10–15', '60–90 s', 'Isometria (pausa)', 'Pausa de 2 s embaixo.'),
    ] },
    { nome: 'Corpo todo — glúteos + superiores B', dias: [5], ex: [
      E('Agachamento sumô com halter', 3, '10–12', '2 min', 'Normal', 'Pés afastados e pontas para fora: glúteo e adutores.'),
      E('Hip thrust com barra', 3, '8–12', '2 min', 'Isometria (pausa)', 'Pausa de 1–2 s no topo.'),
      E('Cadeira flexora sentada', 3, '12–15', '90 s'),
      E('Cadeira extensora', 2, '15', '90 s', 'Isometria (pausa)', 'Segure 2 s com a perna esticada.'),
      E('Remada curvada com halteres', 3, '10–12', '90 s'),
      E('Supino inclinado com halteres', 3, '10–12', '90 s'),
      E('Elevação lateral', 2, '15', '60 s'),
      E('Abdominal no cabo ou máquina', 3, '12–15', '60 s'),
    ] },
  ];
  return [
    { nome: 'Superiores A — peito, ombros e tríceps', dias: [1], ex: [
      E('Supino reto com barra', 4, '6–10', '2–3 min', 'Normal', 'Exercício principal do dia: busque aumentar a carga toda semana.'),
      E('Supino inclinado com halteres', 3, '8–12', '2 min'),
      E('Desenvolvimento com halteres', 3, '8–10', '2 min'),
      E('Elevação lateral', 4, '12–15', '60–90 s', 'Drop-set', 'Drop-set na última série.'),
      E('Crucifixo no cabo (ou peck deck)', 3, '12–15', '90 s', 'Isometria (pausa)', 'Pausa de 1 s com o peito bem alongado.'),
      E('Tríceps francês no cabo (acima da cabeça)', 3, '10–12', '90 s', 'Normal', 'Braço acima da cabeça faz o tríceps crescer mais que na polia comum.'),
      E('Tríceps na polia com corda', 2, '12–15', '60–90 s', 'Rest-pause', 'Rest-pause na última série.'),
    ] },
    { nome: 'Inferiores A — quadríceps', dias: [2], ex: [
      E('Agachamento livre', 4, '6–10', '3 min', 'Normal', 'Desça o máximo com a coluna neutra.'),
      E('Leg press 45°', 3, '10–12', '2 min'),
      E('Cadeira extensora', 3, '12–15', '90 s', 'Drop-set', 'Drop-set na última série.'),
      E('Cadeira flexora sentada', 3, '10–12', '90 s', 'Normal', 'A sentada faz o posterior crescer mais que a deitada.'),
      E('Panturrilha em pé', 4, '10–15', '60–90 s', 'Isometria (pausa)', 'Pausa de 2 s embaixo, alongado.'),
      E('Abdominal no cabo', 3, '12–15', '60 s'),
    ] },
    { nome: 'Superiores B — costas e bíceps', dias: [4], ex: [
      E('Barra fixa (ou puxada frontal)', 4, '6–10', '2–3 min', 'Normal', 'Se fizer mais de 10, use peso extra.'),
      E('Remada curvada com barra', 4, '8–10', '2 min'),
      E('Remada unilateral com halter (serrote)', 3, '10–12', '90 s', 'Normal', 'Deixe o ombro descer no alongamento.'),
      E('Crucifixo inverso (posterior de ombro)', 3, '12–15', '60–90 s'),
      E('Rosca direta com barra', 3, '8–12', '90 s–2 min', 'Negativa lenta', 'Descida em 3 s, carga pesada.'),
      E('Rosca inclinada com halteres', 3, '10–12', '90 s', 'Normal', 'Braço atrás do corpo alonga o bíceps.'),
      E('Rosca martelo', 2, '10–12', '60–90 s', 'Rest-pause', 'Rest-pause na última série.'),
    ] },
    { nome: 'Superiores C + posterior de coxa', dias: [5], ex: [
      E('Levantamento terra romeno (stiff)', 3, '8–10', '2–3 min', 'Negativa lenta', 'Quadril para trás, desça em 3 s.'),
      E('Agachamento búlgaro', 3, '8–12 cada perna', '90 s–2 min'),
      E('Cadeira flexora sentada', 3, '10–12', '90 s'),
      E('Supino inclinado na máquina', 3, '8–12', '2 min'),
      E('Puxada frontal pegada neutra', 3, '8–12', '2 min'),
      E('Elevação lateral no cabo', 3, '12–15', '60–90 s'),
      E('Rosca alternada + tríceps testa', 3, '10–12', '90 s', 'Bi-set', 'Faça os dois seguidos e descanse só depois.'),
      E('Panturrilha em pé', 3, '10–15', '60–90 s', 'Isometria (pausa)'),
    ] },
  ];
}
function semearTreinos() {
  if (plGet('acad-seed')) return;
  treinosSugeridos(CFG.owner).forEach((t, i) => plSet({ m: 'treino', nome: t.nome, dias: t.dias, ord: i, ex: t.ex.map(x => ({ ...x, id: uid() })), feitos: {} }));
  plSet({ id: 'acad-seed', m: 'acadseed', em: Date.now() });
}
const treinosDoDia = ds => { const d = new Date(ds + 'T12:00').getDay(); return plTodos('treino').filter(t => (t.dias || []).includes(d)).sort((a, b) => (a.ord || 0) - (b.ord || 0)); };
const treinoProg = (t, ds) => (t.ex || []).length ? ((t.feitos || {})[ds] || []).filter(id => t.ex.some(x => x.id === id)).length / t.ex.length : 0;
const exResumo = x => [x.series && x.reps ? `${x.series}×${x.reps}` : '', x.carga ? `${x.carga} kg` : '', x.desc ? `⏱ ${x.desc}` : '', x.tec && x.tec !== 'Normal' ? `⚡ ${x.tec}` : ''].filter(Boolean).join(' · ');
function exLinhaHoje(t, x, ds) {
  const ok = ((t.feitos || {})[ds] || []).includes(x.id);
  const ult = (x.hist || []).slice(-2), sub = ult.length === 2 ? (+ult[1].carga > +ult[0].carga ? ' ↑' : +ult[1].carga < +ult[0].carga ? ' ↓' : '') : '';
  return `<div class="row item acad-ex ${ok ? 'done' : ''}">
    <input type="checkbox" class="big-check" data-input="pl-acad-feito" data-t="${t.id}" data-x="${x.id}" data-ds="${ds}" ${ok ? 'checked' : ''}>
    <span class="row-main" data-action="pl-ex-edit" data-t="${t.id}" data-x="${x.id}"><b>${esc(x.nome)}</b><small>${esc(exResumo(x))}${sub}</small>${x.obs ? `<small class="muted">${esc(x.obs)}</small>` : ''}</span>
    <label class="acad-kg"><input inputmode="decimal" value="${esc(x.carga || '')}" placeholder="kg" data-input="pl-acad-carga" data-t="${t.id}" data-x="${x.id}"><small>kg</small></label></div>`;
}
function renderPlAcademia() {
  semearTreinos();
  const ds = PL.diaAcad || today(), hoje = treinosDoDia(ds), todos = plTodos('treino').sort((a, b) => (a.ord || 0) - (b.ord || 0));
  const sem = [1, 2, 3, 4, 5, 6, 0];
  return `${monthDia(ds, 'pl-acad-dia').replace('disabled', '')}
    ${hoje.length ? hoje.map(t => { const p = treinoProg(t, ds); return plSec(`🏋️ ${esc(t.nome)}`, `<div class="pl-barra"><i style="width:${Math.round(p * 100)}%"></i></div><small class="muted">${((t.feitos || {})[ds] || []).length} de ${t.ex.length} exercícios${p >= 1 ? ' · treino concluído 💪' : ''}</small>${t.ex.map(x => exLinhaHoje(t, x, ds)).join('')}`, `<button class="link" data-action="pl-treino-edit" data-id="${t.id}">editar</button>`); }).join('')
      : `<div class="card center"><div class="pl-grande">😴</div><b>${ds === today() ? 'Hoje' : fmtCurta(ds)} é dia de descanso</b><p class="muted small">Descansar também faz o músculo crescer.</p></div>`}
    ${plSec('Semana', `<div class="pl-crono">${sem.map(d => { const ts = todos.filter(t => (t.dias || []).includes(d)); return `<div class="${new Date(ds + 'T12:00').getDay() === d ? 'hoje' : ''}"><b>${DSEM[d]}</b>${ts.map(t => `<span>${esc(t.nome.split('—')[0].trim())}</span>`).join('') || '<span class="muted">descanso</span>'}</div>`; }).join('')}</div>`)}
    ${plSec('📋 Meus treinos', (todos.map(t => `<div class="row" data-action="pl-treino-edit" data-id="${t.id}" role="button"><span class="row-main"><b>${esc(t.nome)}</b><small>${(t.dias || []).map(d => DSEM[d]).join(', ') || 'sem dia'} · ${t.ex.length} exercícios · ${t.ex.reduce((s2, x) => s2 + (+x.series || 0), 0)} séries</small></span><span class="muted">›</span></div>`).join('') || '<p class="muted small">Nenhum treino.</p>')
      + `<button class="btn ghost full" data-action="pl-treino-edit" data-id="">＋ Novo treino</button><button class="link" data-action="pl-acad-restaurar">restaurar o treino sugerido</button>`)}
    <details class="card acad-ciencia"><summary><b>🔬 Por que o treino foi montado assim</b></summary>
      <ul>
        <li><b>Cada músculo 2× por semana:</b> treinar um músculo pelo menos 2 vezes na semana dá mais resultado do que 1 vez.</li>
        <li><b>10 ou mais séries por músculo na semana:</b> mais séries semanais tendem a dar mais crescimento; o foco ${CFG.owner === 'Paula' ? '(glúteos e pernas)' : '(peito, costas, ombros e braços)'} recebe mais séries.</li>
        <li><b>Perto da falha:</b> com cargas leves ou pesadas o ganho de músculo é parecido, desde que a série termine perto da falha. Carga pesada dá mais força.</li>
        <li><b>Descanso de 2–3 min nos exercícios grandes:</b> descansar mais de 60 s entre séries rende um pouco mais.</li>
        <li><b>Músculo alongado:</b> flexora sentada, tríceps acima da cabeça e panturrilha em pé deram mais crescimento que as versões "encurtadas".</li>
        <li><b>Glúteo:</b> hip thrust e agachamento deram crescimento de glúteo parecido; o agachamento ainda pega mais coxa, por isso os dois estão no treino.</li>
        ${CFG.owner === 'Paula' ? '<li><b>Mulheres e homens</b> ganham músculo em proporção parecida com o mesmo treino.</li>' : ''}
      </ul>
      <p class="muted small">${OBS_GERAL} Os pesos começam vazios para você preencher. É uma sugestão geral: se tiver dor, lesão ou alguma condição de saúde, ajuste com um profissional de educação física.</p>
    </details>`;
}
function treinoForm(id) { const t = id ? JSON.parse(JSON.stringify(plGet(id))) : { m: 'treino', nome: '', dias: [], ex: [], feitos: {}, ord: Date.now() }; F = { kind: 'pltreino', o: t }; drawTreinoForm(); }
function drawTreinoForm() {
  const t = F.o;
  openSheet(`<div class="sheet-head"><button class="icon-btn" data-action="close-sheet">✕</button><h2>${t.id ? 'Treino' : 'Novo treino'}</h2><span></span></div>
    <label class="field"><span>Nome</span><input value="${esc(t.nome)}" maxlength="70" placeholder="ex.: Treino A — peito e tríceps" data-input="pl-trf" data-k="nome"></label>
    <div class="field"><span>Dias da semana</span><div class="chips wrap">${[1, 2, 3, 4, 5, 6, 0].map(i => `<button class="chip ${(t.dias || []).includes(i) ? 'on' : ''}" data-action="pl-trf-dia" data-k="${i}">${DSEM[i]}</button>`).join('')}</div></div>
    <h3 class="section">Exercícios <small class="muted">${t.ex.reduce((s2, x) => s2 + (+x.series || 0), 0)} séries</small></h3>
    ${t.ex.map((x, i) => `<div class="row item"><span class="row-main" data-action="pl-trf-ex" data-i="${i}"><b>${i + 1}. ${esc(x.nome)}</b><small>${esc(exResumo(x))}</small></span><button class="icon-btn" data-action="pl-trf-mover" data-i="${i}" data-d="-1" ${i === 0 ? 'disabled' : ''}>↑</button><button class="icon-btn" data-action="pl-trf-mover" data-i="${i}" data-d="1" ${i === t.ex.length - 1 ? 'disabled' : ''}>↓</button></div>`).join('') || '<p class="muted small">Nenhum exercício ainda.</p>'}
    <button class="btn ghost full" data-action="pl-trf-ex" data-i="-1">＋ Adicionar exercício</button>
    <div class="sheet-actions">${t.id ? '<button class="btn ghost danger" data-action="pl-trf-del">Apagar treino</button>' : ''}<button class="btn primary grow" data-action="pl-trf-salvar">Salvar</button></div>`);
}
function exForm(i) {
  const x = i >= 0 ? { ...F.o.ex[i] } : { id: uid(), nome: '', series: 3, reps: '8–12', carga: '', desc: '90 s', tec: 'Normal', obs: '', hist: [] };
  F.ex = { i, x }; drawExForm();
}
function drawExForm() {
  const { x, i } = F.ex, hist = (x.hist || []).slice(-6).reverse(), rec = (x.hist || []).reduce((m, h) => Math.max(m, +h.carga || 0), 0);
  openSheet(`<div class="sheet-head"><button class="icon-btn" data-action="pl-exf-voltar">‹</button><h2>Exercício</h2><span></span></div>
    <label class="field"><span>Exercício</span><input value="${esc(x.nome)}" maxlength="70" data-input="pl-exf" data-k="nome"></label>
    <div class="grid2"><label class="field"><span>Séries</span><input inputmode="numeric" value="${esc(x.series)}" data-input="pl-exf" data-k="series"></label><label class="field"><span>Repetições</span><input value="${esc(x.reps)}" placeholder="8–12" data-input="pl-exf" data-k="reps"></label></div>
    <div class="grid2"><label class="field"><span>Carga (kg)</span><input inputmode="decimal" value="${esc(x.carga)}" data-input="pl-exf" data-k="carga"></label><label class="field"><span>Descanso</span><input value="${esc(x.desc)}" placeholder="90 s" data-input="pl-exf" data-k="desc"></label></div>
    <div class="field"><span>Técnica / estratégia</span><div class="chips wrap">${TECNICAS.map(tc => `<button class="chip ${x.tec === tc ? 'on' : ''}" data-action="pl-exf-tec" data-k="${tc}">${tc}</button>`).join('')}</div>${TEC_INFO[x.tec] ? `<p class="hint info">${TEC_INFO[x.tec]}</p>` : ''}</div>
    <label class="field"><span>Observações</span><textarea rows="3" data-input="pl-exf" data-k="obs" placeholder="ex.: banco no 3, pegada fechada">${esc(x.obs || '')}</textarea></label>
    ${hist.length ? `<h3 class="section">Histórico de carga${rec ? ` · recorde ${rec} kg` : ''}</h3>${hist.map(h => `<div class="casal-linha"><span>${fmtCurta(h.ds)}</span><b>${esc(h.carga)} kg</b></div>`).join('')}` : ''}
    <div class="sheet-actions">${i >= 0 ? '<button class="btn ghost danger" data-action="pl-exf-del">Remover</button>' : ''}<button class="btn primary grow" data-action="pl-exf-ok">${i >= 0 ? 'Ok' : 'Adicionar'}</button></div>`);
}
function registrarCarga(ex, v) { if (v === '' || v == null || String(v) === String(ex.carga)) { ex.carga = v; return; } ex.carga = v; const h = [...(ex.hist || [])]; const ds = today(); if (h.length && h[h.length - 1].ds === ds) h[h.length - 1].carga = v; else h.push({ ds, carga: v }); ex.hist = h.slice(-60); }

/* ---------- Rotinas (checklist que zera todo dia) ---------- */
const ROT_MOMENTOS = [['manha', '🌅 Manhã'], ['tarde', '☀️ Tarde'], ['noite', '🌙 Noite'], ['casa', '🧹 Faxina diária'], ['outra', '✨ Personalizada']];
const ROT_MODELOS = { manha: ['Beber um copo de água', 'Arrumar a cama', 'Oração / devocional', 'Café da manhã', 'Skincare da manhã'], noite: ['Separar a roupa de amanhã', 'Skincare da noite', 'Revisar o dia', 'Celular longe 30 min antes de dormir'], casa: ['Lavar a louça', 'Varrer a cozinha', 'Recolher o lixo', 'Limpar a pia do banheiro', 'Arrumar a sala'], tarde: ['Almoço', 'Pausa de 10 min', 'Beber água'] };
function rotinaDe(k) { return plGet('rot-' + k) || { id: 'rot-' + k, m: 'rotina', k, itens: [], feitos: {} }; }
function rotinaProg(r, ds = today()) { const f = (r.feitos || {})[ds] || []; return r.itens.length ? f.filter(i => i < r.itens.length).length / r.itens.length : 0; }
function renderPlRotinas() {
  const ds = today();
  return ROT_MOMENTOS.map(([k, nome]) => {
    const r = rotinaDe(k), f = (r.feitos || {})[ds] || [];
    return plSec(`${nome} ${r.itens.length ? `<small class="muted">${f.length}/${r.itens.length}</small>` : ''}`,
      `${r.itens.length ? `<div class="pl-barra"><i style="width:${Math.round(rotinaProg(r) * 100)}%"></i></div>` : ''}
      ${r.itens.map((t, i) => `<div class="row item ${f.includes(i) ? 'done' : ''}"><input type="checkbox" data-input="pl-rot" data-k="${k}" data-i="${i}" ${f.includes(i) ? 'checked' : ''}><span class="row-main"><b>${esc(t)}</b></span>${PL.editRot === k ? `<button class="x-inline" data-action="pl-rot-del" data-k="${k}" data-i="${i}">×</button>` : ''}</div>`).join('')}
      ${PL.editRot === k ? `<div class="card add-item"><input id="pl-rot-novo-${k}" maxlength="80" placeholder="Novo passo"><button class="btn" data-action="pl-rot-add" data-k="${k}">+</button></div>
        ${!r.itens.length && ROT_MODELOS[k] ? `<button class="btn ghost full" data-action="pl-rot-modelo" data-k="${k}">Usar modelo pronto</button>` : ''}` : ''}`,
      `<button class="link" data-action="pl-rot-editar" data-k="${k}">${PL.editRot === k ? 'pronto' : 'editar'}</button>`);
  }).join('') + `<p class="muted small center">As caixinhas zeram sozinhas todo dia.</p>`;
}

/* ---------- Objetivos ---------- */
const OBJ_PER = [['ano', 'Do ano'], ['mes', 'Do mês'], ['semana', 'Da semana'], ['dia', 'Do dia']];
function objProg(o) { const e = o.etapas || []; if (!e.length) return o.feito ? 1 : 0; return e.filter(x => x.ok).length / e.length; }
function renderPlObjetivos() {
  const per = PL.objPer || 'ano';
  const l = plTodos('objetivo').filter(o => (o.per || 'ano') === per).sort((a, b) => objProg(a) - objProg(b));
  return `<div class="seg">${OBJ_PER.map(([k, n]) => `<button class="${per === k ? 'on' : ''}" data-action="pl-obj-per" data-k="${k}">${n}</button>`).join('')}</div>
    ${l.map(o => { const p = objProg(o); return `<div class="card pl-obj" data-action="pl-obj-edit" data-id="${o.id}" role="button"><b>${p >= 1 ? '🏆 ' : '🎯 '}${esc(o.nome)}</b><small class="muted">${(o.etapas || []).filter(x => x.ok).length}/${(o.etapas || []).length} etapas${o.prazo ? ' · até ' + fmtCurta(o.prazo) : ''}</small><div class="pl-barra"><i style="width:${Math.round(p * 100)}%"></i></div></div>`; }).join('') || emptyState('Nenhum objetivo aqui ainda.')}
    <button class="btn ghost full" data-action="pl-obj-edit" data-id="">＋ Novo objetivo</button>`;
}
function objForm(id) {
  const o = id ? { ...plGet(id), etapas: [...(plGet(id).etapas || [])] } : { m: 'objetivo', nome: '', per: PL.objPer || 'ano', etapas: [] };
  F = { kind: 'plobj', o }; drawObjForm();
}
function drawObjForm() {
  const o = F.o;
  openSheet(`<div class="sheet-head"><button class="icon-btn" data-action="close-sheet">✕</button><h2>Objetivo</h2><span>${Math.round(objProg(o) * 100)}%</span></div>
    <label class="field"><span>Objetivo</span><input value="${esc(o.nome)}" maxlength="120" data-input="pl-of" data-k="nome"></label>
    <div class="field"><span>Período</span><div class="chips wrap">${OBJ_PER.map(([k, n]) => `<button class="chip ${o.per === k ? 'on' : ''}" data-action="pl-of-per" data-k="${k}">${n}</button>`).join('')}</div></div>
    <label class="field"><span>Prazo</span><input type="date" value="${esc(o.prazo || '')}" data-input="pl-of" data-k="prazo"></label>
    <div class="field"><span>Pequenas etapas</span>${(o.etapas || []).map((e, i) => `<div class="row item ${e.ok ? 'done' : ''}"><input type="checkbox" data-input="pl-of-et" data-i="${i}" ${e.ok ? 'checked' : ''}><span class="row-main"><b>${esc(e.t)}</b></span><button class="x-inline" data-action="pl-of-etdel" data-i="${i}">×</button></div>`).join('')}
      <div class="card add-item"><input id="pl-et-novo" maxlength="120" placeholder="Próxima etapa"><button class="btn" data-action="pl-of-etadd">+</button></div></div>
    <div class="sheet-actions">${o.id ? '<button class="btn ghost danger" data-action="pl-of-del">Apagar</button>' : ''}<button class="btn primary grow" data-action="pl-of-salvar">Salvar</button></div>`);
}

/* ---------- Estudos ---------- */
function estudoHoje(ds = today()) { return +(plDia(ds).estudo || 0); }
function renderPlEstudos() {
  const rodando = PL.estudoIni;
  const mats = plTodos('materia'), dow = new Date().getDay();
  const semana = [...Array(7)].map((_, i) => plAdd(plSeg(today()), i));
  const porMat = {}; for (const s of plTodos('sessao').filter(s => s.data >= plAdd(today(), -30))) porMat[s.materia || ''] = (porMat[s.materia || ''] || 0) + (+s.min || 0);
  return `${plSec('⏱ Tempo estudado hoje', `<div class="pl-grande">${fmtMin(estudoHoje())}</div>
      ${rodando ? `<p class="center">Estudando ${esc(plMateriaNome(PL.estudoMat) || '')} desde ${new Date(rodando).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</p><button class="btn primary full big" data-action="pl-estudo-parar">⏹ Parar e salvar</button>`
        : `<div class="chips wrap"><button class="chip ${!PL.estudoMat ? 'on' : ''}" data-action="pl-estudo-mat" data-id="">Geral</button>${mats.map(m => `<button class="chip ${PL.estudoMat === m.id ? 'on' : ''}" data-action="pl-estudo-mat" data-id="${m.id}">${esc(m.nome)}</button>`).join('')}</div>
        <button class="btn primary full big" data-action="pl-estudo-ini">▶ Começar a estudar</button>
        <div class="chips wrap">${[15, 30, 60].map(n => `<button class="chip" data-action="pl-estudo-mais" data-k="${n}">+${n} min</button>`).join('')}</div>`}`)}
    ${plSec('📅 Cronograma da semana', `<div class="pl-crono">${semana.map(ds => { const d = new Date(ds + 'T12:00').getDay(); const ms = mats.filter(m => (m.dias || []).includes(d)); return `<div class="${d === dow ? 'hoje' : ''}"><b>${DSEM[d]}</b>${ms.map(m => `<span>${esc(m.nome)}</span>`).join('') || '<span class="muted">—</span>'}<small>${fmtMin(estudoHoje(ds))}</small></div>`; }).join('')}</div>`)}
    ${plSec('📘 Matérias', plLista('materia') + plBtnNovo('materia'), Object.keys(porMat).length ? `<small class="muted">30 dias: ${Object.entries(porMat).map(([k, v]) => `${esc(plMateriaNome(k) || 'Geral')} ${fmtMin(v)}`).join(' · ')}</small>` : '')}
    ${plSec('📝 Provas, trabalhos e revisões', plLista('prova', o => !o.feito) + plBtnNovo('prova'), `<button class="link" data-action="pl-ver-feitos">${PL.verFeitos ? 'ocultar concluídos' : 'ver concluídos'}</button>`)}
    ${PL.verFeitos ? plSec('Concluídos', plLista('prova', o => o.feito)) : ''}
    ${plSec('🗒 Anotações', plLista('anotacao') + plBtnNovo('anotacao'))}`;
}

/* ---------- Saúde ---------- */
function renderPlSaude() {
  const ds = PL.diaSaude || today(), d = plDia(ds), cfg = plCfg();
  const ult = plTodos('medida').sort((a, b) => String(b.data).localeCompare(String(a.data)));
  const pesos = ult.filter(x => x.peso).slice(0, 8).reverse();
  return `${monthDia(ds, 'pl-saude-dia')}
    ${plSec('💧 Água', `<div class="pl-agua">${[...Array(Math.max(aguaCfg().copos, +d.agua || 0))].map((_, i) => `<button class="${i < (+d.agua || 0) ? 'on' : ''}" data-action="pl-agua" data-ds="${ds}" data-k="${i + 1}">💧</button>`).join('')}</div><small class="muted">${mlTxt(aguaMlDia(d))} de ${mlTxt(aguaCfg().meta)} · ${+d.agua || 0} de ${aguaCfg().copos} copos de ${aguaCfg().copo} ml</small>`, '<button class="link" data-action="pl-ir" data-k="config">mudar meta</button>')}
    ${plSec('😴 Sono', `<div class="grid2"><label class="field"><span>Horas dormidas</span><input inputmode="decimal" value="${esc(d.sono || '')}" data-input="pl-dia" data-ds="${ds}" data-k="sono" placeholder="7,5"></label><label class="field"><span>Qualidade (1–5)</span><input inputmode="numeric" value="${esc(d.sonoQ || '')}" data-input="pl-dia" data-ds="${ds}" data-k="sonoQ"></label></div>`)}
    ${plSec('🙂 Humor', humorPicker(ds))}
    ${plSec('🤕 Dor e sintomas', `<div class="field"><span>Dor (0 = nenhuma, 10 = muita)</span><div class="chips wrap">${[...Array(11)].map((_, i) => `<button class="chip ${String(d.dor ?? '') === String(i) ? 'on' : ''}" data-action="pl-dia-set" data-ds="${ds}" data-k="dor" data-v="${i}">${i}</button>`).join('')}</div></div>
      <label class="field"><span>Onde dói / sintomas</span><input value="${esc(d.sintomas || '')}" maxlength="200" data-input="pl-dia" data-ds="${ds}" data-k="sintomas" placeholder="ex.: dor de cabeça, enjoo"></label>`)}
    ${plSec('⚖️ Peso e medidas', `${pesos.length > 1 ? `<div class="pl-spark">${pesos.map(x => `<div title="${x.peso} kg"><i style="height:${Math.round(20 + 60 * (x.peso - Math.min(...pesos.map(p => +p.peso))) / Math.max(0.1, Math.max(...pesos.map(p => +p.peso)) - Math.min(...pesos.map(p => +p.peso))))}%"></i><small>${x.peso}</small></div>`).join('')}</div>` : ''}${plLista('medida', () => true, (a, b) => String(b.data).localeCompare(String(a.data)))}${plBtnNovo('medida', 'Registrar peso / medidas', JSON.stringify({ data: today() }))}`)}
    ${plSec('🩺 Consultas', plLista('consulta', o => !o.data || o.data >= plAdd(today(), -60)) + plBtnNovo('consulta'))}`;
}
function monthDia(ds, acao) { return `<div class="month-nav"><button class="icon-btn" data-action="${acao}" data-d="-1">‹</button><b>${ds === today() ? 'Hoje' : fmtCurta(ds)}</b><button class="icon-btn" data-action="${acao}" data-d="1" ${ds >= today() ? 'disabled' : ''}>›</button></div>`; }
function humorPicker(ds) { const d = plDia(ds); return `<div class="pl-humor">${HUM.map(([k, e, n]) => `<button class="${String(d.humor) === k ? 'on' : ''}" data-action="pl-dia-set" data-ds="${ds}" data-k="humor" data-v="${k}"><span>${e}</span><small>${n}</small></button>`).join('')}</div>`; }

/* ---------- Saúde feminina ---------- */
function cicloInfo() {
  const ini = plTodos('dia').filter(d => d.menstIni).map(d => d.ds).sort();
  const dur = []; for (let i = 1; i < ini.length; i++) { const x = plDiff(ini[i - 1], ini[i]); if (x >= 18 && x <= 45) dur.push(x); }
  const media = dur.length ? Math.round(dur.slice(-6).reduce((a, b) => a + b, 0) / dur.slice(-6).length) : 28;
  const ult = ini[ini.length - 1] || null;
  const prox = ult ? plAdd(ult, media) : null, dia = ult ? plDiff(ult, today()) + 1 : null;
  const fertil = prox ? [plAdd(prox, -18), plAdd(prox, -12)] : null;
  return { ini, media, ult, prox, dia, fertil, medido: dur.length };
}
function renderPlFeminina() {
  const ds = PL.diaFem || today(), d = plDia(ds), c = cicloInfo();
  const pil = plGet('anticoncep');
  const sel = (k, ops) => `<div class="chips wrap">${ops.map(x => `<button class="chip ${d[k] === x ? 'on' : ''}" data-action="pl-dia-set" data-ds="${ds}" data-k="${k}" data-v="${esc(x)}">${esc(x)}</button>`).join('')}</div>`;
  return `${plSec('🌸 Ciclo', c.ult ? `<div class="pl-grande">Dia ${c.dia}</div><p class="center muted small">do ciclo · média de ${c.media} dias${c.medido ? '' : ' (padrão até ter 2 ciclos registrados)'}</p>
      <div class="casal-linha"><span>Próxima menstruação</span><b>${fmtCurta(c.prox)} (${plDiff(today(), c.prox) >= 0 ? `em ${plDiff(today(), c.prox)} dias` : 'atrasada ' + -plDiff(today(), c.prox) + ' dias'})</b></div>
      <div class="casal-linha"><span>Período fértil estimado</span><b>${fmtCurta(c.fertil[0])} a ${fmtCurta(c.fertil[1])}</b></div>
      <p class="hint info">É só uma estimativa pelo histórico, não serve como método para evitar gravidez.</p>`
      : '<p class="muted small">Marque o primeiro dia da menstruação para o app calcular o ciclo.</p>')}
    ${monthDia(ds, 'pl-fem-dia')}
    ${plSec('Registro do dia', `<label class="check-row"><input type="checkbox" data-input="pl-dia-ck" data-ds="${ds}" data-k="menstIni" ${d.menstIni ? 'checked' : ''}><span>🩸 Menstruação começou neste dia</span></label>
      <div class="field"><span>Fluxo</span>${sel('fluxo', ['Nenhum', 'Leve', 'Médio', 'Intenso'])}</div>
      <div class="field"><span>Cólica</span>${sel('colica', ['Nenhuma', 'Leve', 'Média', 'Forte'])}</div>
      <div class="field"><span>Libido</span>${sel('libido', ['Baixa', 'Normal', 'Alta'])}</div>
      <div class="field"><span>Sintomas</span><div class="chips wrap">${['Inchaço', 'Dor de cabeça', 'Espinhas', 'Seios sensíveis', 'Cansaço', 'Desejo de doce', 'Irritação', 'Enjoo'].map(x => `<button class="chip ${(d.sintF || []).includes(x) ? 'on' : ''}" data-action="pl-dia-tog" data-ds="${ds}" data-k="sintF" data-v="${x}">${x}</button>`).join('')}</div></div>
      <div class="field"><span>Humor</span>${humorPicker(ds)}</div>`)}
    ${plSec('💊 Anticoncepcional', `<label class="check-row"><input type="checkbox" data-input="pl-dia-ck" data-ds="${ds}" data-k="pilula" ${d.pilula ? 'checked' : ''}><span>Tomei neste dia</span></label>
      <label class="field"><span>Lembrete diário</span><input type="time" value="${esc(pil?.hora || '')}" data-input="pl-pilula-hora"></label>`)}
    ${c.ini.length ? plSec('Histórico', c.ini.slice(-8).reverse().map((x, i, a) => `<div class="casal-linha"><span>${fmtCurta(x)}</span><span class="muted">${a[i + 1] ? plDiff(a[i + 1], x) + ' dias de ciclo' : ''}</span></div>`).join('')) : ''}`;
}

/* ---------- Autocuidado, Casa, Trabalho, Espiritual, Hobbies, Datas ---------- */
function cuidadoLinha(o, col) {
  return `<div class="row item"><span class="row-main" data-action="pl-edit" data-col="${col}" data-id="${o.id}"><b>${esc(o.nome)}</b><small>${esc([o.grupo, plProxTxt(o)].filter(Boolean).join(' · '))}</small></span><button class="btn small" data-action="pl-fiz-hoje" data-id="${o.id}">✓ fiz hoje</button></div>`;
}
const porProx = (a, b) => String(plProx(a) || '0').localeCompare(String(plProx(b) || '0'));
function renderPlAutocuidado() {
  const l = plTodos('cuidado').sort(porProx);
  return `${plSec('💆 Cuidados', (l.map(o => cuidadoLinha(o, 'cuidado')).join('') || '<p class="muted small">Cadastre seus cuidados com a frequência, e o app avisa quando estiver na hora de novo.</p>') + plBtnNovo('cuidado'),
      l.length ? '' : '<button class="link" data-action="pl-cuidado-modelo">usar modelo</button>')}
    ${plSec('⭐ Produtos favoritos', plLista('produto') + plBtnNovo('produto'))}`;
}
function renderPlCasa() {
  const est = plTodos('estoque'), acab = est.filter(o => (+o.qtd || 0) < (+o.min || 0));
  return `${plSec('🧹 Faxina diária', `<p class="muted small">Fica em Rotinas, com as caixinhas que zeram todo dia.</p><button class="btn ghost full" data-action="pl-ir" data-k="rotinas">Abrir rotinas</button>`)}
    ${plSec('🔧 Manutenção', plTodos('manutencao').sort(porProx).map(o => cuidadoLinha(o, 'manutencao')).join('') + plBtnNovo('manutencao'))}
    ${plSec(`📦 Estoque${acab.length ? ` <small class="out">${acab.length} acabando</small>` : ''}`, est.sort((a, b) => a.nome.localeCompare(b.nome)).map(o => `<div class="row item"><span class="row-main" data-action="pl-edit" data-col="estoque" data-id="${o.id}"><b>${esc(o.nome)}</b><small>${esc(PL_COLS.estoque.sub(o))}</small></span><button class="icon-btn" data-action="pl-est" data-id="${o.id}" data-k="-1">−</button><button class="icon-btn" data-action="pl-est" data-id="${o.id}" data-k="1">＋</button></div>`).join('') + plBtnNovo('estoque')
      + (acab.length ? `<button class="btn primary full" data-action="pl-est-lista">🛒 Pôr os ${acab.length} que estão acabando na lista de compras</button>` : ''))}
    ${plSec('🛒 Compras', `<button class="btn ghost full" data-action="pl-ir-rota" data-k="compras">Abrir lista de compras do casal</button>`)}`;
}
function planoBiblico() { return plGet('biblia') || { id: 'biblia', m: 'biblia', nome: '', leituras: [], lidas: [] }; }
function renderPlEspiritual() {
  const p = planoBiblico(), feitas = p.lidas.length, total = p.leituras.length;
  const prox = p.leituras.map((t, i) => ({ t, i })).filter(x => !p.lidas.includes(x.i)).slice(0, 5);
  return `${plSec('📜 Plano bíblico', total ? `<b>${esc(p.nome || 'Meu plano')}</b><div class="pl-barra"><i style="width:${Math.round(feitas / total * 100)}%"></i></div><small class="muted">${feitas} de ${total} leituras</small>
      ${prox.map(x => `<div class="row item"><input type="checkbox" data-input="pl-biblia" data-i="${x.i}"><span class="row-main"><b>${esc(x.t)}</b></span></div>`).join('') || '<p>🎉 Plano concluído!</p>'}
      <button class="link" data-action="pl-biblia-editar">editar plano</button>`
      : `<p class="muted small">Monte seu plano: uma leitura por linha.</p><div class="chips wrap">${[['Evangelhos em 30 dias', 'evangelhos'], ['Salmos em 30 dias', 'salmos'], ['Provérbios em 31 dias', 'proverbios']].map(([n, k]) => `<button class="chip" data-action="pl-biblia-modelo" data-k="${k}">${n}</button>`).join('')}</div><button class="btn ghost full" data-action="pl-biblia-editar">Montar meu plano</button>`)}
    ${plSec('✝️ Devocional', plLista('devocional', () => true, (a, b) => String(b.data).localeCompare(String(a.data))) + plBtnNovo('devocional', 'Devocional de hoje', JSON.stringify({ data: today() })))}
    ${plSec('🙏 Oração', plLista('oracao', o => !o.resp) + plBtnNovo('oracao', 'Pedido de oração') + (plTodos('oracao').some(o => o.resp) ? `<h4 class="muted small">Respondidas</h4>${plLista('oracao', o => o.resp)}` : ''))}`;
}
function renderPlHobbies() {
  const st = PL.hobSt || 'Fazendo';
  return `<div class="seg">${['Quero', 'Fazendo', 'Concluído'].map(k => `<button class="${st === k ? 'on' : ''}" data-action="pl-hob-st" data-k="${k}">${k}</button>`).join('')}</div>
    ${plSec('🎨 Livros, filmes, séries, jogos e projetos', plLista('midia', o => (o.status || 'Quero') === st) + plBtnNovo('midia', 'Adicionar', JSON.stringify({ status: st })))}
    ${plSec('🎁 Wishlist', plLista('desejo', o => !o.tenho) + plBtnNovo('desejo'))}`;
}
function renderPlDatas() {
  const l = plTodos('data').sort((a, b) => String(plDataProx(a) || '9').localeCompare(String(plDataProx(b) || '9')));
  const ag = (typeof P !== 'undefined' && P.agenda) ? P.agenda.filter(e => !e._trancado && ['aniversario', 'data'].includes(e.tipo)).slice(0, 20) : [];
  return `${plSec('🎉 Minhas datas', plLista('data', () => true, (a, b) => String(plDataProx(a) || '9').localeCompare(String(plDataProx(b) || '9'))) + plBtnNovo('data'))}
    ${ag.length ? plSec('💑 Do calendário do casal', ag.map(e => `<div class="casal-linha"><span>${esc(e.titulo || e.texto || '')}</span><span class="muted">${typeof proximaData === 'function' && proximaData(e) ? fmtCurta(proximaData(e)) : ''}</span></div>`).join('')) : ''}
    <p class="muted small center">${l.length ? '' : 'Aniversários marcados como "todo ano" aparecem sempre com a contagem regressiva.'}</p>`;
}

/* ---------- Diário e humor ---------- */
const EMOCOES = ['Alegria', 'Gratidão', 'Calma', 'Amor', 'Esperança', 'Cansaço', 'Ansiedade', 'Tristeza', 'Raiva', 'Medo', 'Saudade', 'Orgulho'];
function renderPlDiario() {
  const ds = PL.diaDiario || today(), d = plDia(ds);
  const antigos = plTodos('dia').filter(x => x.texto || x.notaDia).sort((a, b) => b.ds.localeCompare(a.ds)).slice(0, 15);
  return `${monthDia(ds, 'pl-diario-dia')}
    ${plSec('✍️ Como foi o dia', `<textarea class="pl-diario" rows="7" data-input="pl-dia" data-ds="${ds}" data-k="texto" placeholder="Escreva livre…">${esc(d.texto || '')}</textarea>`)}
    ${plSec('Emoções', `<div class="chips wrap">${EMOCOES.map(x => `<button class="chip ${(d.emo || []).includes(x) ? 'on' : ''}" data-action="pl-dia-tog" data-ds="${ds}" data-k="emo" data-v="${x}">${x}</button>`).join('')}</div>`)}
    ${plSec('Nota do dia', `<div class="chips wrap">${[...Array(10)].map((_, i) => `<button class="chip ${+d.notaDia === i + 1 ? 'on' : ''}" data-action="pl-dia-set" data-ds="${ds}" data-k="notaDia" data-v="${i + 1}">${i + 1}</button>`).join('')}</div>`)}
    ${plSec('📷 Fotos', `<div class="pl-fotos">${(d.fotos || []).map((f, i) => `<div><img src="${f}" alt=""><button class="x-inline" data-action="pl-foto-del" data-ds="${ds}" data-i="${i}">×</button></div>`).join('')}</div>
      ${(d.fotos || []).length < 3 ? `<label class="btn ghost full">📷 Adicionar foto<input type="file" accept="image/*" hidden data-input="pl-foto" data-ds="${ds}"></label>` : ''}<small class="muted">Até 3 por dia, guardadas em tamanho reduzido.</small>`)}
    ${antigos.length ? plSec('Dias anteriores', antigos.map(x => `<div class="row" data-action="pl-diario-ir" data-ds="${x.ds}" role="button"><span class="row-main"><b>${fmtCurta(x.ds)} ${humEmoji(x.humor)} ${x.notaDia ? '· nota ' + x.notaDia : ''}</b><small>${esc((x.texto || '').slice(0, 80))}</small></span></div>`).join('')) : ''}`;
}
function renderPlHumor() {
  const m = PL.mesHumor || today().slice(0, 7);
  const [y, mm] = m.split('-').map(Number); const n = new Date(y, mm, 0).getDate(), pri = new Date(y, mm - 1, 1).getDay();
  const dias = [...Array(n)].map((_, i) => `${m}-${String(i + 1).padStart(2, '0')}`);
  const cont = {}; for (const ds of dias) { const h = plGet('dia-' + ds)?.humor; if (h) cont[h] = (cont[h] || 0) + 1; }
  const tot = Object.values(cont).reduce((a, b) => a + b, 0);
  return `${plSec('Hoje', humorPicker(today()))}
    <div class="month-nav"><button class="icon-btn" data-action="pl-humor-mes" data-d="-1">‹</button><b>${MESES[mm - 1]} ${y}</b><button class="icon-btn" data-action="pl-humor-mes" data-d="1">›</button></div>
    ${plSec('Calendário', `<div class="pl-cal">${DSEM.map(x => `<b>${x[0]}</b>`).join('')}${'<span></span>'.repeat(pri)}${dias.map(ds => `<span class="${ds === today() ? 'hoje' : ''}">${humEmoji(plGet('dia-' + ds)?.humor) || `<small>${+ds.slice(8)}</small>`}</span>`).join('')}</div>`)}
    ${plSec('Gráfico do mês', tot ? HUM.map(([k, e, nome]) => `<div class="pl-hbar"><span>${e} ${nome}</span><div><i style="width:${Math.round((cont[k] || 0) / tot * 100)}%"></i></div><small>${cont[k] || 0}</small></div>`).join('') : '<p class="muted small">Sem registros neste mês.</p>')}`;
}

/* ---------- Trabalho: atendimentos (horários fixos ou avulsos) e aviso ao cliente ---------- */
const UNID = [['min', 'minutos'], ['h', 'horas'], ['d', 'dias']];
const MSG_PADRAO = 'Olá, {nome}! Passando para lembrar do horário de {servico}{de} {quando} às {hora}. 😊';
function atendDoDia(ds) {
  const dow = new Date(ds + 'T12:00').getDay();
  return plTodos('atend').filter(a => !(a.canceladas || []).includes(ds) && (a.data ? a.data === ds : (a.dias || []).includes(dow) && (!a.desde || ds >= a.desde) && (!a.ate || ds <= a.ate)))
    .sort((a, b) => String(a.hora || '').localeCompare(String(b.hora || '')));
}
function aulaQuando(a, ds) { return new Date(`${ds}T${a.hora || '08:00'}`).getTime(); }
function aulaAvisoEm(a, ds) { const n = +a.antes || 0; if (!n) return null; const ms = a.unid === 'd' ? n * 864e5 : a.unid === 'h' ? n * 36e5 : n * 6e4; return aulaQuando(a, ds) - ms; }
function avisosPendentes() {
  const agora = Date.now(), l = [];
  for (let i = -1; i <= 31; i++) { const ds = plAdd(today(), i); for (const a of atendDoDia(ds)) { const em = aulaAvisoEm(a, ds); if (em && agora >= em && agora < aulaQuando(a, ds) && !(a.avisos || {})[ds]) l.push({ a, ds }); } }
  return l;
}
function msgAviso(a, ds) {
  const cl = plGet(a.cliente) || {}, dd = plDiff(today(), ds);
  const quando = dd === 0 ? 'hoje' : dd === 1 ? 'amanhã' : `${['no domingo', 'na segunda', 'na terça', 'na quarta', 'na quinta', 'na sexta', 'no sábado'][new Date(ds + 'T12:00').getDay()]} (${fmtCurta(ds).slice(4)})`;
  const nome = (cl.contato || cl.nome || '').split(' ')[0];
  return (a.msg || MSG_PADRAO).replace(/\{nome\}/g, nome).replace(/\{cliente\}/g, cl.nome || '').replace(/\{de\}/g, cl.contato ? ` do(a) ${cl.nome}` : '').replace(/\{servico\}/g, a.servico || 'atendimento').replace(/\{quando\}/g, quando).replace(/\{hora\}/g, a.hora || '').replace(/\{dia\}/g, fmtCurta(ds)).replace(/Olá, !/, 'Olá!');
}
function waLink(tel, txt) { let n = String(tel || '').replace(/\D/g, ''); if (n && n.length <= 11) n = '55' + n; return `https://wa.me/${n}?text=${encodeURIComponent(txt)}`; }
function avisoCard(x) {
  const cl = plGet(x.a.cliente) || {};
  return `<div class="card pl-aviso"><b>📣 Avisar ${esc(cl.contato || cl.nome || 'o cliente')}</b><small class="muted">${esc(x.a.servico || 'Atendimento')}${cl.contato ? ' de ' + esc(cl.nome) : ''} ${plDiff(today(), x.ds) === 0 ? 'hoje' : fmtCurta(x.ds)} às ${esc(x.a.hora || '')}</small>
    <div class="chips wrap">${cl.tel ? `<button class="chip on" data-action="pl-aviso-wpp" data-id="${x.a.id}" data-ds="${x.ds}">💬 Mandar no WhatsApp</button>` : '<span class="muted small">Cadastre o WhatsApp do cliente.</span>'}<button class="chip" data-action="pl-avisado" data-id="${x.a.id}" data-ds="${x.ds}">✓ Já avisei</button></div></div>`;
}
function atendLinha(a, ds) {
  const al = plGet(a.cliente) || {}, av = (a.avisos || {})[ds], pres = (a.presenca || {})[ds];
  return `<div class="row item ${pres === 'f' ? 'done' : ''}"><span class="row-main" data-action="pl-atend-edit" data-id="${a.id}"><b>${esc(a.hora || '')}${a.fim ? '–' + esc(a.fim) : ''} · ${esc(al.nome || 'Cliente')}</b><small>${esc([a.servico, a.local, a.antes ? (av ? '✓ cliente avisado' : `avisar ${a.antes} ${UNID.find(u => u[0] === a.unid)?.[1] || 'min'} antes`) : '', pres === 'p' ? '✓ atendido' : pres === 'f' ? '✗ faltou' : ''].filter(Boolean).join(' · '))}</small></span>
    ${al.tel ? `<button class="chip wpp" data-action="pl-aviso-wpp" data-id="${a.id}" data-ds="${ds}" aria-label="Mandar mensagem no WhatsApp">💬</button>` : ''}
    ${ds <= today() ? `<button class="chip ${pres === 'p' ? 'on' : ''}" data-action="pl-atend-pres" data-id="${a.id}" data-ds="${ds}" data-k="p">✓</button><button class="chip ${pres === 'f' ? 'on' : ''}" data-action="pl-atend-pres" data-id="${a.id}" data-ds="${ds}" data-k="f">falta</button>` : ''}</div>`;
}
function clientesHTML() {
  const l = plTodos('cliente').sort((a, b) => a.nome.localeCompare(b.nome));
  return l.map(c => { const prox = proximoAtend(c.id); return `<div class="row item"><span class="row-main" data-action="pl-edit" data-col="cliente" data-id="${c.id}"><b>${esc(c.nome)}</b><small>${esc([c.contato && 'falar com ' + c.contato, prox ? `próximo: ${prox.a.servico || 'atendimento'} ${fmtCurta(prox.ds)} ${prox.a.hora}` : ''].filter(Boolean).join(' · '))}</small></span>${c.tel ? `<button class="chip wpp" data-action="pl-cli-wpp" data-id="${c.id}">💬 WhatsApp</button>` : ''}</div>`; }).join('') || '<p class="muted small">Nenhum cliente ainda.</p>';
}
function proximoAtend(cid) { for (let i = 0; i <= 60; i++) { const ds = plAdd(today(), i); const a = atendDoDia(ds).find(x => x.cliente === cid && (i > 0 || aulaQuando(x, ds) > Date.now())); if (a) return { a, ds }; } return null; }
function renderPlAtend() {
  const ds = PL.diaAtend || today(), seg = plSeg(ds), av = avisosPendentes();
  const sem = [...Array(7)].map((_, i) => plAdd(seg, i));
  const mes = today().slice(0, 7); let feitos = 0, faltas = 0;
  for (const a of plTodos('atend')) for (const [d, v] of Object.entries(a.presenca || {})) if (d.startsWith(mes)) v === 'p' ? feitos++ : faltas++;
  return `${av.map(avisoCard).join('')}
    ${monthDia(ds, 'pl-atend-dia').replace('disabled', '')}
    ${plSec(`🗓 Atendimentos ${ds === today() ? 'de hoje' : 'do dia'}`, atendDoDia(ds).map(a => atendLinha(a, ds)).join('') || '<p class="muted small">Nenhum atendimento neste dia.</p>')}
    ${plSec('Semana', `<div class="pl-crono">${sem.map(d => `<div class="${d === today() ? 'hoje' : ''}" data-action="pl-atend-ir" data-ds="${d}" role="button"><b>${DSEM[new Date(d + 'T12:00').getDay()]}</b>${atendDoDia(d).map(a => `<span>${esc(a.hora || '')} ${esc((plGet(a.cliente)?.nome || '').split(' ')[0])}</span>`).join('') || '<span class="muted">—</span>'}</div>`).join('')}</div>`)}
    <button class="btn primary full" data-action="pl-atend-edit" data-id="">＋ Novo atendimento / horário</button>
    ${plSec('👥 Clientes', clientesHTML() + plBtnNovo('cliente'), `<small class="muted">${feitos} atendido(s) e ${faltas} falta(s) este mês</small>`)}
    ${plSec('📌 Pendências', plLista('pendencia', o => !o.feito) + plBtnNovo('pendencia'))}`;
}
function atendForm(id, preset = {}) { F = { kind: 'platend', o: id ? { ...plGet(id) } : { m: 'atend', dias: [], hora: '', fim: '', antes: '', unid: 'h', msg: '', servico: plTodos('atend').slice(-1)[0]?.servico || '', ...preset } }; drawAtendForm(); }
function drawAtendForm() {
  const a = F.o, cls = plTodos('cliente').sort((x, y) => x.nome.localeCompare(y.nome)), unica = !!a.unica;
  const servs = [...new Set(plTodos('atend').map(x => x.servico).filter(Boolean))];
  openSheet(`<div class="sheet-head"><button class="icon-btn" data-action="close-sheet">✕</button><h2>${a.id ? 'Atendimento' : 'Novo atendimento'}</h2><span></span></div>
    <div class="field"><span>Cliente</span><div class="chips wrap">${cls.map(x => `<button class="chip ${a.cliente === x.id ? 'on' : ''}" data-action="pl-af-cliente" data-k="${x.id}">${esc(x.nome)}</button>`).join('')}<button class="chip ghost" data-action="pl-af-novocliente">＋ Novo cliente</button></div></div>
    <label class="field"><span>Serviço</span><input value="${esc(a.servico || '')}" maxlength="60" placeholder="ex.: aula de reforço, unha, cílios" data-input="pl-af" data-k="servico"></label>
    ${servs.length ? `<div class="chips wrap">${servs.map(x => `<button class="chip ${a.servico === x ? 'on' : ''}" data-action="pl-af-serv" data-k="${esc(x)}">${esc(x)}</button>`).join('')}</div>` : ''}
    <div class="seg"><button class="${!unica ? 'on' : ''}" data-action="pl-af-tipo" data-k="rep">Toda semana</button><button class="${unica ? 'on' : ''}" data-action="pl-af-tipo" data-k="uma">Só uma vez</button></div>
    ${unica ? `<label class="field"><span>Data</span><input type="date" value="${esc(a.data || '')}" data-input="pl-af" data-k="data"></label>`
      : `<div class="field"><span>Dias da semana</span><div class="chips wrap">${DSEM.map((x, i) => `<button class="chip ${(a.dias || []).includes(i) ? 'on' : ''}" data-action="pl-af-dia" data-k="${i}">${x}</button>`).join('')}</div></div>`}
    <div class="grid2"><label class="field"><span>Começa</span><input type="time" value="${esc(a.hora || '')}" data-input="pl-af" data-k="hora"></label><label class="field"><span>Termina</span><input type="time" value="${esc(a.fim || '')}" data-input="pl-af" data-k="fim"></label></div>
    <label class="field"><span>Local (opcional)</span><input value="${esc(a.local || '')}" maxlength="60" data-input="pl-af" data-k="local"></label>
    <h3 class="section">📣 Avisar o cliente antes</h3>
    <div class="grid2"><label class="field"><span>Com quanto de antecedência</span><input inputmode="numeric" value="${esc(a.antes || '')}" placeholder="vazio = não avisar" data-input="pl-af" data-k="antes"></label>
      <div class="field"><span>&nbsp;</span><div class="chips wrap">${UNID.map(([k, n]) => `<button class="chip ${a.unid === k ? 'on' : ''}" data-action="pl-af-unid" data-k="${k}">${n}</button>`).join('')}</div></div></div>
    <div class="chips wrap"><span class="muted small">Rápido:</span>${[[30, 'min', '30 min'], [2, 'h', '2 h'], [1, 'd', '1 dia']].map(([n, u, l]) => `<button class="chip" data-action="pl-af-rapido" data-n="${n}" data-u="${u}">${l}</button>`).join('')}</div>
    <label class="field"><span>Mensagem</span><textarea rows="3" data-input="pl-af" data-k="msg" placeholder="${esc(MSG_PADRAO)}">${esc(a.msg || '')}</textarea></label>
    <p class="muted small">Na hora certa o app avisa você e mostra o botão "Mandar no WhatsApp" com a mensagem pronta. Dá para usar {nome}, {servico}, {quando} (hoje/amanhã) e {hora}.</p>
    <div class="sheet-actions">${a.id ? '<button class="btn ghost danger" data-action="pl-af-del">Apagar</button>' : ''}<button class="btn primary grow" data-action="pl-af-salvar">Salvar</button></div>`);
}

/* ---------- Agenda (usa o calendário do casal + coisas pessoais) ---------- */
function eventosDoDia(ds) {
  const l = [];
  if (typeof itensDoDia === 'function' && typeof P !== 'undefined' && P.agenda) for (const e of itensDoDia(ds)) l.push({ hora: e.hora || '', t: e.titulo || e.texto || '', ic: '💑', feito: typeof feitoEm === 'function' && feitoEm(e, ds) });
  for (const t of plTodos('tarefa')) if (t.data === ds && !t.feita) l.push({ hora: t.hora || '', t: t.texto, ic: '✅' });
  for (const a of atendDoDia(ds)) l.push({ hora: a.hora || '', t: `${a.servico || 'Atendimento'}: ${plGet(a.cliente)?.nome || ''}`, ic: '💼' });
  for (const c of plTodos('consulta')) if (c.data === ds) l.push({ hora: c.hora || '', t: c.quem, ic: '🩺' });
  for (const t of treinosDoDia(ds)) l.push({ hora: '', t: t.nome, ic: '🏋️', feito: treinoProg(t, ds) >= 1 });
  for (const p of plTodos('prova')) if (p.data === ds && !p.feito) l.push({ hora: '', t: `${p.tipo || 'Prova'}: ${p.titulo}`, ic: '📚' });
  for (const d of plTodos('data')) if (plDataProx(d) === ds) l.push({ hora: '', t: d.nome, ic: '🎉' });
  return l.sort((a, b) => (a.hora || '99').localeCompare(b.hora || '99'));
}
function renderPlAgenda() {
  const modo = PL.agModo || 'semana', base = PL.agData || today();
  const lista = ds => { const l = eventosDoDia(ds); return l.map(e => `<div class="pl-ev ${e.feito ? 'done' : ''}"><span>${e.ic}</span><b>${esc(e.hora)}</b><span>${esc(e.t)}</span></div>`).join(''); };
  let corpo = '';
  if (modo === 'dia') corpo = plSec(fmtCurta(base), lista(base) || '<p class="muted small">Nada marcado.</p>');
  else if (modo === 'semana') corpo = [...Array(7)].map((_, i) => plAdd(plSeg(base), i)).map(ds => `<div class="pl-dia-ag ${ds === today() ? 'hoje' : ''}"><b>${fmtCurta(ds)}</b>${lista(ds) || '<small class="muted">—</small>'}</div>`).join('');
  else if (modo === 'mes') { const m = base.slice(0, 7), [y, mm] = m.split('-').map(Number), n = new Date(y, mm, 0).getDate(), pri = new Date(y, mm - 1, 1).getDay();
    corpo = `<div class="pl-cal">${DSEM.map(x => `<b>${x[0]}</b>`).join('')}${'<span></span>'.repeat(pri)}${[...Array(n)].map((_, i) => { const ds = `${m}-${String(i + 1).padStart(2, '0')}`, q = eventosDoDia(ds).length; return `<span class="${ds === today() ? 'hoje' : ''}" data-action="pl-ag-dia" data-ds="${ds}" role="button"><small>${i + 1}</small>${q ? `<i class="dot">${q}</i>` : ''}</span>`; }).join('')}</div>`; }
  else { const y = base.slice(0, 4); corpo = `<div class="pl-ano">${MESES.map((nm, i) => { const m = `${y}-${String(i + 1).padStart(2, '0')}`, n = new Date(+y, i + 1, 0).getDate(); let q = 0; for (let d = 1; d <= n; d++) q += eventosDoDia(`${m}-${String(d).padStart(2, '0')}`).length; return `<button data-action="pl-ag-mes" data-k="${m}-01">${nm.slice(0, 3)}<small>${q || ''}</small></button>`; }).join('')}</div>`; }
  const passo = { dia: 1, semana: 7, mes: 30, ano: 365 }[modo];
  return `<div class="seg">${[['dia', 'Dia'], ['semana', 'Semana'], ['mes', 'Mês'], ['ano', 'Ano']].map(([k, n]) => `<button class="${modo === k ? 'on' : ''}" data-action="pl-ag-modo" data-k="${k}">${n}</button>`).join('')}</div>
    <div class="month-nav"><button class="icon-btn" data-action="pl-ag-nav" data-d="-${passo}">‹</button><b>${modo === 'ano' ? base.slice(0, 4) : modo === 'mes' ? MESES[+base.slice(5, 7) - 1] + ' ' + base.slice(0, 4) : modo === 'semana' ? 'Semana de ' + fmtCurta(plSeg(base)) : fmtCurta(base)}</b><button class="icon-btn" data-action="pl-ag-nav" data-d="${passo}">›</button></div>
    ${corpo}
    <div class="chips wrap"><button class="chip" data-action="pl-ir-rota" data-k="cal">💑 Calendário do casal</button><button class="chip" data-action="pl-tarefa-nova-data" data-ds="${base}">＋ Tarefa neste dia</button><button class="chip" data-action="pl-atend-novo-data" data-ds="${base}">＋ Atendimento</button></div>`;
}

/* ---------- Clima (Open-Meteo, grátis, sem chave) ---------- */
async function plClima(forcar) {
  const c = (() => { try { return JSON.parse(setting('pl-clima') || 'null'); } catch { return null; } })();
  if (c && !forcar && Date.now() - c.em < 3600e3) return c;
  let pos = (() => { try { return JSON.parse(setting('pl-pos') || 'null'); } catch { return null; } })();
  if (!pos) {
    if (!navigator.geolocation) return c;
    pos = await new Promise(res => navigator.geolocation.getCurrentPosition(p => res({ lat: +p.coords.latitude.toFixed(2), lon: +p.coords.longitude.toFixed(2) }), () => res(null), { timeout: 10000, maximumAge: 36e5 }));
    if (!pos) return c; setting('pl-pos', JSON.stringify(pos));
  }
  try {
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${pos.lat}&longitude=${pos.lon}&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=1`);
    const j = await r.json();
    const n = { em: Date.now(), t: Math.round(j.current.temperature_2m), cod: j.current.weather_code, max: Math.round(j.daily.temperature_2m_max[0]), min: Math.round(j.daily.temperature_2m_min[0]), chuva: j.daily.precipitation_probability_max[0] };
    setting('pl-clima', JSON.stringify(n)); return n;
  } catch { return c; }
}
const climaIcone = c => c == null ? '🌡' : c === 0 ? '☀️' : c <= 2 ? '🌤' : c === 3 ? '☁️' : c <= 48 ? '🌫' : c <= 67 ? '🌧' : c <= 77 ? '❄️' : c <= 82 ? '🌦' : '⛈';

/* ---------- Dashboard ---------- */
function progressoDia(ds = today()) {
  const t = plTodos('tarefa').filter(x => x.data === ds || (x.feita && x.feitaEm === ds));
  const h = plTodos('habito').filter(x => habitoHoje(x, ds));
  const rots = ROT_MOMENTOS.map(([k]) => rotinaDe(k)).filter(r => r.itens.length);
  let tot = t.length + h.length + rots.reduce((s, r) => s + r.itens.length, 0) + 1;
  let ok = t.filter(x => x.feita).length + h.filter(x => habitoFeito(x, ds)).length + rots.reduce((s, r) => s + ((r.feitos || {})[ds] || []).length, 0) + (aguaMlDia(plDia(ds)) >= aguaCfg().meta ? 1 : 0);
  return { ok, tot, p: tot ? ok / tot : 0 };
}
function renderPlHoje() {
  const ds = today(), d = plDia(ds), cfg = plCfg(), pr = progressoDia(ds);
  const cl = (() => { try { return JSON.parse(setting('pl-clima') || 'null'); } catch { return null; } })();
  if (!cl || Date.now() - cl.em > 3600e3) plClima().then(n => { if (n && (!cl || n.em !== cl.em) && curView() === 'planner') rerender(); });
  const evHoje = eventosDoDia(ds);
  const prox = []; for (let i = 1; i <= 14 && prox.length < 5; i++) { const x = plAdd(ds, i); for (const e of eventosDoDia(x)) if (prox.length < 5) prox.push({ ...e, ds: x }); }
  const habs = plTodos('habito').filter(h => habitoHoje(h) && !habitoFeito(h));
  const hora = new Date().getHours(), sauda = hora < 12 ? 'Bom dia' : hora < 18 ? 'Boa tarde' : 'Boa noite';
  const dt = new Date();
  return `<div class="pl-topo"><div><small class="muted">${sauda}${typeof nomeDe === 'function' ? ', ' + esc(nomeDe(SESSION.user)) : ''}</small><h2>${DSEM[dt.getDay()]}, ${dt.getDate()} de ${MESES[dt.getMonth()].toLowerCase()}</h2></div>
      <button class="pl-clima" data-action="pl-clima">${cl ? `<span>${climaIcone(cl.cod)}</span><b>${cl.t}°</b><small>${cl.min}°/${cl.max}° · ☔ ${cl.chuva ?? 0}%</small>` : '<span>🌡</span><small>ver clima</small>'}</button></div>
    ${avisosPendentes().map(avisoCard).join('')}
    <div class="card pl-prog"><div class="casal-linha"><b>Progresso do dia</b><b>${Math.round(pr.p * 100)}%</b></div><div class="pl-barra grossa"><i style="width:${Math.round(pr.p * 100)}%"></i></div><small class="muted">${pr.ok} de ${pr.tot} coisas feitas hoje</small></div>
    ${plSec('📅 Hoje', evHoje.map(e => `<div class="pl-ev ${e.feito ? 'done' : ''}"><span>${e.ic}</span><b>${esc(e.hora)}</b><span>${esc(e.t)}</span></div>`).join('') || '<p class="muted small">Nada marcado para hoje.</p>', '<button class="link" data-action="pl-ir" data-k="agenda">agenda</button>')}
    ${prox.length ? plSec('⏭ Próximos compromissos', prox.map(e => `<div class="pl-ev"><span>${e.ic}</span><b>${fmtCurta(e.ds)}</b><span>${esc(e.t)}</span></div>`).join('')) : ''}
    ${plSec(`🌱 Hábitos pendentes${habs.length ? ` <small class="muted">${habs.length}</small>` : ''}`, habs.map(h => habitoLinha(h)).join('') || '<p class="muted small">Tudo feito por hoje 🎉</p>', '<button class="link" data-action="pl-ir" data-k="habitos">todos</button>')}
    <div class="grid2">
      <div class="card pl-mini" data-action="pl-ir" data-k="estudos" role="button"><small class="muted">📚 Estudado hoje</small><b>${fmtMin(estudoHoje())}</b>${PL.estudoIni ? '<small class="in">● estudando</small>' : ''}</div>
      <div class="card pl-mini"><small class="muted">💧 Água</small><b>${mlTxt(aguaMlDia(d))}</b><small class="muted">de ${mlTxt(aguaCfg().meta)} · ${+d.agua || 0}/${aguaCfg().copos} copos</small><div class="chips"><button class="chip" data-action="pl-agua-mais" data-k="-1">−</button><button class="chip on" data-action="pl-agua-mais" data-k="1">＋ copo</button></div></div>
    </div>
    ${plSec('😊 Humor do dia', humorPicker(ds))}
    ${plSec('✅ Tarefas de hoje', plTodos('tarefa').filter(t => tarefaNa(t, 'hoje')).sort((a, b) => (b.prio || 0) - (a.prio || 0)).map(tarefaLinha).join('') || '<p class="muted small">Nenhuma tarefa para hoje.</p>', '<button class="link" data-action="pl-ir" data-k="tarefas">todas</button>')}`;
}

/* ---------- Estatísticas ---------- */
function renderPlStats() {
  const n = PL.statDias || 30, dias = [...Array(n)].map((_, i) => plAdd(today(), i - n + 1));
  const media = arr => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
  const tar = plTodos('tarefa').filter(t => t.feita && t.feitaEm && dias.includes(t.feitaEm));
  const produtivos = dias.filter(ds => tar.some(t => t.feitaEm === ds) || progressoDia(ds).p >= 0.5).length;
  const habs = plTodos('habito'); let hp = 0, hf = 0; for (const h of habs) for (const ds of dias) if (habitoHoje(h, ds)) { hp++; if (habitoFeito(h, ds)) hf++; }
  const dd = dias.map(ds => plGet('dia-' + ds)).filter(Boolean);
  const est = dias.reduce((s, ds) => s + estudoHoje(ds), 0);
  const treinosFeitos = dias.reduce((s2, ds) => s2 + plTodos('treino').filter(t => ((t.feitos || {})[ds] || []).length).length, 0);
  const sono = dd.map(x => parseFloat(String(x.sono || '').replace(',', '.'))).filter(x => x > 0);
  const agua = dd.map(x => aguaMlDia(x)).filter(x => x > 0);
  const hum = dd.map(x => +x.humor || 0).filter(x => x > 0);
  const metas = plTodos('objetivo').filter(o => objProg(o) >= 1).length;
  const seqs = habs.map(h => [h, sequencia(h)]).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const box = (ic, t, v, s = '') => `<div class="card pl-mini"><small class="muted">${ic} ${t}</small><b>${v}</b>${s ? `<small class="muted">${s}</small>` : ''}</div>`;
  const barras = dias.slice(-14).map(ds => { const p = progressoDia(ds).p; return `<div><i style="height:${Math.max(4, Math.round(p * 100))}%"></i><small>${+ds.slice(8)}</small></div>`; }).join('');
  return `<div class="seg">${[[7, '7 dias'], [30, '30 dias'], [90, '90 dias']].map(([k, l]) => `<button class="${n === k ? 'on' : ''}" data-action="pl-stat-dias" data-k="${k}">${l}</button>`).join('')}</div>
    ${plSec('Progresso por dia (últimos 14)', `<div class="pl-spark">${barras}</div>`)}
    <div class="grid2">
      ${box('📆', 'Dias produtivos', `${produtivos}/${n}`)}${box('🌱', 'Hábitos cumpridos', hp ? Math.round(hf / hp * 100) + '%' : '—', `${hf} de ${hp}`)}
      ${box('📚', 'Horas estudadas', fmtMin(est))}${box('🏋️', 'Treinos feitos', treinosFeitos)}
      ${box('😴', 'Sono médio', sono.length ? media(sono).toFixed(1).replace('.', ',') + ' h' : '—')}${box('💧', 'Água média', agua.length ? mlTxt(media(agua)) : '—')}
      ${box('😊', 'Humor médio', hum.length ? humEmoji(Math.round(media(hum))) + ' ' + media(hum).toFixed(1).replace('.', ',') : '—')}${box('🎯', 'Metas concluídas', metas)}
      ${box('✅', 'Tarefas feitas', tar.length)}
    </div>
    ${seqs.length ? plSec('🔥 Sequências', seqs.map(([h, s]) => `<div class="casal-linha"><span>${esc((h.icone || '🌱') + ' ' + h.nome)}</span><b>${s} dia(s) · recorde ${melhorSeq(h)}</b></div>`).join('')) : ''}`;
}

/* ---------- Pesquisa global, etiquetas e linha do tempo ---------- */
function plTextoDe(o) {
  if (o.m === 'tarefa') return [o.texto, ...(o.check || []).map(c => c.t)].join(' ');
  if (o.m === 'dia') return [o.texto, o.sintomas, ...(o.emo || [])].join(' ');
  if (o.m === 'habito' || o.m === 'objetivo') return [o.nome, ...(o.etapas || []).map(e => e.t)].join(' ');
  return Object.entries(o).filter(([k, v]) => typeof v === 'string' && !['id', 'm', 'cor'].includes(k) && !v.startsWith('data:')).map(([, v]) => v).join(' ');
}
function plAbrir(o) {
  if (o.m === 'tarefa') return `data-action="pl-tarefa-edit" data-id="${o.id}"`;
  if (o.m === 'habito') return `data-action="pl-habito-edit" data-id="${o.id}"`;
  if (o.m === 'objetivo') return `data-action="pl-obj-edit" data-id="${o.id}"`;
  if (o.m === 'dia') return `data-action="pl-diario-ir" data-ds="${o.ds}"`;
  if (PL_COLS[o.m]) return `data-action="pl-edit" data-col="${o.m}" data-id="${o.id}"`;
  return '';
}
const PL_NOMES = { treino: '🏋️ Treino', atend: '💼 Atendimento', tarefa: '✅ Tarefa', habito: '🌱 Hábito', objetivo: '🎯 Objetivo', dia: '📔 Diário', ...Object.fromEntries(Object.entries(PL_COLS).map(([k, v]) => [k, v.nome])) };
function plBuscaHTML() {
  const q = (PL.busca || '').trim().toLowerCase(); if (!q) return '';
  const l = Object.values(plDados().itens).filter(o => !['cfg', 'rotina', 'biblia', 'anticoncep'].includes(o.m)).filter(o => plTextoDe(o).toLowerCase().includes(q)).slice(0, 60);
  return l.map(o => `<div class="row" ${plAbrir(o)} role="button"><span class="row-main"><b>${esc(plTextoDe(o).slice(0, 80))}</b><small>${esc(PL_NOMES[o.m] || o.m)}${o.ds ? ' · ' + fmtCurta(o.ds) : o.data ? ' · ' + fmtCurta(o.data) : ''}</small></span></div>`).join('') || '<p class="muted small">Nada encontrado.</p>';
}
function renderPlBusca() {
  const todas = {}; for (const o of Object.values(plDados().itens)) for (const t of tags(plTextoDe(o))) todas[t] = (todas[t] || 0) + 1;
  return `<label class="field"><input id="pl-busca" data-input="pl-busca" placeholder="Procurar em tarefas, diário, anotações…" value="${esc(PL.busca || '')}" autocomplete="off"></label>
    ${Object.keys(todas).length ? `<div class="chips wrap"><span class="muted small">Etiquetas:</span>${Object.entries(todas).sort((a, b) => b[1] - a[1]).map(([t, q]) => `<button class="chip ${PL.busca === t ? 'on' : ''}" data-action="pl-tag" data-k="${esc(t)}">${esc(t)} <small>${q}</small></button>`).join('')}</div>` : '<p class="muted small">Dica: escreva #etiqueta no texto de uma tarefa ou anotação para filtrar depois.</p>'}
    <div id="pl-busca-res">${plBuscaHTML()}</div>`;
}
function renderPlLinha() {
  const ds = PL.diaLinha || today(), ini = new Date(ds + 'T00:00').getTime(), fim = ini + 864e5;
  const l = Object.values(plDados().itens).filter(o => o.u >= ini && o.u < fim && !['cfg'].includes(o.m)).sort((a, b) => b.u - a.u);
  return `${monthDia(ds, 'pl-linha-dia')}
    ${l.map(o => `<div class="pl-ev"><span>${(PL_NOMES[o.m] || '•').split(' ')[0]}</span><b>${new Date(o.u).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</b><span ${plAbrir(o)}>${esc((o.m === 'rotina' ? 'Rotina ' + (ROT_MOMENTOS.find(r => r[0] === o.k)?.[1] || '') : plTextoDe(o)).slice(0, 70) || PL_NOMES[o.m] || o.m)}</span></div>`).join('') || emptyState('Nada registrado neste dia.')}
    <p class="muted small center">Mostra a última alteração de cada coisa no dia.</p>`;
}

/* ---------- Personalização ---------- */
const PL_CORES = [['', 'Padrão do tema'], ['#00e5a0', 'Verde'], ['#ff6fae', 'Rosa'], ['#7c8cff', 'Azul'], ['#ffb347', 'Laranja'], ['#b388ff', 'Lilás'], ['#4dd0e1', 'Água']];
function renderPlConfig() {
  const c = plCfg(), vis = plModsVisiveis().map(m => m[0]);
  const ordem = Array.isArray(c.modulos) ? [...c.modulos, ...PL_MODS.map(m => m[0]).filter(k => !c.modulos.includes(k))] : PL_MODS.map(m => m[0]);
  return `${plSec('🎨 Cor do Planner', `<div class="chips wrap">${PL_CORES.map(([v, n]) => `<button class="chip ${c.cor === v ? 'on' : ''}" data-action="pl-cfg" data-k="cor" data-v="${v}">${v ? `<i class="pl-cor" style="background:${v}"></i>` : ''}${n}</button>`).join('')}</div>`)}
    ${plSec('🔠 Tamanho da letra', `<div class="chips wrap">${[[0.92, 'Menor'], [1, 'Normal'], [1.1, 'Maior']].map(([v, n]) => `<button class="chip ${+c.fonte === v ? 'on' : ''}" data-action="pl-cfg" data-k="fonte" data-v="${v}">${n}</button>`).join('')}</div>`)}
    ${(() => { const a = aguaCfg(); return plSec('💧 Meta de água', `<div class="grid2"><label class="field"><span>Meta por dia</span><input inputmode="decimal" value="${a.meta >= 1000 ? String(a.meta / 1000).replace('.', ',') + ' L' : a.meta + ' ml'}" placeholder="ex.: 2,5 L ou 2500 ml" data-input="pl-agua-meta"></label>
      <label class="field"><span>Tamanho do seu copo</span><input inputmode="numeric" value="${a.copo} ml" placeholder="ex.: 300 ml" data-input="pl-agua-copo"></label></div>
      <div class="chips wrap"><span class="muted small">Meta:</span>${[1500, 2000, 2500, 3000, 3500].map(v => `<button class="chip ${a.meta === v ? 'on' : ''}" data-action="pl-cfg" data-k="aguaMl" data-v="${v}">${mlTxt(v)}</button>`).join('')}</div>
      <div class="chips wrap"><span class="muted small">Copo:</span>${[200, 250, 300, 350, 500].map(v => `<button class="chip ${a.copo === v ? 'on' : ''}" data-action="pl-cfg" data-k="copoMl" data-v="${v}">${v} ml</button>`).join('')}</div>
      <p class="hint info">${mlTxt(a.meta)} por dia = <b>${a.copos} copos de ${a.copo} ml</b>.</p>`); })()}
    ${plSec('🧩 Módulos (mostrar e ordem)', ordem.map((k, i) => { const m = PL_MODS.find(x => x[0] === k); if (!m || k === 'config') return ''; return `<div class="row item"><input type="checkbox" data-input="pl-mod-vis" data-k="${k}" ${vis.includes(k) ? 'checked' : ''}><span class="row-main"><b>${m[1]} ${m[2]}</b></span><button class="icon-btn" data-action="pl-mod-mover" data-k="${k}" data-d="-1" ${i === 0 ? 'disabled' : ''}>↑</button><button class="icon-btn" data-action="pl-mod-mover" data-k="${k}" data-d="1">↓</button></div>`; }).join(''))}
    <p class="muted small">Seu Planner é só seu: fica neste aparelho e na sua cópia de segurança no Drive. ${OUTRO_NOME()} não vê nada daqui.</p>`;
}
const OUTRO_NOME = () => CFG.owner === 'Henrique' ? 'Paula' : 'Henrique';

/* ---------- Tela principal ---------- */
const PL_RENDER = { hoje: renderPlHoje, academia: renderPlAcademia, tarefas: renderPlTarefas, habitos: renderPlHabitos, rotinas: renderPlRotinas, agenda: renderPlAgenda, objetivos: renderPlObjetivos, estudos: renderPlEstudos, trabalho: renderPlAtend, casa: renderPlCasa, saude: renderPlSaude, autocuidado: renderPlAutocuidado, feminina: renderPlFeminina, espiritual: renderPlEspiritual, diario: renderPlDiario, humor: renderPlHumor, hobbies: renderPlHobbies, datas: renderPlDatas, stats: renderPlStats, busca: renderPlBusca, linha: renderPlLinha, config: renderPlConfig };
function renderPlanner() {
  const sub = PL_RENDER[plSub()] ? plSub() : 'hoje', mods = plModsVisiveis(), c = plCfg();
  const m = PL_MODS.find(x => x[0] === sub);
  return `<div class="planner" style="${c.cor ? `--pl:${c.cor};` : ''}font-size:${+c.fonte || 1}em">
    <div class="pl-head"><h2 class="title">${m[1]} ${m[2]}</h2><button class="icon-btn" data-action="pl-ir" data-k="busca" aria-label="Pesquisar">🔎</button></div>
    <nav class="pl-mods scroll-x">${mods.map(([k, ic, n]) => `<button class="${k === sub ? 'on' : ''}" data-action="pl-ir" data-k="${k}"><span>${ic}</span><small>${n}</small></button>`).join('')}</nav>
    ${PL_RENDER[sub]()}
  </div>`;
}
VIEWS.planner = renderPlanner;

/* ---------- Lembretes (hábitos, tarefas com hora, anticoncepcional, cuidados atrasados) ---------- */
function plLembretes() {
  if (!SESSION.user) return;
  const ds = today(), agora = new Date(), hm = `${String(agora.getHours()).padStart(2, '0')}:${String(agora.getMinutes()).padStart(2, '0')}`;
  let av; try { av = JSON.parse(setting('pl-avisados') || '{}'); } catch { av = {}; }
  if (av._d !== ds) av = { _d: ds };
  const dispara = (k, t, txt) => { if (av[k]) return; av[k] = 1; if (typeof avisar === 'function') avisar(t, txt); };
  for (const h of plTodos('habito')) if (h.hora && h.hora <= hm && habitoHoje(h) && !habitoFeito(h)) dispara('h' + h.id, `${h.icone || '🌱'} ${h.nome}`, 'Hora do seu hábito');
  for (const t of plTodos('tarefa')) if (t.hora && t.data === ds && !t.feita && t.hora <= hm) dispara('t' + t.id, '✅ ' + t.texto, 'Tarefa de agora');
  for (const x of avisosPendentes()) { const cl = plGet(x.a.cliente) || {}; dispara('av' + x.a.id + x.ds, `📣 Avisar ${cl.contato || cl.nome || 'o cliente'}`, `${x.a.servico || 'Atendimento'} ${plDiff(ds, x.ds) === 0 ? 'hoje' : fmtCurta(x.ds)} às ${x.a.hora}`); }
  const pil = plGet('anticoncep'); if (pil?.hora && pil.hora <= hm && !plDia(ds).pilula) dispara('pil', '💊 Anticoncepcional', 'Hora de tomar');
  if (hm >= '09:00') { const atras = [...plTodos('cuidado'), ...plTodos('manutencao')].filter(o => plProx(o) && plProx(o) <= ds); if (atras.length) dispara('cuid', '💇 Na hora de novo', atras.slice(0, 3).map(o => o.nome).join(', ')); }
  setting('pl-avisados', JSON.stringify(av));
}
setInterval(plLembretes, 60000);

/* ---------- Ações ---------- */
const _portalActionPl = portalAction;
portalAction = async function (a, d) {
  if (F?.kind === 'ag' && typeof agDesenhar === 'function') {
    if (a === 'ag-nth') { F.nth = +d.k; agDesenhar(); return true; }
    if (a === 'f-chip' && d.g === 'repete') { F.repete = d.k; if (d.k === 'mensalDia' && !F.nth && okDate(F.data)) F.nth = nthPadrao(F.data); agDesenhar(); return true; }
  }
  if (!a.startsWith('pl-')) return _portalActionPl(a, d);
  const rr = () => rerender();
  switch (a) {
    case 'pl-ir': plIr(d.k === 'hoje' ? '' : d.k); return true;
    case 'pl-ir-rota': closeSheet(); location.hash = '#' + d.k; return true;
    case 'pl-novo': { let pre = {}; try { pre = d.preset ? JSON.parse(d.preset) : {}; } catch {} plForm(d.col, null, pre); return true; }
    case 'pl-edit': plForm(d.col, d.id); return true;
    case 'pl-fsel': F.o[d.k] = d.v; plFormRedraw(); return true;
    case 'pl-fdia': { const v = +d.v, l = new Set(F.o[d.k] || []); l.has(v) ? l.delete(v) : l.add(v); F.o[d.k] = [...l].sort(); plFormRedraw(); return true; }
    case 'pl-salvar': { const def = PL_COLS[F.col], k0 = def.campos[0][0]; if (!String(F.o[k0] ?? '').trim() && def.campos[0][2] !== 'data') { toast('Preencha: ' + def.campos[0][1]); return true; } plSet({ ...F.o, m: F.col }); closeSheet(); rr(); toast('Salvo ✓'); return true; }
    case 'pl-apagar': if (confirm('Apagar?')) { plDel(F.o.id); closeSheet(); rr(); } return true;
    // tarefas
    case 'pl-aba-tarefa': PL.abaTarefa = d.k; PL.projFiltro = ''; rr(); return true;
    case 'pl-proj': PL.projFiltro = PL.projFiltro === d.id ? '' : d.id; rr(); return true;
    case 'pl-tarefa-add': { const el = $('#pl-tarefa-nova'), t = (el?.value || '').trim(); if (!t) return true; const aba = PL.abaTarefa || 'hoje', h = today();
      plSet({ m: 'tarefa', texto: t.slice(0, 200), prio: 0, check: [], proj: PL.projFiltro || '', data: aba === 'hoje' ? h : aba === 'amanha' ? plAdd(h, 1) : aba === 'semana' ? plAdd(h, 2) : '', algum: aba === 'algum', ord: Date.now() });
      el.value = ''; rr(); setTimeout(() => $('#pl-tarefa-nova')?.focus(), 50); return true; }
    case 'pl-tarefa-nova-data': tarefaForm(null, { data: d.ds }); return true;
    case 'pl-tarefa-edit': tarefaForm(d.id); return true;
    case 'pl-tf-quando': { const h = today(); F.o.algum = d.k === 'algum'; F.o.data = d.k === 'hoje' ? h : d.k === 'amanha' ? plAdd(h, 1) : d.k === 'data' ? (F.o.data || plAdd(h, 2)) : ''; drawTarefaForm(); return true; }
    case 'pl-tf-prio': F.o.prio = +d.k; drawTarefaForm(); return true;
    case 'pl-tf-proj': F.o.proj = d.k; drawTarefaForm(); return true;
    case 'pl-tf-ckadd': { const v = ($('#pl-ck-novo')?.value || '').trim(); if (v) { F.o.check = [...(F.o.check || []), { t: v.slice(0, 120), ok: false }]; drawTarefaForm(); setTimeout(() => $('#pl-ck-novo')?.focus(), 50); } return true; }
    case 'pl-tf-ckdel': F.o.check.splice(+d.i, 1); drawTarefaForm(); return true;
    case 'pl-tf-salvar': if (!F.o.texto.trim()) { toast('Escreva a tarefa.'); return true; } plSet({ ...F.o }); closeSheet(); rr(); return true;
    case 'pl-tf-del': if (confirm('Apagar a tarefa?')) { plDel(F.o.id); closeSheet(); rr(); } return true;
    // hábitos
    case 'pl-habito-edit': habitoForm(d.id || null); return true;
    case 'pl-habito-modelo': plSet({ m: 'habito', nome: d.n, icone: d.i, semana: [], dias: {}, ord: Date.now() }); rr(); toast('Hábito criado ✓'); return true;
    case 'pl-hf-ico': F.o.icone = d.k; habitoForm2(); return true;
    case 'pl-hf-dia': { const v = +d.k, l = new Set(F.o.semana || []); l.has(v) ? l.delete(v) : l.add(v); F.o.semana = [...l].sort(); habitoForm2(); return true; }
    case 'pl-hf-salvar': if (!F.o.nome.trim()) { toast('Dê um nome.'); return true; } plSet({ ...F.o, ord: F.o.ord || Date.now() }); closeSheet(); rr(); return true;
    case 'pl-hf-del': if (confirm('Apagar o hábito e o histórico dele?')) { plDel(F.o.id); closeSheet(); rr(); } return true;
    // rotinas
    case 'pl-rot-editar': PL.editRot = PL.editRot === d.k ? null : d.k; rr(); return true;
    case 'pl-rot-add': { const el = $('#pl-rot-novo-' + d.k), v = (el?.value || '').trim(); if (!v) return true; const r = rotinaDe(d.k); plSet({ ...r, itens: [...r.itens, v.slice(0, 80)] }); rr(); setTimeout(() => $('#pl-rot-novo-' + d.k)?.focus(), 50); return true; }
    case 'pl-rot-del': { const r = rotinaDe(d.k); const it = [...r.itens]; it.splice(+d.i, 1); plSet({ ...r, itens: it, feitos: {} }); rr(); return true; }
    case 'pl-rot-modelo': { const r = rotinaDe(d.k); plSet({ ...r, itens: [...ROT_MODELOS[d.k]] }); rr(); return true; }
    // objetivos
    case 'pl-obj-per': PL.objPer = d.k; rr(); return true;
    case 'pl-obj-edit': objForm(d.id || null); return true;
    case 'pl-of-per': F.o.per = d.k; drawObjForm(); return true;
    case 'pl-of-etadd': { const v = ($('#pl-et-novo')?.value || '').trim(); if (v) { F.o.etapas = [...(F.o.etapas || []), { t: v.slice(0, 120), ok: false }]; drawObjForm(); setTimeout(() => $('#pl-et-novo')?.focus(), 50); } return true; }
    case 'pl-of-etdel': F.o.etapas.splice(+d.i, 1); drawObjForm(); return true;
    case 'pl-of-salvar': if (!F.o.nome.trim()) { toast('Escreva o objetivo.'); return true; } const ob = plSet({ ...F.o }); closeSheet(); rr(); if (objProg(ob) >= 1) toast('🏆 Objetivo concluído!'); return true;
    case 'pl-of-del': if (confirm('Apagar o objetivo?')) { plDel(F.o.id); closeSheet(); rr(); } return true;
    // estudos
    case 'pl-estudo-mat': PL.estudoMat = d.id; rr(); return true;
    case 'pl-estudo-ini': PL.estudoIni = Date.now(); setting('pl-estudo', JSON.stringify({ ini: PL.estudoIni, mat: PL.estudoMat || '' })); rr(); return true;
    case 'pl-estudo-parar': { const min = Math.max(1, Math.round((Date.now() - PL.estudoIni) / 60000)); plEstudoSomar(min, PL.estudoMat); PL.estudoIni = null; setting('pl-estudo', null); rr(); toast(`+${fmtMin(min)} de estudo ✓`); return true; }
    case 'pl-estudo-mais': plEstudoSomar(+d.k, PL.estudoMat); rr(); toast(`+${d.k} min ✓`); return true;
    case 'pl-ver-feitos': PL.verFeitos = !PL.verFeitos; rr(); return true;
    // dia
    case 'pl-dia-set': { const cur = plDia(d.ds)[d.k]; plDiaSet(d.ds, { [d.k]: String(cur) === String(d.v) ? '' : d.v }); rr(); return true; }
    case 'pl-dia-tog': { const l = new Set(plDia(d.ds)[d.k] || []); l.has(d.v) ? l.delete(d.v) : l.add(d.v); plDiaSet(d.ds, { [d.k]: [...l] }); rr(); return true; }
    case 'pl-agua': { const dd = plDia(d.ds), cur = +dd.agua || 0; plDiaSet(d.ds, { agua: cur === +d.k ? +d.k - 1 : +d.k, copo: +dd.copo || aguaCfg().copo }); rr(); return true; }
    case 'pl-agua-mais': { const dd = plDia(), cur = +dd.agua || 0, copo = +dd.copo || aguaCfg().copo, n = Math.max(0, cur + +d.k); plDiaSet(today(), { agua: n, copo }); rr(); if (+d.k > 0 && n * copo >= aguaCfg().meta && cur * copo < aguaCfg().meta) toast('💧 Meta de água batida!'); return true; }
    case 'pl-saude-dia': PL.diaSaude = plAdd(PL.diaSaude || today(), +d.d); if (PL.diaSaude > today()) PL.diaSaude = today(); rr(); return true;
    case 'pl-fem-dia': PL.diaFem = plAdd(PL.diaFem || today(), +d.d); if (PL.diaFem > today()) PL.diaFem = today(); rr(); return true;
    case 'pl-diario-dia': PL.diaDiario = plAdd(PL.diaDiario || today(), +d.d); if (PL.diaDiario > today()) PL.diaDiario = today(); rr(); return true;
    case 'pl-linha-dia': PL.diaLinha = plAdd(PL.diaLinha || today(), +d.d); if (PL.diaLinha > today()) PL.diaLinha = today(); rr(); return true;
    case 'pl-diario-ir': closeSheet(); PL.diaDiario = d.ds; plIr('diario'); return true;
    case 'pl-foto-del': { const f = [...(plDia(d.ds).fotos || [])]; f.splice(+d.i, 1); plDiaSet(d.ds, { fotos: f }); rr(); return true; }
    case 'pl-humor-mes': { const [y, m] = (PL.mesHumor || today().slice(0, 7)).split('-').map(Number); const dt = new Date(y, m - 1 + +d.d, 1); PL.mesHumor = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`; rr(); return true; }
    // autocuidado / casa
    case 'pl-fiz-hoje': { const o = plGet(d.id); if (o) { plSet({ ...o, ultima: today() }); rr(); toast('Anotado ✓ ' + plProxTxt({ ...o, ultima: today() })); } return true; }
    case 'pl-cuidado-modelo': for (const [n, g, c] of [['Skincare completo', 'Skincare', 1], ['Esfoliação', 'Skincare', 7], ['Hidratação capilar', 'Cabelo', 7], ['Nutrição capilar', 'Cabelo', 14], ['Reconstrução capilar', 'Cabelo', 30], ['Lavar o cabelo', 'Cabelo', 2], ['Cortar o cabelo', 'Cabelo', 90], ['Unhas', 'Unhas', 10], ['Sobrancelha', 'Sobrancelha', 20], ['Depilação', 'Depilação', 30]]) plSet({ m: 'cuidado', nome: n, grupo: g, cada: c, ultima: '' }); rr(); return true;
    case 'pl-est': { const o = plGet(d.id); if (o) { plSet({ ...o, qtd: Math.max(0, (+o.qtd || 0) + +d.k) }); rr(); } return true; }
    case 'pl-est-lista': { const acab = plTodos('estoque').filter(o => (+o.qtd || 0) < (+o.min || 0)); let n = 0;
      for (const o of acab) { const ex = P.compras.find(c => c.nome.toLowerCase() === o.nome.toLowerCase()); if (ex?.naLista) continue; await portalSave('compras', ex ? { ...ex, naLista: true, pego: false, pegoPreco: 0, qtd: 1 } : { id: uid(), nome: o.nome.slice(0, 80), cat: '', unidade: '', preco: 0, naLista: true, qtd: 1, pego: false, pegoPreco: 0, pegoPor: '', hist: [], em: Date.now() }); n++; }
      toast(n ? `${n} item(ns) foram para a lista de compras ✓` : 'Já estavam na lista.'); return true; }
    // espiritual
    case 'pl-biblia-editar': { const p = planoBiblico(); F = { kind: 'plbib' }; openSheet(`<div class="sheet-head"><button class="icon-btn" data-action="close-sheet">✕</button><h2>Plano bíblico</h2><span></span></div>
        <label class="field"><span>Nome do plano</span><input id="pl-bib-nome" value="${esc(p.nome)}" maxlength="60"></label>
        <label class="field"><span>Leituras (uma por linha)</span><textarea id="pl-bib-txt" rows="12">${esc(p.leituras.join('\n'))}</textarea></label>
        <div class="sheet-actions"><button class="btn primary grow" data-action="pl-biblia-salvar">Salvar</button></div>`); return true; }
    case 'pl-biblia-salvar': { const p = planoBiblico(); const l = ($('#pl-bib-txt').value || '').split('\n').map(x => x.trim()).filter(Boolean).slice(0, 400); plSet({ ...p, nome: ($('#pl-bib-nome').value || '').trim().slice(0, 60), leituras: l, lidas: p.lidas.filter(i => i < l.length) }); closeSheet(); rr(); return true; }
    case 'pl-biblia-modelo': { const mod = { evangelhos: ['Mateus', 28, 'Marcos', 16, 'Lucas', 24, 'João', 21], salmos: null, proverbios: ['Provérbios', 31] }[d.k];
      let l = []; if (d.k === 'salmos') { for (let i = 0; i < 30; i++) l.push(`Salmos ${i * 5 + 1}–${Math.min(150, i * 5 + 5)}`); } else { const caps = []; for (let i = 0; i < mod.length; i += 2) for (let c = 1; c <= mod[i + 1]; c++) caps.push(`${mod[i]} ${c}`); const por = d.k === 'evangelhos' ? Math.ceil(caps.length / 30) : 1; for (let i = 0; i < caps.length; i += por) l.push(caps.slice(i, i + por).join(', ')); }
      plSet({ id: 'biblia', m: 'biblia', nome: { evangelhos: 'Evangelhos em 30 dias', salmos: 'Salmos em 30 dias', proverbios: 'Provérbios em 31 dias' }[d.k], leituras: l, lidas: [] }); rr(); return true; }
    case 'pl-atend-dia': PL.diaAtend = plAdd(PL.diaAtend || today(), +d.d); rr(); return true;
    case 'pl-atend-ir': PL.diaAtend = d.ds; rr(); return true;
    case 'pl-atend-edit': atendForm(d.id || null); return true;
    case 'pl-atend-novo-data': atendForm(null, { unica: true, data: d.ds }); return true;
    case 'pl-af-serv': F.o.servico = d.k; drawAulaKeep(); return true;
    case 'pl-af-cliente': F.o.cliente = d.k; drawAulaKeep(); return true;
    case 'pl-af-novocliente': { const nome = (prompt('Nome do cliente:') || '').trim().slice(0, 60); if (!nome) return true; const tel = (prompt('WhatsApp com DDD (opcional):') || '').trim().slice(0, 20); const contato = (prompt('Falar com outra pessoa? (ex.: mãe do aluno — deixe vazio se for o próprio cliente)') || '').trim().slice(0, 60); const cl = plSet({ m: 'cliente', nome, tel, contato }); F.o.cliente = cl.id; drawAulaKeep(); return true; }
    case 'pl-af-tipo': F.o.unica = d.k === 'uma'; drawAulaKeep(); return true;
    case 'pl-af-dia': { const v = +d.k, l = new Set(F.o.dias || []); l.has(v) ? l.delete(v) : l.add(v); F.o.dias = [...l].sort(); drawAulaKeep(); return true; }
    case 'pl-af-unid': F.o.unid = d.k; drawAulaKeep(); return true;
    case 'pl-af-rapido': F.o.antes = d.n; F.o.unid = d.u; drawAulaKeep(); return true;
    case 'pl-af-salvar': { const a = F.o; if (!a.cliente) { toast('Escolha o cliente.'); return true; } if (!a.hora) { toast('Coloque o horário.'); return true; } if (a.unica ? !a.data : !(a.dias || []).length) { toast(a.unica ? 'Escolha a data.' : 'Escolha os dias da semana.'); return true; }
      if (!a.unica) a.data = ''; plSet({ ...a, m: 'atend' }); closeSheet(); rr(); toast('Atendimento salvo ✓'); return true; }
    case 'pl-af-del': if (confirm('Apagar este atendimento?')) { plDel(F.o.id); closeSheet(); rr(); } return true;
    case 'pl-aviso-wpp': { const a = plGet(d.id); if (!a) return true; const al = plGet(a.cliente) || {}; window.open(waLink(al.tel, msgAviso(a, d.ds)), '_blank', 'noopener'); plSet({ ...a, avisos: { ...(a.avisos || {}), [d.ds]: 1 } }); setTimeout(rr, 600); return true; }
    case 'pl-cli-wpp': { const c = plGet(d.id); if (!c) return true; const prox = proximoAtend(c.id); const txt = prox ? msgAviso(prox.a, prox.ds) : `Olá, ${(c.contato || c.nome).split(' ')[0]}! `; window.open(waLink(c.tel, txt), '_blank', 'noopener'); return true; }
    case 'pl-avisado': { const a = plGet(d.id); if (a) { plSet({ ...a, avisos: { ...(a.avisos || {}), [d.ds]: 1 } }); rr(); } return true; }
    case 'pl-atend-pres': { const a = plGet(d.id); if (a) { const p = { ...(a.presenca || {}) }; p[d.ds] === d.k ? delete p[d.ds] : (p[d.ds] = d.k); plSet({ ...a, presenca: p }); rr(); } return true; }
    case 'pl-acad-dia': PL.diaAcad = plAdd(PL.diaAcad || today(), +d.d); rr(); return true;
    case 'pl-acad-restaurar': if (confirm('Adicionar de novo os treinos sugeridos? Os seus continuam lá.')) { plDel('acad-seed'); semearTreinos(); rr(); toast('Treinos sugeridos adicionados ✓'); } return true;
    case 'pl-treino-edit': treinoForm(d.id || null); return true;
    case 'pl-ex-edit': { treinoForm(d.t); const i = F.o.ex.findIndex(x => x.id === d.x); if (i >= 0) { F.direto = true; exForm(i); } return true; }
    case 'pl-trf-dia': { const v = +d.k, l = new Set(F.o.dias || []); l.has(v) ? l.delete(v) : l.add(v); F.o.dias = [...l]; keepSheet(drawTreinoForm); return true; }
    case 'pl-trf-ex': exForm(+d.i); return true;
    case 'pl-trf-mover': { const i = +d.i, j = i + +d.d; [F.o.ex[i], F.o.ex[j]] = [F.o.ex[j], F.o.ex[i]]; keepSheet(drawTreinoForm); return true; }
    case 'pl-trf-salvar': if (!F.o.nome.trim()) { toast('Dê um nome ao treino.'); return true; } plSet({ ...F.o }); closeSheet(); rr(); toast('Treino salvo ✓'); return true;
    case 'pl-trf-del': if (confirm('Apagar este treino?')) { plDel(F.o.id); closeSheet(); rr(); } return true;
    case 'pl-exf-tec': F.ex.x.tec = d.k; keepSheet(drawExForm); return true;
    case 'pl-exf-voltar': if (F.direto) { closeSheet(); return true; } drawTreinoForm(); return true;
    case 'pl-exf-ok': { const { x, i } = F.ex; if (!x.nome.trim()) { toast('Escreva o nome do exercício.'); return true; } const antigo = i >= 0 ? F.o.ex[i] : null; const nx = { ...x }; if (antigo) { nx.carga = antigo.carga; nx.hist = antigo.hist; registrarCarga(nx, x.carga); } else registrarCarga(nx, x.carga); if (i >= 0) F.o.ex[i] = nx; else F.o.ex.push(nx);
      if (F.direto) { plSet({ ...F.o }); closeSheet(); rr(); toast('Exercício salvo ✓'); return true; } drawTreinoForm(); return true; }
    case 'pl-exf-del': if (confirm('Remover o exercício do treino?')) { F.o.ex.splice(F.ex.i, 1); if (F.direto) { plSet({ ...F.o }); closeSheet(); rr(); return true; } drawTreinoForm(); } return true;
    case 'pl-hob-st': PL.hobSt = d.k; rr(); return true;
    // agenda
    case 'pl-ag-modo': PL.agModo = d.k; rr(); return true;
    case 'pl-ag-nav': { const b = PL.agData || today(), n = +d.d; if (PL.agModo === 'mes') { const [y, m] = b.split('-').map(Number); const dt = new Date(y, m - 1 + Math.sign(n), 1); PL.agData = dsDe(dt); } else if (PL.agModo === 'ano') PL.agData = (+b.slice(0, 4) + Math.sign(n)) + b.slice(4); else PL.agData = plAdd(b, n); rr(); return true; }
    case 'pl-ag-dia': PL.agData = d.ds; PL.agModo = 'dia'; rr(); return true;
    case 'pl-ag-mes': PL.agData = d.k; PL.agModo = 'mes'; rr(); return true;
    case 'pl-clima': { const n = await plClima(true); if (!n) toast('Não consegui o clima. Libere a localização para o app.'); rr(); return true; }
    case 'pl-stat-dias': PL.statDias = +d.k; rr(); return true;
    case 'pl-tag': PL.busca = PL.busca === d.k ? '' : d.k; rr(); return true;
    case 'pl-cfg': { const num = ['agua', 'fonte', 'aguaMl', 'copoMl'].includes(d.k); plCfgSet({ [d.k]: num ? +d.v : d.v }); rr(); return true; }
    case 'pl-mod-mover': { const c = plCfg(); const o = Array.isArray(c.modulos) ? [...c.modulos, ...PL_MODS.map(m => m[0]).filter(k => !c.modulos.includes(k))] : PL_MODS.map(m => m[0]); const i = o.indexOf(d.k), j = i + +d.d; if (j < 0 || j >= o.length) return true; [o[i], o[j]] = [o[j], o[i]]; plCfgSet({ modulos: o }); rr(); return true; }
  }
  return false;
};
function habitoForm2() { const sh = $('#sheet'), y = sh.scrollTop; openSheetHabito(F.o, F.o.id); sh.scrollTop = y; }
function openSheetHabito(h, id) {
  F = { kind: 'plhab', o: h };
  openSheet(`<div class="sheet-head"><button class="icon-btn" data-action="close-sheet">✕</button><h2>${id ? 'Hábito' : 'Novo hábito'}</h2><span></span></div>
    <label class="field"><span>Nome</span><input value="${esc(h.nome)}" maxlength="60" data-input="pl-hf" data-k="nome"></label>
    <div class="field"><span>Ícone</span><div class="chips wrap">${['🌱', '💧', '📖', '🙏', '🏃', '💪', '🧴', '😴', '🥗', '🧘', '✍️', '🎸', '🚭', '💊'].map(x => `<button class="chip ${h.icone === x ? 'on' : ''}" data-action="pl-hf-ico" data-k="${x}">${x}</button>`).join('')}</div></div>
    <div class="field"><span>Dias (nenhum marcado = todo dia)</span><div class="chips wrap">${DSEM.map((x, i) => `<button class="chip ${(h.semana || []).includes(i) ? 'on' : ''}" data-action="pl-hf-dia" data-k="${i}">${x}</button>`).join('')}</div></div>
    <label class="field"><span>Lembrete</span><input type="time" value="${esc(h.hora || '')}" data-input="pl-hf" data-k="hora"></label>
    ${id ? `<p class="muted small">Melhor sequência: ${melhorSeq(h)} dia(s) · ${Object.keys(h.dias || {}).length} dia(s) cumpridos no total</p>` : ''}
    <div class="sheet-actions">${id ? '<button class="btn ghost danger" data-action="pl-hf-del">Apagar</button>' : ''}<button class="btn primary grow" data-action="pl-hf-salvar">Salvar</button></div>`);
}
function drawAulaKeep() { const sh = $('#sheet'), y = sh.scrollTop; drawAtendForm(); sh.scrollTop = y; }
function keepSheet(fn) { const sh = $('#sheet'), y = sh.scrollTop; fn(); sh.scrollTop = y; }
function plEstudoSomar(min, mat) {
  const ds = today(); plDiaSet(ds, { estudo: estudoHoje(ds) + min });
  plSet({ m: 'sessao', data: ds, min, materia: mat || '' });
}

/* ---------- Campos (digitação e caixinhas) ---------- */
const _portalInputPl = portalInput;
portalInput = async function (k, el) {
  if (!k.startsWith('pl-')) return _portalInputPl(k, el);
  const d = el.dataset;
  switch (k) {
    case 'pl-tarefa': { const t = plGet(d.id); if (t) { plSet({ ...t, feita: el.checked, feitaEm: el.checked ? today() : '' }); if (el.checked) toast('Feito ✓'); rerender(); } return true; }
    case 'pl-habito': { const h = plGet(d.id); if (h) { const dias = { ...(h.dias || {}) }; if (el.checked) dias[d.ds] = 1; else delete dias[d.ds]; plSet({ ...h, dias }); const s = sequencia({ ...h, dias }); if (el.checked && s > 1) toast(`🔥 ${s} dias seguidos!`); rerender(); } return true; }
    case 'pl-rot': { const r = rotinaDe(d.k), ds = today(); const f = new Set((r.feitos || {})[ds] || []); el.checked ? f.add(+d.i) : f.delete(+d.i); const feitos = { [ds]: [...f] }; plSet({ ...r, feitos }); if (f.size === r.itens.length) toast('Rotina completa ✨'); rerender(); return true; }
    case 'pl-tf-ck': if (!F?.o) return true; F.o.check[+d.i].ok = el.checked; drawTarefaForm(); return true;
    case 'pl-of-et': if (!F?.o) return true; F.o.etapas[+d.i].ok = el.checked; drawObjForm(); return true;
    case 'pl-acad-feito': { const t = plGet(d.t); if (!t) return true; const f = new Set((t.feitos || {})[d.ds] || []); el.checked ? f.add(d.x) : f.delete(d.x); const feitos = { ...(t.feitos || {}), [d.ds]: [...f] }; const lim = plAdd(today(), -400); for (const k in feitos) if (k < lim) delete feitos[k]; const nt = plSet({ ...t, feitos }); if (treinoProg(nt, d.ds) >= 1 && el.checked) toast('Treino concluído 💪'); rerender(); return true; }
    case 'pl-acad-carga': { const t = plGet(d.t); if (!t) return true; const v = el.value.replace(',', '.').replace(/[^\d.]/g, '').slice(0, 6); const ex = t.ex.map(x => x.id === d.x ? (() => { const n = { ...x }; registrarCarga(n, v); return n; })() : x); plSet({ ...t, ex }); toast(v ? `Carga ${v} kg salva ✓` : 'Carga apagada'); return true; }
    case 'pl-agua-meta': { const t = el.value.toLowerCase().replace(',', '.'); const n = parseFloat(t); if (!(n > 0)) { toast('Digite a meta, ex.: 2,5 L ou 2500 ml'); return true; } const ml = /ml/.test(t) || n > 20 ? Math.round(n) : Math.round(n * 1000); if (ml < 250 || ml > 8000) { toast('Meta fora do normal (entre 0,25 e 8 L).'); return true; } if (ml === aguaCfg().meta) return true; plCfgSet({ aguaMl: ml }); setTimeout(rerender, 0); toast(`Meta: ${mlTxt(ml)} por dia ✓`); return true; }
    case 'pl-agua-copo': { const n = Math.round(parseFloat(el.value.replace(',', '.'))); if (!(n >= 50 && n <= 2000)) { toast('Tamanho do copo entre 50 e 2000 ml.'); return true; } if (n === aguaCfg().copo) return true; plCfgSet({ copoMl: n }); setTimeout(rerender, 0); toast(`Copo de ${n} ml ✓`); return true; }
    case 'pl-dia-ck': plDiaSet(d.ds, { [d.k]: el.checked }); rerender(); return true;
    case 'pl-biblia': { const p = planoBiblico(); plSet({ ...p, lidas: [...new Set([...p.lidas, +d.i])] }); toast('Leitura feita ✓'); rerender(); return true; }
    case 'pl-mod-vis': { const c = plCfg(); const ocultos = new Set(c.ocultos || (CFG.owner === 'Paula' ? [] : ['feminina'])); el.checked ? ocultos.delete(d.k) : ocultos.add(d.k); plCfgSet({ ocultos: [...ocultos] }); rerender(); return true; }
    case 'pl-pilula-hora': plSet({ ...(plGet('anticoncep') || { id: 'anticoncep', m: 'anticoncep' }), hora: el.value }); toast(el.value ? 'Lembrete às ' + el.value : 'Lembrete desligado'); return true;
    case 'pl-foto': { const f = el.files?.[0]; if (!f) return true; try { const url = await miniatura(f, 640); if (url.length > 160000) { toast('Foto grande demais.'); return true; } const dd = plDia(d.ds); plDiaSet(d.ds, { fotos: [...(dd.fotos || []), url].slice(0, 3) }); rerender(); } catch { toast('Não consegui abrir a foto.'); } return true; }
  }
  return false;
};
/* digitação contínua (evento input) */
function plDigitar(k, el) {
  const d = el.dataset;
  if (k === 'pl-f') { if (!F?.o) return true; F.o[d.k] = el.type === 'checkbox' ? el.checked : el.value; return true; }
  if (k === 'pl-tf') { if (!F?.o) return true; F.o[d.k] = el.value; return true; }
  if (k === 'pl-hf') { if (!F?.o) return true; F.o[d.k] = el.value; return true; }
  if (k === 'pl-af') { if (!F?.o) return true; F.o[d.k] = el.value; return true; }
  if (k === 'pl-trf') { if (!F?.o) return true; F.o[d.k] = el.value; return true; }
  if (k === 'pl-exf') { if (!F?.ex) return true; F.ex.x[d.k] = el.value; return true; }
  if (k === 'pl-of') { if (!F?.o) return true; F.o[d.k] = el.value; return true; }
  if (k === 'pl-dia') { clearTimeout(PL.timer); const v = el.value; PL.timer = setTimeout(() => plDiaSet(d.ds, { [d.k]: v.slice(0, 5000) }), 500); return true; }
  if (k === 'pl-busca') { PL.busca = el.value; const r = $('#pl-busca-res'); if (r) r.innerHTML = plBuscaHTML(); return true; }
  return false;
}
/* retoma cronômetro de estudo se o app foi fechado no meio */
try { const e = JSON.parse(setting('pl-estudo') || 'null'); if (e?.ini) { PL.estudoIni = e.ini; PL.estudoMat = e.mat || ''; } } catch {}
