/* Datos de IUSH: la única lectura de la hoja "[IUSH] Fuente de datos" y todos los cálculos de pauta y de gestión comercial.
   Los tres tableros (Resumen, Pauta y Gestión comercial) usan este archivo y solo se ocupan de dibujar.
   IUSH.cargar('pauta' | 'sem' | ambos) devuelve una promesa; luego se usan IUSH.pauta y IUSH.sem. */
const IUSH = (() => {
const SHEET_ID = '1D6oaiPnngz24HbxVLVFw5noCEBO8_RoRwRvTKfBALrk';   // [IUSH] Fuente de datos (compartida por enlace, solo lectura)
const MESES = ['','ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
const vaciar = o => { if(Array.isArray(o)) o.length = 0; else Object.keys(o).forEach(k => delete o[k]) };

// ── Parsers y formato (compartidos) ──────────────────────────────────────────
function num(v){ const s = String(v ?? '').replace(/[$\s%]/g,''); if(!s) return 0;
  return parseFloat(s.indexOf(',') >= 0 ? s.replace(/\./g,'').replace(',','.') : s.replace(/\./g,'')) || 0 }
function iso(v){ const m = String(v||'').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if(m) return `${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`;
  const i = String(v||'').match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  return i ? `${i[1]}-${i[2].padStart(2,'0')}-${i[3].padStart(2,'0')}` : '' }
function norm(s){ return String(s||'').trim().toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g,'') }
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const fCOP = n => (n && isFinite(n)) ? '$' + Math.round(n).toLocaleString('es-CO') : '—';
const fN = n => (n && isFinite(n)) ? (Math.abs(n) < 10 && n % 1 ? n.toLocaleString('es-CO',{maximumFractionDigits:1}) : Math.round(n).toLocaleString('es-CO')) : '—';
const fP = n => (n === null || !isFinite(n)) ? '—' : (n*100).toLocaleString('es-CO',{maximumFractionDigits:1}) + '%';
const div = (a,b) => b ? a/b : null;
const fDate = s => { const p = s.split('-'); return `${+p[2]} ${MESES[+p[1]]}` };
function days(a,b){ return Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1 }
function addDays(s,n){ const d = new Date(Date.parse(s) + n*864e5); return d.toISOString().slice(0,10) }
function weekStart(s){ const d = new Date(Date.parse(s)); const w = (d.getUTCDay() + 6) % 7; return addDays(s, -w) }
const monthEnd = ym => addDays(new Date(Date.UTC(+ym.slice(0,4), +ym.slice(5,7), 1)).toISOString().slice(0,10), -1);
const todayISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset()*6e4).toISOString().slice(0,10) };
function cls(p){ return p === null ? 't-mute' : p >= .8 ? 't-pos' : p >= .5 ? 't-mid' : 't-neg' }
function bgc(p){ return p >= .8 ? 'bg-pos' : p >= .5 ? 'bg-mid' : 'bg-neg' }
function difCls(d){ return d === null ? 't-mute' : Math.abs(d) <= .1 ? 't-pos' : Math.abs(d) <= .25 ? 't-mid' : 't-neg' }
const util = { SHEET_ID, MESES, num, iso, norm, esc, fCOP, fN, fP, div, fDate, days, addDays, weekStart, monthEnd, todayISO, cls, bgc, difCls };

// ════════════════════════════ PAUTA ════════════════════════════
const pauta = (() => {
const GV = name => `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(name)}&_cb=${Date.now()}`;
// Las metas y presupuestos salen solo de este periodo; las fechas del tablero no cambian con él.
const META_PER = '2027-1';
// Con el botón del periodo encendido la meta es la total del periodo; lo logrado se sigue contando por las fechas elegidas.
const opt = { metaTotal: true };
const CANALES = ['Facebook','Google','Sin UTM'];
const PAUTA = ['Facebook','Google'];
const CANAL_LBL = {Facebook:'Meta (Facebook e Instagram)', Google:'Google Ads', 'Sin UTM':'Sin UTM (web, sistema académico y otros)'};
const HIST = 'Histórico (sin homologar)', SINPROG = 'Sin programa';
const NIV_ORD = ['Pregrado','Posgrado','General','Branding', HIST, SINPROG];
const nivOrd = (a, b) => (NIV_ORD.indexOf(a) + 1 || 99) - (NIV_ORD.indexOf(b) + 1 || 99);
const MENS = [], RAW = [], METAS = [], FUE = [], PERIODOS = {}, DISP = {}, CURVA = {};

// ── Programas: la llave ignora tildes, puntos, mayúsculas y espacios ─────────────
const pkey = s => norm(s).replace(/[^A-Z0-9 ]/g,' ').replace(/\s+/g,' ').trim();
function prog(s){ // llave del programa; guarda el nombre a mostrar (el que tenga más tildes)
  const t = String(s||'').trim(), k = pkey(t);
  const acc = x => (String(x).match(/[^\x00-\x7F]/g)||[]).length;
  if(!DISP[k] || acc(t) > acc(DISP[k])) DISP[k] = t;
  return k }
const D = k => DISP[k] || k;
function medioDe(v){ const s = norm(v);
  if(s.startsWith('FACE') || s.startsWith('INSTA') || s.startsWith('META')) return 'Facebook';
  if(s.startsWith('GOOGLE')) return 'Google'; return 'Sin UTM' }

// ── Carga ────────────────────────────────────────────────────────────────────
const fetchTab = name => new Promise((ok, ko) => Papa.parse(GV(name), {download:true, header:false, skipEmptyLines:true, complete: r => ok(r.data), error: ko }));
function cargar(){
  return Promise.all([fetchTab('RESUMEN GENERAL'), fetchTab('METAS'), fetchTab('MENSUAL').catch(() => [])])
    .catch(() => { throw new Error('No se pudo leer la fuente de datos de IUSH (revisa que esté compartida por enlace)') })
    .then(([rg, metas, mens]) => {
    // si la fuente no está compartida por enlace, Google devuelve una página de inicio de sesión en vez del CSV
    if(!rg.length || !/^fecha/i.test(String(rg[0][0]).trim())) throw new Error('No se pudo leer la fuente de datos de IUSH (revisa que esté compartida por enlace)');
    [rg, metas, mens].forEach(d => { if(d.length && /^(fecha|periodo)/i.test(String(d[0][0]).trim())) d.shift() });
    build(rg, metas, mens);
  });
}
const Z = () => ({inv:0, lp:0, lc:0, cv:0, ins:0, adm:0, mat:0, lcP:0, cvP:0, insP:0, admP:0, matP:0, lcF:0, lcG:0, lcO:0, ppto:0, lm:0, mm:0, pm:0, lmm:0});
const NUM = Object.keys(Z());
function add(a, b){ NUM.forEach(k => a[k] += b[k] || 0); return a }

function build(rg, metas, mens){
  [RAW, METAS, MENS, FUE, PERIODOS, DISP, CURVA].forEach(vaciar);

  const span = (per, d) => { if(!per || !d) return; const p = PERIODOS[per] = PERIODOS[per] || [d, d]; if(d < p[0]) p[0] = d; if(d > p[1]) p[1] = d };
  // RESUMEN GENERAL: Fecha | Medio | Campaña | Programa | Nivel | Fuente | Inversión | Registros plataforma | Leads CRM | Convertidos | Admitidos | Inscritos | Matriculados
  // Entra todo el histórico, con o sin meta: lo que no está homologado va a «Histórico (sin homologar)» y los leads sin programa a «Sin programa».
  rg.forEach(x => {
    const d = iso(x[0]); if(!d) return;
    const medio = medioDe(x[1]), camp = String(x[2]||'').trim(), prg = String(x[3]||'').trim(), nv = String(x[4]||'').trim();
    let niv, pk;
    if(!prg){ niv = SINPROG; pk = prog('Leads sin programa') }
    else if(norm(prg) === 'SIN HOMOLOGAR'){ niv = HIST; pk = prog(camp || 'Sin campaña') }
    else { niv = nv || SINPROG; pk = prog(prg) }
    const r = { ...Z(), d, medio, niv, pk, src: String(x[5]||''), inv: num(x[6]), lp: num(x[7]), lc: num(x[8]), cv: num(x[9]), adm: num(x[10]), ins: num(x[11]), mat: num(x[12]) };
    if(PAUTA.includes(medio)){ r.lcP = r.lc; r.cvP = r.cv; r.insP = r.ins; r.admP = r.adm; r.matP = r.mat }
    r[medio === 'Facebook' ? 'lcF' : medio === 'Google' ? 'lcG' : 'lcO'] = r.lc;
    RAW.push(r);
    if(r.lc || r.mat) FUE.push({ d, niv, fu: PAUTA.includes(medio) ? 'Pauta' : 'Otras fuentes', lc: r.lc, mat: r.mat });
  });
  // METAS: Periodo | Inicio | Fin | Nivel | Programa | Modalidad | Leads | %Conv | Matrículas | Presupuesto
  // (la fila de branding trae «Branding» en Modalidad)
  metas.forEach(x => {
    const per = String(x[0]||'').trim(), ini = iso(x[1]), fin = iso(x[2]); if(!per || !ini || !fin) return;
    let niv = String(x[3]||'').trim(), nm = String(x[4]||'').trim();
    if(/branding/i.test(x[5])){ niv = 'Branding'; nm = 'Campaña de branding' }
    METAS.push({ per, ini, fin, niv, pk: prog(nm), ppto: num(x[9]), lm: num(x[6]), mm: num(x[8]) });
    span(per, ini); span(per, fin);
  });
  // MENSUAL: Periodo | Fecha (1.º del mes) | Mes | Nivel | % Mes | Presupuesto | Meta leads | CPL meta
  mens.forEach(x => { const mes = iso(x[1]).slice(0,7), per = String(x[0]||'').trim(), niv = String(x[3]||'').trim(); if(!mes) return;
    let pct = num(x[4]); if(pct > 1) pct /= 100;
    MENS.push({ per, mes, niv, ppto: num(x[5]), lm: num(x[6]) });
    (CURVA[per] = CURVA[per] || {})[mes] = pct });
}


// ── Filtros y cálculo ────────────────────────────────────────────────────────
// Parte de una meta que entra en el rango. Con el botón del periodo, la meta completa; si no, la que corresponde a las fechas
// según la curva mensual del forecast (el periodo corre desde el 1-sep pero la inversión es de nov a ene); sin curva, por días.
function share(m, f){
  if(opt.metaTotal) return m.per === META_PER ? 1 : 0;
  const cur = CURVA[m.per];
  if(cur){ let s = 0;
    Object.entries(cur).forEach(([mes, pct]) => { const ini = mes + '-01', fin = monthEnd(mes), x = ini > f.desde ? ini : f.desde, y = fin < f.hasta ? fin : f.hasta;
      if(x <= y) s += pct * days(x, y) / days(ini, fin) });
    return s }
  const a = m.ini > f.desde ? m.ini : f.desde, b = m.fin < f.hasta ? m.fin : f.hasta;
  return a > b ? 0 : days(a, b) / days(m.ini, m.fin) }
const enRango = (r, f) => r.d >= f.desde && r.d <= f.hasta;
const pasa = (r, f) => enRango(r, f) && (!f.niv || r.niv === f.niv) && (!f.medio || r.medio === f.medio);
// El resumen y los bloques de resultados cuentan solo pauta (medio con UTM de Facebook o Google): lo «sin UTM» no es conversión de pauta.
// Sigue visible en «Por nivel y medio», en las tarjetas por medio y en «Pauta vs otras fuentes», o eligiéndolo en el filtro de medio.
const pasaPauta = (r, f) => pasa(r, f) && (f.medio || PAUTA.includes(r.medio));

// Costos y cumplimiento de metas usan solo lo de pauta (leads, etapas y matrículas con medio Facebook o Google); lo demás se muestra pero no se divide entre la inversión.
function M(e){ return { ...e, dif: e.lp ? e.lcP/e.lp - 1 : null, cplP: div(e.inv, e.lp), cplC: div(e.inv, e.lcP), cpi: div(e.inv, e.insP), cpa: div(e.inv, e.admP), cpm: div(e.inv, e.matP),
  conv: div(e.mat, e.lc), cvr: div(e.cv, e.lc), ia: div(e.adm, e.ins), ap: div(e.mat, e.adm), cumL: div(e.lcP, e.lm), cumM: div(e.matP, e.mm), cumI: div(e.inv, e.ppto),
  cumP: div(e.inv, e.pm), cumLm: div(e.lcP, e.lmm), cplM: div(e.pm, e.lmm) } }

// Entradas por nivel·programa (con metas), luego filtro de programa
function entradas(f){
  const E = {}, get = (niv, pk) => { const k = niv + '|' + pk; return E[k] = E[k] || { ...Z(), niv, pk } };
  RAW.forEach(r => { if(pasaPauta(r, f)) add(get(r.niv, r.pk), r) });
  if(!f.medio) METAS.forEach(m => {
    if(m.per !== META_PER) return; if(f.niv && m.niv !== f.niv) return;
    const s = share(m, f); if(!s) return;
    const e = get(m.niv, m.pk);
    e.ppto += m.ppto * s; e.lm += m.lm * s; e.mm += m.mm * s });
  return Object.values(E).filter(e => !f.prog || e.pk === f.prog);
}
// Meta mensual (MENSUAL) que cae entre a y b: cada mes aporta su meta × días del mes dentro del rango / días del mes
function metaMensual(a, b, niv){
  const out = {pm:0, lmm:0};
  MENS.forEach(m => { if(m.per !== META_PER || (niv && m.niv !== niv)) return;
    const ini = m.mes + '-01', fin = monthEnd(m.mes);
    const x = a > ini ? a : ini, y = b < fin ? b : fin; if(x > y) return;
    const s = days(x, y) / days(ini, fin); out.pm += m.ppto * s; out.lmm += m.lm * s });
  return out }
function filasRango(f){ return RAW.filter(r => pasa(r, f) && (!f.prog || r.pk === f.prog)) }       // todos los medios (desglose por medio)
function filasPauta(f){ return RAW.filter(r => pasaPauta(r, f) && (!f.prog || r.pk === f.prog)) }  // solo pauta (evolución)
function groupRows(rows, keyFn){ const g = {}; rows.forEach(r => { const k = keyFn(r); g[k] = g[k] || Z(); add(g[k], r) }); return g }

return { META_PER, opt, CANALES, PAUTA, CANAL_LBL, HIST, SINPROG, NIV_ORD, nivOrd, MENS, RAW, METAS, FUE, PERIODOS, DISP, CURVA,
  pkey, prog, D, medioDe, cargar, Z, NUM, add, M, share, enRango, pasa, pasaPauta, entradas, metaMensual, filasRango, filasPauta, groupRows };
})();



// ════════════════════════════ GESTIÓN COMERCIAL ════════════════════════════
const sem = (() => {
const INST = 'Institución Universitaria Salazar y Herrera';
const INICIO_LLAMADAS = new Date(2026, 10, 4, 16, 0, 0);
const CONV = new Set(['Sí, quiero iniciar', 'Tal vez / necesito pensarlo', 'No esta interesado', 'No está interesado', 'Solicita llamar después']);
const CALIF = new Set(['Sí, quiero iniciar', 'Tal vez / necesito pensarlo']);
const CONTACTO_ASE = new Set(['Contactado por asesor', 'Asesoría en curso', 'Pendiente documentos', 'Pendiente financiación',
  'Pendiente homologación', 'Pendiente descuento', 'Seguimiento agendado', 'Compromiso verbal', 'Pendiente pago del PIN',
  'Inscripción en proceso', 'Listo para convertir']);
const DESCARTE = new Set(['Aspirante desiste', 'No cumple requisitos', 'Registro duplicado', 'Datos falsos',
  'Pidió no ser contactado', 'Número errado', 'Número inexistente']);
// Orden del proceso de admisión (lista "Etapa de admisión" de Oportunidades en el CRM)
const ETAPAS = ['Interés confirmado', 'Preinscrito', 'Generó factura', 'PIN habilitado', 'Inscrito', 'Preadmitido', 'Admitido', 'Matriculado'];
const ETAPAS_FIN = ['Desistido', 'Retirado'];
// Programas oficiales del CRM (campo "Programa de interés" de Posibles aspirantes)
const PROG_OFICIAL = ['Administración de empresas', 'Administración Humana', 'Animación', 'Comunicación Organizacional', 'Contaduría Pública',
  'Creatividad Publicitaria', 'Derecho', 'Diseño de Modas', 'Diseño Gráfico', 'Especialización en Cultura y Clima Organizacional',
  'Especialización en Gerencia de Mercadeo Estratégico', 'Ingeniería de Sistemas', 'Ingeniería Electrónica', 'Ingeniería en Ciencia de Datos',
  'Ingeniería Industrial', 'Mercadeo', 'Negocios Internacionales', 'Realización y Producción Musical', 'Tecnología en Gestión de Mercadeo y Ventas',
  'Tecnología en Gestión de Negocios Internacionales', 'Tecnología en Gestión del Talento Humano', 'Tecnología en Gestión Empresarial', 'Tecnología en Sistemas'];
const sinTilde = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\(.*?\)/g, '').replace(/\s+/g, ' ').trim();
const PROG_MAP = new Map(PROG_OFICIAL.map(p => [sinTilde(p), p]));
const progOficial = s => PROG_MAP.get(sinTilde(s)) || '';
const D = { leads: [], calls: [], hist: [], tasks: [], opps: [], upd: '', cmp: null, cmpError: '' };
const P = { nA: 24, nR: 36, sA: 3, sR: 5 };

/* ---------- utilidades ---------- */
const fmt = n => (n == null || isNaN(n)) ? '—' : Math.round(n).toLocaleString('es-CO');
const pct = (a, b) => b ? (100 * a / b) : NaN;
const fp = (a, b) => b ? pct(a, b).toFixed(1).replace('.', ',') + ' %' : '—';
const clean = s => { s = String(s == null ? '' : s).trim(); return (s === 'null' || s === 'undefined') ? '' : s; };
function pd(s) {
  const m = String(s || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  return m ? new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)) : null;
}
const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const dm = d => d.getDate() + '/' + (d.getMonth() + 1);
function median(a) { if (!a.length) return NaN; a = a.slice().sort((x, y) => x - y); const k = a.length >> 1; return a.length % 2 ? a[k] : (a[k - 1] + a[k]) / 2; }
function fh(h) { if (isNaN(h)) return '—'; if (h < 1) return Math.round(h * 60) + ' min'; if (h < 48) return h.toFixed(1).replace('.', ',') + ' h'; return (h / 24).toFixed(1).replace('.', ',') + ' días'; }
function count(arr, f) { const m = new Map(); arr.forEach(x => { const k = f(x); if (k === null || k === undefined) return; m.set(k, (m.get(k) || 0) + 1); }); return m; }
function semH(h) { return h < P.nA ? 'v' : h < P.nR ? 'a' : 'r'; }
function semD(d) { return d < P.sA ? 'v' : d < P.sR ? 'a' : 'r'; }
const sorted = m => [...m.entries()].sort((a, b) => b[1] - a[1]);

async function sheet(n) {
  const url = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:csv&headers=1&sheet=${encodeURIComponent(n)}&_=${Date.now()}`;
  const r = await fetch(url);
  if (!r.ok) throw new Error(n + ': HTTP ' + r.status);
  const t = await r.text();
  return Papa.parse(t, { header: false, skipEmptyLines: true }).data.slice(1);
}


/* ---------- carga ---------- */
async function cargar() {
  try { const s = JSON.parse(localStorage.getItem('iush-sem') || 'null'); if (s) Object.assign(P, s); } catch (e) {}
  const [asp, lla, his, tar, opo, log] = await Promise.all(['CRM_POSIBLES_ASPIRANTES', 'CRM_LLAMADAS',
    'CRM_HISTORIAL_ESTADO', 'CRM_TAREAS', 'CRM_OPORTUNIDADES', 'CRM_LOG'].map(sheet))
    .catch(e => { throw new Error('No se pudieron cargar los datos: ' + e.message) });
  D.leads = asp.filter(r => r[0]).map(r => ({
    id: r[0], cre: pd(r[1]), owner: clean(r[3]), origen: clean(r[4]), det: clean(r[5]) || 'Sin origen', entero: clean(r[6]),
    prog: clean(r[7]) || 'Sin programa', cat: clean(r[9]), estado: clean(r[14]), detalle: clean(r[15]),
    motivo: clean(r[17]), nivel: clean(r[18]), res: clean(r[19]), intentos: +r[20] || 0, ultIA: pd(r[21]),
    duda: clean(r[22]), camp: clean(r[27]) || '(sin campaña)', conv: clean(r[30]) === 'Sí', idAsp: clean(r[32]),
    ultAct: pd(r[40]), franja: clean(r[42])
  })).filter(l => l.cre);
  const asp2lead = new Map(); D.leads.forEach(l => { if (l.idAsp) asp2lead.set(l.idAsp, l.id); });
  const lid = (id, mod) => mod === 'Contacts' ? asp2lead.get(id) : id;
  D.calls = lla.map(r => ({ lead: lid(clean(r[1]), clean(r[2])), quien: clean(r[3]), t: pd(r[7]), dur: r[8] === '' ? null : +r[8], estado: clean(r[6]) }))
    .filter(c => c.t && c.estado !== 'Scheduled');
  D.hist = his.map(r => ({ lead: clean(r[1]), from: clean(r[2]), to: clean(r[3]), t: pd(r[4]) })).filter(h => h.t);
  D.tasks = tar.map(r => ({ lead: lid(clean(r[1]), clean(r[2])), tipo: clean(r[3]), owner: clean(r[4]), estado: clean(r[5]),
    cre: pd(r[7]), due: pd(r[8]), closed: pd(r[9]) }));
  D.opps = opo.filter(r => r[0]).map(r => ({ idAsp: clean(r[1]), cre: pd(r[2]), owner: clean(r[4]), etapa: clean(r[5]) || 'Sin etapa',
    tEtapa: clean(r[6]), situacion: clean(r[7]), prog: clean(r[13]), tipo: clean(r[15]), momento: clean(r[16]), nivel: clean(r[17]),
    idIns: clean(r[19]), fIns: clean(r[20]), pin: clean(r[21]) || 'Sin dato', fPin: clean(r[22]), fAdm: clean(r[23]),
    fMat: clean(r[25]), fFac: clean(r[32]) }));
  const ok = log.filter(r => r[2] === 'OK');
  D.upd = ok.length ? ok[ok.length - 1][0] : '';
  prepare();
  // comparativo de inscritos 2027-1 vs 2026-1: si falla no frena el resto
  D.cmp = null; D.cmpError = '';
  try { D.cmp = comparativo(await sheet('COMPARATIVO_INSCRITOS')); } catch (e) { console.error(e); D.cmpError = e.message; }
}

/* ---------- derivados por registro ---------- */
function prepare() {
  const callsBy = new Map(), histBy = new Map(), tasksBy = new Map();
  D.calls.forEach(c => { if (!c.lead) return; (callsBy.get(c.lead) || callsBy.set(c.lead, []).get(c.lead)).push(c); });
  D.hist.forEach(h => { (histBy.get(h.lead) || histBy.set(h.lead, []).get(h.lead)).push(h); });
  D.tasks.forEach(t => { if (!t.lead) return; (tasksBy.get(t.lead) || tasksBy.set(t.lead, []).get(t.lead)).push(t); });
  const oppBy = new Map(); D.opps.forEach(o => { if (o.idAsp) oppBy.set(o.idAsp, o); });
  const now = new Date();
  D.leads.forEach(l => {
    const cs = (callsBy.get(l.id) || []).filter(c => c.quien === 'IA').sort((a, b) => a.t - b.t);
    const hs = (histBy.get(l.id) || []).sort((a, b) => a.t - b.t);
    l.calls = cs;
    l.primera = cs.length ? cs[0].t : null;
    l.asesor = l.owner && l.owner !== INST ? l.owner : '';
    l.llamado = l.intentos > 0 || cs.length > 0;
    l.conversacion = CONV.has(l.res);
    l.calificado = CALIF.has(l.res);
    l.descartado = l.estado === 'IA · Descartado' || DESCARTE.has(l.detalle);
    // Asignado = la IA lo pasó a comercial. Tener un asesor como propietario no basta: hay registros
    // con asesor que siguen en manos de la IA, y los convertidos llegan casi todos del sistema académico.
    l.transferido = l.estado === 'Transferido a comercial' || l.estado.indexOf('Comercial') === 0;
    l.asesorEnIA = !!l.asesor && !l.transferido && !l.conv;
    const hContacto = hs.find(h => CONTACTO_ASE.has(h.to));
    l.contactado = l.transferido && (CONTACTO_ASE.has(l.detalle) || l.estado.indexOf('Comercial') === 0 || l.conv || !!hContacto);
    const hAsig = hs.find(h => h.to === 'Asignado, sin contacto' || h.to === 'Pendiente asignar asesor');
    l.tAsig = l.transferido ? (hAsig ? hAsig.t : (l.ultIA || null)) : null;
    l.tContacto = hContacto ? hContacto.t : null;
    const actual = hs.filter(h => h.to === '').pop();
    l.tMov = actual ? actual.t : (l.ultAct || null);
    l.sinContacto = l.transferido && !l.contactado && !l.descartado;
    l.seguimiento = l.contactado && !l.conv && !l.descartado;
    l.hAsig = l.tAsig ? (now - l.tAsig) / 36e5 : NaN;
    l.dMov = l.tMov ? (now - l.tMov) / 864e5 : NaN;
    l.reactivado = hs.some(h => h.from === 'Agotó intentos' && h.to === 'Pendiente primer contacto');
    l.opp = l.idAsp ? oppBy.get(l.idAsp) : null;
    l.tasks = tasksBy.get(l.id) || [];
  });
}


// Origen del registro por fuente

const fuenteLead = l => !l.origen ? 'Sin origen' : l.origen === 'Tráfico Pago' && l.det && l.det !== 'Sin origen' ? 'Tráfico Pago · ' + l.det : l.origen;
function normFranja(f) { const s = f.toLowerCase(); if (s.indexOf('mañana') >= 0 || /a\. ?m/.test(s)) return 'Mañana'; if (s.indexOf('tarde') >= 0 || /\b(1|2|3|4|5)(:00)? ?p/.test(s)) return 'Tarde'; if (s.indexOf('noche') >= 0 || /p\. ?m/.test(s)) return 'Noche'; return f; }

// Posibles aspirantes del filtro: f = { desde, hasta (aaaa-mm-dd), origen, prog, own }
function filtrados(f) {
  const a = f.desde ? new Date(f.desde + 'T00:00:00') : null, b = f.hasta ? new Date(f.hasta + 'T23:59:59') : null;
  return D.leads.filter(l => (!a || l.cre >= a) && (!b || l.cre <= b) && (!f.origen || fuenteLead(l) === f.origen) && (!f.prog || l.prog === f.prog) &&
    (!f.own || (f.own === 'Sin asesor (IA)' ? !l.asesor : l.asesor === f.own)));
}


/* ---------- comparativo de inscritos 2027-1 vs 2026-1 (pestaña COMPARATIVO_INSCRITOS) ---------- */
const MIN_CMP = 5;   // sin % si 2026-1 tiene menos de 5 inscritos
function comparativo(raw) {
  const rows = raw.filter(r => /^\d+$/.test(String(r[0]).trim()));
  if (!rows.length) throw new Error('sin filas');
  const num = v => { v = String(v == null ? '' : v).trim(); return v === '' ? null : +v.replace(/\./g, '').replace(',', '.'); };
  const W = rows.map(r => ({ n: +r[0], ini: pd(r[1]), ini0: pd(r[3]), est: clean(r[4]), s0: num(r[5]), s1: num(r[6]), a0: num(r[7]), a1: num(r[8]), hoy0: num(r[9]) }));
  const act = W.filter(w => w.est !== 'Futura'), cur = act[act.length - 1];
  if (!cur || cur.a1 == null) throw new Error('sin datos del CRM');
  const dif = cur.a1 - cur.hoy0, cerr = act.filter(w => w.est === 'Cerrada'), ult = cerr[cerr.length - 1];
  // Segundo proceso de admisión (reunión 9-dic con IUSH): desde la semana que empieza el 1-feb el acumulado vuelve a cero
  // en las dos series y cuenta solo lo que llega desde febrero. La gráfica semanal no cambia.
  const kFeb = W.findIndex(w => w.ini && ymd(w.ini) >= '2027-02-01');
  const base = kFeb > 0 ? W[kFeb - 1] : null;
  const rst = (v, i, b) => v == null || !base || i < kFeb ? v : v - (b || 0);
  const b0 = W.map((w, i) => rst(w.est === 'En curso' ? w.hoy0 : w.a0, i, base && base.a0)),
    b1 = W.map((w, i) => rst(w.est === 'Futura' ? null : w.a1, i, base && base.a1));
  // En la semana en curso el 2026-1 se corta en el mismo día del año pasado
  const vr = W.map((w, i) => b1[i] == null || !b0[i] || b0[i] < MIN_CMP ? null : (b1[i] / b0[i] - 1) * 100);
  return { W, act, cur, dif, ult, kFeb, base, b0, b1, vr };
}

/* ---------- admisiones: oportunidades del sistema académico ---------- */
// Cruza cada oportunidad con su posible aspirante y arma el embudo acumulado por etapa (todas las del CRM, sin los filtros de arriba)
function admision() {
  const o = D.opps, N = o.length;
  const idx = e => ETAPAS.indexOf(e);
  const leadBy = new Map(D.leads.filter(l => l.idAsp).map(l => [l.idAsp, l]));
  o.forEach(x => { x.lead = leadBy.get(x.idAsp) || null; x.progOf = progOficial(x.prog); x.i = idx(x.etapa); });
  const adm = o.filter(x => x.i >= idx('Admitido')).length, mat = o.filter(x => x.etapa === 'Matriculado').length;
  const pinOk = o.filter(x => /Pagado|Gratuito|Exento/i.test(x.pin)).length;
  const m = count(o, x => x.etapa);
  const etOrden = ETAPAS.concat(ETAPAS_FIN).filter(e => m.has(e)).concat([...m.keys()].filter(e => !ETAPAS.includes(e) && !ETAPAS_FIN.includes(e)));
  // embudo acumulado: llegaron a la etapa o a una posterior (desistidos/retirados aparte)
  const enProceso = o.filter(x => x.i >= 0);
  const primera = Math.min(...enProceso.map(x => x.i));
  // solo las etapas que el sistema académico usa (las que tienen al menos una oportunidad hoy)
  const usadas = new Set(enProceso.map(x => x.etapa));
  const pasos = ETAPAS.slice(isFinite(primera) ? primera : 0).filter(e => usadas.has(e)).map(e => [e, enProceso.filter(x => x.i >= idx(e)).length]);
  const base = pasos.length ? pasos[0][1] : 0;
  const fin = o.filter(x => ETAPAS_FIN.includes(x.etapa)).length, sinE = o.filter(x => x.i < 0 && !ETAPAS_FIN.includes(x.etapa)).length;
  return { o, N, idx, adm, mat, pinOk, m, etOrden, enProceso, pasos, base, fin, sinE, etapas: pasos.map(p => p[0]) };
}

return { INST, INICIO_LLAMADAS, CONV, CALIF, ETAPAS, ETAPAS_FIN, PROG_OFICIAL, progOficial, D, P, fmt, pct, fp, clean, pd, ymd, dm, median, fh, count, sorted,
  semH, semD, cargar, filtrados, fuenteLead, normFranja, comparativo, MIN_CMP, admision };
})();

// Carga las partes pedidas: IUSH.cargar('pauta'), IUSH.cargar('sem') o IUSH.cargar('pauta', 'sem')
function cargar(...partes){ return Promise.all(partes.map(p => (p === 'pauta' ? pauta : sem).cargar())) }
return { util, pauta, sem, cargar };
})();
