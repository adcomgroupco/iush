/* Gestión comercial de IUSH: filtros y render. La lectura y los cálculos están en datos-iush.js; la capa visual, en assets/ds. */
const SEM = IUSH.sem;
const { INST, INICIO_LLAMADAS, ETAPAS, ETAPAS_FIN, progOficial, D, P, fmt, pct, fp, pd, ymd, dm, median, fh, count, sorted, semH, semD, fuenteLead, normFranja, filtrados: filtraLeads, admision, MIN_CMP } = SEM;
const { esc } = IUSH.util;
const AC = ADC.c;
// Series: azul = Meta, verde = estado correcto, naranja = atención (el sistema no trae un naranja de serie)
const C = { azul: AC.meta, naranja: '#d9742b', verde: AC.ok, gris: AC.otro, grisO: AC.sec };
const COL = { sin: C.naranja, corta: C.azul, conv: C.verde, acc: C.naranja };
const COL_ETAPA = { 'Interés confirmado': AC.borde, 'Preinscrito': AC.otro, 'Generó factura': AC.organico, 'PIN habilitado': '#8da3e0',
  'Inscrito': AC.meta, 'Preadmitido': '#5cb98a', 'Admitido': '#2f9e5f', 'Matriculado': AC.ok, 'Desistido': C.naranja, 'Retirado': C.naranja };
const colorDe = mapa => k => { for (const [re, c] of mapa) if (re.test(k)) return c; return C.azul; };
const COLOR_PRIMERA = colorDe([[/15 min|15 a 60/, C.verde], [/Más de 24/, C.naranja], [/Sin llamada/, C.gris]]);
const COLOR_RES = colorDe([[/^Sí|^Tal vez/, C.verde], [/No contesta|no efectiva/i, C.naranja]]);
const COLOR_ESTADO = colorDe([[/No contactable/, C.naranja], [/Descartado/, C.grisO], [/^Nuevo/, C.gris]]);
const COLOR_NIVEL = colorDe([[/Alto/, C.verde], [/Bajo/, C.naranja]]);
const COLOR_PIN = colorDe([[/Pagado/, C.verde], [/Pendiente/, C.naranja], [/Sin dato/, C.gris]]);
const COL_FUENTE = colorDe([[/Meta/, AC.meta], [/Google/, AC.google], [/^Web/, AC.tiktok], [/Sistema académico/, AC.organico], [/./, C.gris]]);
const charts = {};

const fail = msg => { document.getElementById('ld-msg').textContent = msg };
IUSH.cargar('sem').then(() => { initUI(); document.getElementById('loading').style.display = 'none' }).catch(e => { console.error(e); fail(e.message) });

/* ---------- filtros ---------- */
function initUI() {
  const fill = (id, vals) => { const s = document.getElementById(id); vals.forEach(v => { const o = document.createElement('option'); o.value = o.textContent = v; s.appendChild(o); }); };
  const byN = m => [...m.entries()].sort((a, b) => b[1] - a[1]).map(e => e[0]);
  fill('f-origen', byN(count(D.leads, l => fuenteLead(l))));
  fill('f-prog', [...new Set(D.leads.map(l => l.prog))].sort((a, b) => a.localeCompare(b, 'es')));
  fill('f-own', ['Sin asesor (IA)'].concat([...new Set(D.leads.map(l => l.asesor).filter(Boolean))].sort()));
  const q = document.getElementById('quick');
  [['7 días', 7], ['14 días', 14], ['30 días', 30], ['Todo', 0]].forEach(([t, d]) => {
    const b = document.createElement('button'); b.className = 'qbtn'; b.textContent = t; b.onclick = () => quick(d, b); q.appendChild(b);
  });
  ['nA', 'nR', 'sA', 'sR'].forEach(k => document.getElementById('p-' + k).value = P[k]);
  const u = D.upd ? D.upd.replace(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}:\d{2}).*/, '$3/$2/$1 $4') : '—';
  document.getElementById('last-upd').textContent = 'Datos del CRM al ' + u;
  document.getElementById('last-upd-side').textContent = u;
  // desde el Resumen llegan las fechas por la URL
  const qs = new URLSearchParams(location.search);
  if (qs.get('desde') && qs.get('hasta')) {
    document.getElementById('f-desde').value = qs.get('desde'); document.getElementById('f-hasta').value = qs.get('hasta');
    document.querySelectorAll('#quick .qbtn').forEach(b => b.classList.remove('on'));
    render();
  } else quick(0, q.lastChild);
}
function quick(d, btn) {
  document.querySelectorAll('#quick .qbtn').forEach(b => b.classList.toggle('on', b === btn));
  const min = D.leads.reduce((m, l) => l.cre < m ? l.cre : m, new Date());
  const hoy = new Date();
  const desde = d ? new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - d + 1) : min;
  document.getElementById('f-desde').value = ymd(desde);
  document.getElementById('f-hasta').value = ymd(hoy);
  render();
}
function onDate() { document.querySelectorAll('#quick .qbtn').forEach(b => b.classList.remove('on')); render(); }
function resetFilters() { ['f-origen', 'f-prog', 'f-own'].forEach(id => document.getElementById(id).value = ''); quick(0, document.getElementById('quick').lastChild); }
function onPar() {
  ['nA', 'nR', 'sA', 'sR'].forEach(k => { const v = +document.getElementById('p-' + k).value; if (v > 0) P[k] = v; });
  if (P.nR <= P.nA) P.nR = P.nA + 1; if (P.sR <= P.sA) P.sR = P.sA + 1;
  ['nA', 'nR', 'sA', 'sR'].forEach(k => document.getElementById('p-' + k).value = P[k]);
  try { localStorage.setItem('iush-sem', JSON.stringify(P)); } catch (e) {}
  render();
}
function filtrados() {
  const d1 = document.getElementById('f-desde').value, d2 = document.getElementById('f-hasta').value;
  document.getElementById('rango-note').textContent = (d1 && d2) ? 'registros creados del ' + d1.split('-').reverse().join('/') + ' al ' + d2.split('-').reverse().join('/') : '';
  return filtraLeads({ desde: d1, hasta: d2, origen: document.getElementById('f-origen').value, prog: document.getElementById('f-prog').value, own: document.getElementById('f-own').value });
}

/* ---------- componentes ---------- */
function kpi(label, value, sub, cls) {
  return `<div class="card kpi-card ${cls || ''}"><div class="kpi-label">${label}</div><div class="kpi-value">${value}</div>${sub ? `<div class="kpi-sub">${sub}</div>` : ''}</div>`;
}
function barList(id, entries, opts) {
  opts = opts || {};
  const tot = opts.total || entries.reduce((s, e) => s + e[1], 0);
  const max = Math.max(1, ...entries.map(e => e[1]));
  const el = document.getElementById(id);
  if (!entries.length) { el.innerHTML = '<div class="bl-empty">Sin datos en el filtro</div>'; return; }
  el.innerHTML = entries.map(([k, n]) => `<div class="bl-row" title="${esc(k)}: ${fmt(n)} (${fp(n, tot)})"><div class="bl-lbl">${esc(k)}</div>
    <div class="bl-track"><div class="bl-fill" style="width:${(100 * n / max).toFixed(1)}%;background:${typeof opts.color === 'function' ? opts.color(k) : (opts.color || C.azul)}"></div></div>
    <div class="bl-n"><b>${fmt(n)}</b><span>${fp(n, tot)}</span></div></div>`).join('');
}
function stack(v, a, r) {
  const t = v + a + r; if (!t) return '<span class="t-mute">—</span>';
  return `<span class="stack" title="Verde ${v} · Amarillo ${a} · Rojo ${r}"><i class="v" style="width:${100 * v / t}%"></i><i class="a" style="width:${100 * a / t}%"></i><i class="r" style="width:${100 * r / t}%"></i></span>
    <span class="sem-n"><span class="c-v">${v}</span> · <span class="c-a">${a}</span> · <span class="c-r">${r}</span></span>`;
}
function chart(id, cfg) { if (charts[id]) charts[id].destroy(); charts[id] = new Chart(document.getElementById(id), cfg); }
function barCfg(labels, sets, stacked) {
  return {
    type: 'bar', data: { labels, datasets: sets.map(s => Object.assign({ borderRadius: 3, borderSkipped: 'start', borderColor: AC.papel, borderWidth: stacked ? { top: 1 } : 0, maxBarThickness: 28 }, s)) },
    options: {
      maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false },
      plugins: { legend: { position: 'bottom' },
        tooltip: { callbacks: { label: c => ' ' + c.dataset.label + ': ' + fmt(c.parsed.y) } } },
      scales: { x: { stacked, grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true } },
        y: { stacked, beginAtZero: true, border: { display: false }, ticks: { maxTicksLimit: 5, precision: 0 } } }
    }
  };
}

/* ---------- render ---------- */
function render() {
  if (!D.leads.length) return;
  ['nA', 'sA'].forEach(k => document.getElementById('lbl-' + k).textContent = P[k]);
  const L = filtrados();
  const n = L.length;
  const llam = L.filter(l => l.llamado), conv = L.filter(l => l.conversacion), cal = L.filter(l => l.calificado);
  const tra = L.filter(l => l.transferido), con = L.filter(l => l.contactado), cvt = L.filter(l => l.transferido && l.conv);
  const sinC = L.filter(l => l.sinContacto);
  const rojos = sinC.filter(l => semH(l.hAsig) === 'r').length;

  const ban = document.getElementById('banner');
  ban.classList.toggle('on', rojos > 0);
  ban.innerHTML = rojos ? `<b>${fmt(rojos)} registros calificados por la IA llevan ${P.nR} h o más asignados sin contacto del asesor.</b> Ver la sección Asesores.` : '';

  document.getElementById('kpi-grid').innerHTML =
    kpi('Registros', fmt(n), 'creados en el periodo') +
    kpi('Llamados por la IA', fmt(llam.length), fp(llam.length, n) + ' de los registros') +
    kpi('Conversación con la IA', fmt(conv.length), fp(conv.length, llam.length) + ' de los llamados') +
    kpi('Calificados por la IA', fmt(cal.length), fp(cal.length, conv.length) + ' de las conversaciones') +
    kpi('Contactados por asesor', fmt(con.length), fp(con.length, tra.length) + ' de ' + fmt(tra.length) + ' asignados') +
    kpi('Sin contacto del asesor', fmt(sinC.length), `<span class="c-r">${fmt(rojos)} en rojo</span> (≥ ${P.nR} h)`, rojos ? 'k-r' : '');

  const pasos = [
    ['Registros', n, 'llegan al CRM'], ['Llamados por la IA', llam.length, 'al menos un intento'],
    ['Conversación con la IA', conv.length, 'contestó y respondió'], ['Calificados por la IA', cal.length, 'sí o tal vez'],
    ['Asignados a asesor', tra.length, 'pasan a comercial'], ['Contactados por asesor', con.length, 'primer contacto hecho'],
    ['Pasan a aspirante', cvt.length, 'de los asignados']];
  document.getElementById('embudo').innerHTML =
    `<div class="sf-row fun-row sf-head"><div>Paso</div><div>Registros</div><div class="sf-r">% del total</div><div class="sf-r">% del paso anterior</div></div>` +
    pasos.map((p, i) => `<div class="sf-row fun-row"><div class="sf-lbl">${p[0]}<small>${p[2]}</small></div>
      <div class="sf-bar"><div class="f-track"><div class="f-fill ${i >= 4 ? 'dark' : ''}" style="width:${n ? (100 * p[1] / n).toFixed(1) : 0}%"></div></div><span class="${i >= 4 && n && p[1] / n > .12 ? 'on-dark' : ''}"><b>${fmt(p[1])}</b></span></div>
      <div class="sf-r">${fp(p[1], n)}</div><div class="sf-r">${i ? fp(p[1], pasos[i - 1][1]) : '—'}</div></div>`).join('');

  renderIA(L);
  renderPerfil(L);
  renderAsesores(L);
  renderAdmisiones();
  renderCmp();
}

function renderIA(L) {
  const calls = L.flatMap(l => l.calls);
  const c0 = calls.filter(c => !c.dur).length, c30 = calls.filter(c => c.dur >= 30).length, c1 = calls.length - c0 - c30;
  const llam = L.filter(l => l.calls.length);
  const base = L.filter(l => l.cre >= INICIO_LLAMADAS);
  const conPrimera = base.filter(l => l.primera);
  const tiempos = conPrimera.map(l => Math.max(0, (l.primera - l.cre) / 36e5));
  const en1h = tiempos.filter(h => h < 1).length;
  const reactL = L.filter(l => l.reactivado);
  const react = reactL.length, reactCal = reactL.filter(l => l.calificado).length;
  document.getElementById('kpi-ia').innerHTML =
    kpi('Llamadas de la IA', fmt(calls.length), fmt(llam.length) + ' registros llamados') +
    kpi('Llamadas por registro', llam.length ? (calls.length / llam.length).toFixed(1).replace('.', ',') : '—', 'promedio entre los llamados') +
    kpi('Contestadas', fp(calls.length - c0, calls.length), fmt(calls.length - c0) + ' con duración mayor a 0 s') +
    kpi('Con conversación', fp(c30, calls.length), fmt(c30) + ' de 30 s o más') +
    kpi('Primera llamada', fh(median(tiempos)), 'mediana desde la creación · ' + fp(en1h, tiempos.length) + ' en menos de 1 h') +
    kpi('Volvieron a la cola de la IA', fmt(react), 'se registraron de nuevo después de agotar intentos · ' +
      fmt(reactCal) + (reactCal === 1 ? ' calificado' : ' calificados') + ' en el segundo ciclo');

  // por día
  const dias = new Map();
  calls.forEach(c => { const k = ymd(c.t); const o = dias.get(k) || { s: 0, c: 0, v: 0 }; if (!c.dur) o.s++; else if (c.dur < 30) o.c++; else o.v++; dias.set(k, o); });
  const ks = [...dias.keys()].sort();
  const sets = (get, labels) => [
    { label: 'Sin respuesta (0 s)', data: labels.map(k => get(k).s), backgroundColor: COL.sin },
    { label: 'Corta (1–29 s)', data: labels.map(k => get(k).c), backgroundColor: COL.corta },
    { label: 'Conversación (30 s o más)', data: labels.map(k => get(k).v), backgroundColor: COL.conv }];
  chart('ch-dia', barCfg(ks.map(k => k.slice(8) + '/' + +k.slice(5, 7)), sets(k => dias.get(k), ks), true));
  // por hora
  const hrs = Array.from({ length: 24 }, () => ({ s: 0, c: 0, v: 0 }));
  calls.forEach(c => { const o = hrs[c.t.getHours()]; if (!c.dur) o.s++; else if (c.dur < 30) o.c++; else o.v++; });
  const hk = hrs.map((o, i) => i).filter(i => hrs[i].s + hrs[i].c + hrs[i].v > 0);
  const cfgH = barCfg(hk.map(i => i + 'h'), sets(i => hrs[i], hk), true);
  cfgH.options.plugins.tooltip.callbacks.footer = items => { const i = hk[items[0].dataIndex], o = hrs[i], t = o.s + o.c + o.v; return 'Con conversación: ' + fp(o.v, t); };
  chart('ch-hora', cfgH);

  // primera llamada
  const bk = [['Menos de 15 min', 0, .25], ['15 a 60 min', .25, 1], ['1 a 6 h', 1, 6], ['6 a 24 h', 6, 24], ['Más de 24 h', 24, 1e9]];
  const ent = bk.map(([k, a, b]) => [k, tiempos.filter(h => h >= a && h < b).length]);
  ent.push(['Sin llamada registrada', base.length - conPrimera.length]);
  document.getElementById('n-primera').textContent = fmt(base.length) + ' registros creados desde el 4-nov';
  barList('bl-primera', ent, { total: base.length, color: COLOR_PRIMERA });
  barList('bl-res', sorted(count(L.filter(l => l.res), l => l.res)), { total: L.length, color: COLOR_RES });
  barList('bl-int', [...count(L, l => l.intentos ? (l.intentos >= 5 ? '5 o más' : l.intentos + (l.intentos === 1 ? ' intento' : ' intentos')) : 'Sin intentos').entries()]
    .sort((a, b) => a[0].localeCompare(b[0])), { total: L.length });
  const ia = L.filter(l => !l.transferido);
  barList('bl-estado-ia', sorted(count(ia, l => (l.estado || 'Sin estado') + (l.detalle ? ' · ' + l.detalle : ''))), { total: ia.length, color: COLOR_ESTADO });
}

function renderPerfil(L) {
  const conv = L.filter(l => l.conversacion);
  // Orden por nivel de interés (Alto → Medio → Bajo), no por cantidad
  const ORDEN_NIVEL = ['Alto', 'Medio', 'Bajo'];
  barList('bl-nivel', [...count(conv.filter(l => l.nivel), l => l.nivel).entries()]
    .sort((a, b) => (ORDEN_NIVEL.indexOf(a[0]) + 1 || 99) - (ORDEN_NIVEL.indexOf(b[0]) + 1 || 99)), { color: COLOR_NIVEL });
  barList('bl-duda', sorted(count(conv.filter(l => l.duda), l => l.duda)).slice(0, 8));
  barList('bl-motivo', sorted(count(L.filter(l => l.motivo), l => l.motivo)), { color: C.naranja });
  barList('bl-franja', sorted(count(L.filter(l => l.franja), l => normFranja(l.franja))).slice(0, 6));
  renderTablaGrupo(L);
}
let lastL = [];
function renderTablaGrupo(L) {
  if (L) lastL = L; L = lastL;
  const g = document.getElementById('f-grupo').value;
  const key = l => g === 'prog' ? l.prog : g === 'camp' ? l.camp : fuenteLead(l);
  const m = new Map();
  L.forEach(l => { const k = key(l); const o = m.get(k) || { n: 0, ll: 0, cv: 0, ca: 0, tr: 0, co: 0, cn: 0 };
    o.n++; if (l.llamado) o.ll++; if (l.conversacion) o.cv++; if (l.calificado) o.ca++; if (l.transferido) o.tr++; if (l.contactado) o.co++; if (l.conv) o.cn++; m.set(k, o); });
  const rows = [...m.entries()].sort((a, b) => b[1].n - a[1].n);
  const T = rows.reduce((t, [, o]) => { Object.keys(o).forEach(k => t[k] = (t[k] || 0) + o[k]); return t; }, {});
  const tr = (k, o, cls) => `<tr class="${cls || ''}"><td>${esc(k)}</td><td class="r">${fmt(o.n)}</td><td class="r">${fmt(o.ll)}</td>
    <td class="r grp">${fmt(o.cv)}</td><td class="r">${fp(o.cv, o.ll)}</td><td class="r grp">${fmt(o.ca)}</td><td class="r">${fp(o.ca, o.cv)}</td>
    <td class="r grp">${fmt(o.tr)}</td><td class="r">${fmt(o.co)}</td><td class="r">${fp(o.co, o.tr)}</td><td class="r grp">${fmt(o.cn)}</td></tr>`;
  document.getElementById('t-grupo').innerHTML = `<thead><tr><th>${g === 'prog' ? 'Programa' : g === 'camp' ? 'Campaña' : 'Origen'}</th><th class="r">Registros</th><th class="r">Llamados IA</th>
    <th class="r grp">Conversación</th><th class="r">%</th><th class="r grp">Calificados</th><th class="r">%</th>
    <th class="r grp">Asignados</th><th class="r">Contactados asesor</th><th class="r">%</th><th class="r grp">Convertidos</th></tr></thead>
    <tbody>${rows.map(([k, o]) => tr(k, o)).join('')}${tr('Total', T, 'tr-total')}</tbody>`;
}

function renderAsesores(L) {
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const tra = L.filter(l => l.transferido && l.asesor);
  const ids = new Set(L.map(l => l.id));
  const tasks = D.tasks.filter(t => ids.has(t.lead));
  const done = t => /complet/i.test(t.estado);
  const venc = t => !done(t) && t.due && t.due < hoy;
  const ases = [...new Set(tra.map(l => l.asesor).concat(tasks.map(t => t.owner).filter(o => o && o !== INST)))].sort();
  const sinC = L.filter(l => l.sinContacto), seg = L.filter(l => l.seguimiento);
  const tiemposC = L.filter(l => l.tContacto && l.tAsig && l.tContacto >= l.tAsig).map(l => (l.tContacto - l.tAsig) / 36e5);
  const sv = sinC.map(l => semH(l.hAsig));
  const vencidas = tasks.filter(venc).length;
  document.getElementById('kpi-ase').innerHTML =
    kpi('Asignados a asesores', fmt(tra.length), 'otros ' + fmt(L.filter(l => l.asesorEnIA).length) + ' con asesor siguen en gestión de la IA') +
    kpi('Contactados', fmt(tra.filter(l => l.contactado).length), fp(tra.filter(l => l.contactado).length, tra.length) + ' de los asignados') +
    kpi('Sin contacto', fmt(sinC.length), `<span class="c-v">${sv.filter(x => x === 'v').length}</span> · <span class="c-a">${sv.filter(x => x === 'a').length}</span> · <span class="c-r">${sv.filter(x => x === 'r').length}</span> (verde · amarillo · rojo)`, sv.includes('r') ? 'k-r' : '') +
    kpi('Tiempo al primer contacto', fh(median(tiemposC)), 'mediana · ' + fmt(tiemposC.length) + ' registros con ambas horas') +
    kpi('En seguimiento', fmt(seg.length), 'contactados, sin convertir ni descartar') +
    kpi('Tareas vencidas', fmt(vencidas), 'de ' + fmt(tasks.filter(t => !done(t)).length) + ' tareas pendientes', vencidas ? 'k-a' : '');

  const rows = ases.map(a => {
    const mine = tra.filter(l => l.asesor === a);
    const sc = mine.filter(l => l.sinContacto).map(l => semH(l.hAsig));
    const sg = mine.filter(l => l.seguimiento).map(l => isNaN(l.dMov) ? 'r' : semD(l.dMov));
    const tc = mine.filter(l => l.tContacto && l.tAsig && l.tContacto >= l.tAsig).map(l => (l.tContacto - l.tAsig) / 36e5);
    const tk = tasks.filter(t => t.owner === a);
    const c = s => [s.filter(x => x === 'v').length, s.filter(x => x === 'a').length, s.filter(x => x === 'r').length];
    const vieja = mine.filter(l => l.sinContacto).reduce((m, l) => Math.max(m, l.hAsig || 0), 0);
    return { a, n: mine.length, co: mine.filter(l => l.contactado).length, sc: c(sc), sg: c(sg), tc: median(tc),
      tt: tk.length, td: tk.filter(done).length, tp: tk.filter(t => !done(t)).length, tv: tk.filter(venc).length,
      cn: mine.filter(l => l.conv).length, vieja };
  });
  const sumc = (k, i) => rows.reduce((s, r) => s + r[k][i], 0);
  const T = { a: 'Total', n: tra.length, co: tra.filter(l => l.contactado).length, sc: [0, 1, 2].map(i => sumc('sc', i)), sg: [0, 1, 2].map(i => sumc('sg', i)),
    tc: median(tiemposC), tt: rows.reduce((s, r) => s + r.tt, 0), td: rows.reduce((s, r) => s + r.td, 0), tp: rows.reduce((s, r) => s + r.tp, 0),
    tv: rows.reduce((s, r) => s + r.tv, 0), cn: tra.filter(l => l.conv).length, vieja: rows.reduce((m, r) => Math.max(m, r.vieja), 0) };
  const tr = (r, cls) => `<tr class="${cls || ''}"><td>${esc(r.a)}</td><td class="r">${fmt(r.n)}</td><td class="r">${fmt(r.co)}</td><td class="r">${fp(r.co, r.n)}</td>
    <td class="grp">${stack(...r.sc)}</td><td class="r">${r.sc[0] + r.sc[1] + r.sc[2] ? fh(r.vieja) : '—'}</td>
    <td class="grp">${stack(...r.sg)}</td><td class="r grp">${fh(r.tc)}</td>
    <td class="r grp">${fmt(r.tt)}</td><td class="r">${fmt(r.td)}</td><td class="r">${fmt(r.tp)}</td><td class="r ${r.tv ? 'c-r' : ''}">${fmt(r.tv)}</td>
    <td class="r grp">${fmt(r.cn)}</td></tr>`;
  document.getElementById('t-ase').innerHTML = `<thead><tr><th>Asesor</th><th class="r">Asignados</th><th class="r">Contactados</th><th class="r">%</th>
    <th class="grp">Sin contacto (por horas desde la asignación)</th><th class="r">Más antiguo</th><th class="grp">En seguimiento (por días sin movimiento)</th>
    <th class="r grp">Mediana al 1.er contacto</th><th class="r grp">Tareas</th><th class="r">Completadas</th><th class="r">Pendientes</th><th class="r">Vencidas</th><th class="r grp">Convertidos</th></tr></thead>
    <tbody>${rows.map(r => tr(r)).join('')}${tr(T, 'tr-total')}</tbody>`;

  // asignados por día
  const dias = new Map();
  tra.filter(l => l.tAsig).forEach(l => { const k = ymd(l.tAsig); const o = dias.get(k) || { c: 0, s: 0 }; if (l.contactado) o.c++; else o.s++; dias.set(k, o); });
  const ks = [...dias.keys()].sort();
  chart('ch-asig', barCfg(ks.map(k => k.slice(8) + '/' + +k.slice(5, 7)), [
    { label: 'Ya contactados por el asesor', data: ks.map(k => dias.get(k).c), backgroundColor: C.verde },
    { label: 'Sin contacto del asesor', data: ks.map(k => dias.get(k).s), backgroundColor: COL.acc }], true));

  // tareas por tipo
  const tipos = [...new Set(tasks.map(t => t.tipo || 'Otra'))];
  const tt = tipos.map(tp => { const x = tasks.filter(t => (t.tipo || 'Otra') === tp); return [tp, x.length, x.filter(done).length, x.filter(t => !done(t)).length, x.filter(venc).length]; })
    .sort((a, b) => b[1] - a[1]);
  document.getElementById('t-tareas').innerHTML = `<thead><tr><th>Tipo</th><th class="r">Total</th><th class="r">Completadas</th><th class="r">Pendientes</th><th class="r">Vencidas</th></tr></thead>
    <tbody>${tt.map(r => `<tr><td>${esc(r[0])}</td><td class="r">${fmt(r[1])}</td><td class="r">${fmt(r[2])}</td><td class="r">${fmt(r[3])}</td><td class="r ${r[4] ? 'c-r' : ''}">${fmt(r[4])}</td></tr>`).join('')}</tbody>`;
}

// Fuente de un posible aspirante: el origen del registro. Solo en tráfico pago se agrega el medio (Meta / Google);
// en los demás el "detalle del origen" no aporta (y en Web llega mal como "Sistema académico").
function torta(id, entries, vacio) {
  const tot = entries.reduce((s, e) => s + e[1], 0);
  const el = document.getElementById(id);
  if (!tot) { if (charts[id]) { charts[id].destroy(); delete charts[id]; } el.parentNode.dataset.vacio = vacio; return; }
  chart(id, { type: 'doughnut', data: { labels: entries.map(e => `${e[0]}: ${fmt(e[1])} (${fp(e[1], tot)})`),
      datasets: [{ data: entries.map(e => e[1]), backgroundColor: entries.map(e => COL_FUENTE(e[0])), borderColor: AC.papel, borderWidth: 2 }] },
    options: { maintainAspectRatio: false, animation: false, cutout: '58%',
      plugins: { legend: { position: 'right' },
        tooltip: { callbacks: { label: c => ' ' + c.label } } } } });
}

// Embudo acumulado de admisión abierto por la fuente del posible aspirante de origen
let ADM = null;
const MUESTRA_MIN = 10;
function renderFunFuente() {
  if (!ADM) return;
  const modo = document.getElementById('f-fuente-adm').value;
  const keyLead = l => modo === 'entero' ? (l.entero || 'Sin dato') : fuenteLead(l);
  const fuente = x => x.lead ? keyLead(x.lead) : 'Sin posible aspirante en el CRM';
  const et = ADM.etapas, idx = ADM.idx;
  // posibles aspirantes por fuente (todos los del CRM, como las oportunidades: sin los filtros de arriba)
  const leadsBy = count(D.leads, keyLead);
  // una fila por persona: si un aspirante tiene varias oportunidades se toma la más avanzada
  const porPersona = new Map();
  ADM.enProceso.forEach((x, j) => { const k = x.idAsp || ('sin-' + j); const p = porPersona.get(k); if (!p || x.i > p.i) porPersona.set(k, x); });
  const personas = [...porPersona.values()];
  const grupos = new Map([...leadsBy.keys()].map(k => [k, []]));
  personas.forEach(x => { const k = fuente(x); (grupos.get(k) || grupos.set(k, []).get(k)).push(x); });
  const filas = [...grupos.entries()].sort((a, b) => (a[0] === 'Sin dato') - (b[0] === 'Sin dato') || b[1].length - a[1].length ||
    (leadsBy.get(b[0]) || 0) - (leadsBy.get(a[0]) || 0)).concat([['Total', personas]]);
  const colorConv = (c, gris) => gris ? 't-mute' : c >= 70 ? 'c-v' : c >= 40 ? '' : 'c-r';
  document.getElementById('t-fun-fuente').innerHTML = `<thead><tr><th>${modo === 'entero' ? '¿Cómo te enteraste?' : 'Fuente (origen del registro)'}</th>` +
    `<th class="r grp">Posibles aspirantes</th><th class="r grp">${esc(et[0] || '')}</th><th class="r">% de posibles aspirantes</th>` +
    et.slice(1).map(e => `<th class="r grp">${esc(e)}</th><th class="r">% paso</th>`).join('') +
    `<th class="r grp">De ${esc(et[0] || '')} a ${esc(et[et.length - 1] || '')}</th><th class="r">Peso en admisiones</th></tr></thead><tbody>` +
    filas.map(([k, xs]) => {
      const tot = k === 'Total';
      const nL = tot ? D.leads.length : (leadsBy.get(k) || 0);
      const n = et.map(e => xs.filter(x => x.i >= idx(e)).length);
      const chica = !tot && xs.length < MUESTRA_MIN;
      const pL = pct(n[0], nL);
      return `<tr class="${tot ? 'tr-total' : ''}"><td>${esc(k)}</td>` +
        `<td class="r grp">${nL ? fmt(nL) : '<span class="t-mute">—</span>'}</td>` +
        `<td class="r grp"><b>${fmt(n[0])}</b></td><td class="r">${nL ? `<span class="${n[0] ? '' : 'c-r'}">${pL < 1 && n[0] ? pL.toFixed(2).replace('.', ',') + ' %' : fp(n[0], nL)}</span>` : '—'}</td>` +
        n.slice(1).map((v, j) => `<td class="r grp">${fmt(v)}</td><td class="r"><span class="${n[j] ? colorConv(pct(v, n[j]), chica) : 't-mute'}">${n[j] ? fp(v, n[j]) : '—'}</span></td>`).join('') +
        `<td class="r grp">${n[0] ? fp(n[n.length - 1], n[0]) : '—'}</td><td class="r">${fp(xs.length, personas.length)}</td></tr>`;
    }).join('') + '</tbody>';
  const sinDato = personas.filter(x => fuente(x) === 'Sin dato').length;
  const dup = ADM.enProceso.length - personas.length;
  document.getElementById('fun-fuente-nota').innerHTML =
    `Cuenta personas, no oportunidades: ${fmt(personas.length)} personas con ${fmt(ADM.enProceso.length)} oportunidades` +
    (dup ? ` (hay aspirantes con más de una oportunidad; se toma la más avanzada). ` : '. ') +
    'Posibles aspirantes: todos los registros del CRM de esa fuente (sin los filtros de arriba). La oportunidad nace cuando el posible aspirante se convierte, ' +
    'así que "% de posibles aspirantes" es cuántos de esa fuente llegaron a admisiones. La fuente de cada oportunidad es la de su posible aspirante de origen. ' +
    '"% paso" = cuántas de la etapa anterior llegaron a esta: <span class="c-v">70 % o más</span> · entre 40 y 70 % · <span class="c-r">menos de 40 %</span>. ' +
    `Con menos de ${MUESTRA_MIN} oportunidades el porcentaje no es concluyente y se muestra en gris.` +
    (modo === 'origen' ? ' Ojo: los registros de "Sistema académico" los crea el mismo sistema cuando la persona ya se inscribió, por eso casi todos llegan a admisiones.' : '') +
    (modo === 'entero' && sinDato ? ` ${fmt(sinDato)} de ${fmt(personas.length)} personas no tienen "¿Cómo te enteraste?".` : '');
}

function renderAdmisiones() {
  const A = admision(), { o, N, idx, adm, mat, pinOk, m, etOrden, enProceso, pasos, base } = A;

  // KPIs
  document.getElementById('kpi-adm').innerHTML =
    kpi('Oportunidades', fmt(N), 'creadas por el sistema académico') +
    kpi('Admitidos', fmt(adm), fp(adm, N) + ' · incluye matriculados') +
    kpi('Matriculados', fmt(mat), fp(mat, N) + ' de las oportunidades') +
    kpi('PIN pagado o exento', fmt(pinOk), fp(pinOk, N) + ' de las oportunidades');

  // etapas en orden del proceso
  barList('bl-etapa', etOrden.map(e => [e, m.get(e)]), { total: N, color: k => COL_ETAPA[k] || C.gris });

  // embudo acumulado: llegaron a la etapa o a una posterior (desistidos/retirados aparte)
  document.getElementById('fun-adm').innerHTML =
    `<div class="fa-row fa-head"><div>Etapa</div><div>Llegaron</div><div class="sf-r">% del total</div><div class="sf-r">Conversión desde la anterior</div></div>` +
    pasos.map(([e, n], k) => {
      const conv = k ? pct(n, pasos[k - 1][1]) : NaN;
      return `<div class="fa-row"><div class="sf-lbl">${esc(e)}</div>
        <div class="fa-bar"><div class="fa-fill" style="width:${base ? (100 * n / base).toFixed(1) : 0}%;background:${COL_ETAPA[e] || C.gris}"></div><b>${fmt(n)}</b></div>
        <div class="sf-r">${fp(n, base)}</div>
        <div class="sf-r">${k ? `<span class="${conv >= 70 ? 'c-v' : conv >= 40 ? '' : 'c-r'}">${fp(n, pasos[k - 1][1])}</span>` : '—'}</div></div>`;
    }).join('');
  ADM = A;
  // tortas: fuente de todas las admisiones (oportunidades) y de las matrículas
  const fuenteOpp = x => x.lead ? fuenteLead(x.lead) : 'Sin posible aspirante en el CRM';
  const matr = o.filter(x => x.etapa === 'Matriculado');
  torta('ch-torta-adm', sorted(count(o, fuenteOpp)), 'Sin admisiones');
  torta('ch-torta-mat', sorted(count(matr, fuenteOpp)), 'Aún no hay matrículas');
  document.getElementById('n-torta-adm').textContent = fmt(N) + ' oportunidades';
  document.getElementById('n-torta-mat').textContent = matr.length ? fmt(matr.length) + (matr.length === 1 ? ' matrícula' : ' matrículas') : 'aún no hay matrículas';
  renderFunFuente();
  const { fin, sinE } = A;
  document.getElementById('fun-adm-nota').innerHTML = `Base: ${fmt(base)} oportunidades en proceso.` +
    (fin ? ` ${fmt(fin)} desistidas o retiradas no entran al embudo.` : ' No hay desistidas ni retiradas.') +
    (sinE ? ` ${fmt(sinE)} con una etapa fuera de la lista.` : '') +
    ' Conversión: <span class="c-v">70 % o más</span> · entre 40 y 70 % · <span class="c-r">menos de 40 %</span>.';

  // creadas por día, por etapa actual
  const dias = [...new Set(o.filter(x => x.cre).map(x => ymd(x.cre)))].sort();
  chart('ch-adm', barCfg(dias.map(k => k.slice(8) + '/' + +k.slice(5, 7)), etOrden.map(e => ({
    label: e, backgroundColor: COL_ETAPA[e] || C.gris,
    data: dias.map(k => o.filter(x => x.cre && ymd(x.cre) === k && x.etapa === e).length) })), true));

  // programa x etapa: embudo acumulado (llegaron a la etapa o más adelante) y % de paso desde la anterior
  const PROG_MIN = 5;
  const pm = new Map();
  o.forEach(x => { const k = x.progOf || (x.prog ? '⚠ ' + x.prog : 'Sin programa'); const r = pm.get(k) || { xs: [], raw: new Set() };
    r.xs.push(x); if (x.prog) r.raw.add(x.prog); pm.set(k, r); });
  const etP = pasos.map(p => p[0]);
  const embudo = xs => etP.map(e => xs.filter(x => x.i >= idx(e)).length);
  const convCls = (c, gris) => gris ? 't-mute' : c >= 70 ? 'c-v' : c >= 40 ? '' : 'c-r';
  const prow = [...pm.entries()].map(([k, r]) => [k, r, embudo(r.xs)])
    .sort((a, b) => (a[0] === 'Sin programa') - (b[0] === 'Sin programa') || b[2][0] - a[2][0] || b[1].xs.length - a[1].xs.length);
  const filaProg = (k, n, total, raw, tot) => {
    const chica = !tot && n[0] < PROG_MIN;
    return `<tr class="${tot ? 'tr-total' : ''}"><td>${k === 'Sin programa' ? '<span class="c-a">Sin programa</span>' : esc(k)}</td>` +
      n.map((v, j) => `<td class="r${j ? ' grp' : ''}">${v ? (tot ? fmt(v) : `<span class="cell" style="background:${COL_ETAPA[etP[j]] || C.gris}33">${fmt(v)}</span>`) : '<span class="t-mute">·</span>'}</td>` +
        (j ? `<td class="r">${n[j - 1] ? `<span class="${convCls(pct(v, n[j - 1]), chica)}">${fp(v, n[j - 1])}</span>` : '<span class="t-mute">—</span>'}</td>` : '')).join('') +
      `<td class="r grp">${n[0] ? `<span class="${convCls(pct(n[n.length - 1], n[0]), chica)}">${fp(n[n.length - 1], n[0])}</span>` : '<span class="t-mute">—</span>'}</td>` +
      `<td class="r grp"><b>${fmt(total)}</b></td>` +
      `<td class="grp raw">${tot ? '' : raw.size ? [...raw].map(x => esc(x)).join('<br>') : '<span class="t-mute">(vacío)</span>'}</td></tr>`;
  };
  document.getElementById('t-adm-prog').innerHTML = `<thead><tr><th>Programa</th>` +
    etP.map((e, j) => `<th class="r${j ? ' grp' : ''}">${esc(e)}</th>` + (j ? '<th class="r">% paso</th>' : '')).join('') +
    `<th class="r grp">De ${esc(etP[0] || '')} a ${esc(etP[etP.length - 1] || '')}</th><th class="r grp">Oportunidades</th><th class="grp">Cómo llega del sistema académico</th></tr></thead><tbody>` +
    prow.map(([k, r, n]) => filaProg(k, n, r.xs.length, r.raw, false)).join('') +
    filaProg('Total', embudo(o), N, null, true) + '</tbody>';
  document.getElementById('adm-prog-nota').innerHTML =
    'Cada etapa cuenta las oportunidades que llegaron a ella o más adelante. "% paso" = cuántas de la etapa anterior llegaron a esta: ' +
    '<span class="c-v">70 % o más</span> · entre 40 y 70 % · <span class="c-r">menos de 40 %</span>. ' +
    `Con menos de ${PROG_MIN} oportunidades en la primera etapa el porcentaje no es concluyente y se muestra en gris. ` +
    '"Oportunidades" incluye las desistidas o retiradas, que no entran al embudo.';

  // PIN, origen, paso por IA
  barList('bl-pin', sorted(count(o, x => x.pin)), { total: N, color: COLOR_PIN });
  barList('bl-adm-origen', sorted(count(o, x => x.lead ? fuenteLead(x.lead) : 'Sin posible aspirante en el CRM')), { total: N,
    color: COL_FUENTE });
  const via = x => !x.lead ? 'Sin posible aspirante en el CRM' : x.lead.transferido ? 'Calificado por la IA y asignado a asesor'
    : x.lead.llamado ? 'Llamado por la IA, sin calificar' : 'No pasó por la IA';
  barList('bl-adm-ia', ['Calificado por la IA y asignado a asesor', 'Llamado por la IA, sin calificar', 'No pasó por la IA', 'Sin posible aspirante en el CRM']
    .map(k => [k, o.filter(x => via(x) === k).length]).filter(e => e[1]), { total: N,
    color: colorDe([[/^Calificado/, C.verde], [/^Llamado/, C.azul], [/No pasó|Sin posible/, C.gris]]) });
}


/* ---------- comparativo de inscritos 2027-1 vs 2026-1 (pestaña COMPARATIVO_INSCRITOS; el cálculo está en datos-iush.js) ---------- */
function renderCmp() {
  const box = document.getElementById('cmp-ins');
  if (!D.cmp) { box.innerHTML = '<div class="foot-note">No se pudo cargar el comparativo de inscritos (pestaña COMPARATIVO_INSCRITOS): ' + esc(D.cmpError) + '</div>'; return; }
  const { W, cur, dif, ult, kFeb, b0, b1, vr } = D.cmp;
  const fv = (a, b) => b ? ((a / b - 1) * 100).toFixed(1).replace('.', ',') + ' %' : '—';
  const sg = v => (v > 0 ? '+' : '') + fmt(v);
  document.getElementById('kpi-cmp').innerHTML =
    kpi('Inscritos 2027-1 a hoy', fmt(cur.a1), 'CRM, desde el inicio del periodo') +
    kpi('2026-1 al mismo día', fmt(cur.hoy0), 'SIGMA, 52 semanas antes') +
    kpi('Diferencia', sg(dif), fv(cur.a1, cur.hoy0) + (dif >= 0 ? ' por encima' : ' por debajo'), dif >= 0 ? '' : 'k-r') +
    (ult ? kpi('Última semana cerrada', fmt(ult.s1) + ' vs ' + fmt(ult.s0), 'semana ' + ult.n + ' (' + dm(ult.ini) + ') · ' + fv(ult.s1, ult.s0)) : '');
  const lab = W.map(w => 'S' + w.n + ' · ' + dm(w.ini));
  const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  const COL0 = AC.otro, COL1 = AC.meta, OK = css('--est-ok-barra') || AC.ok, MAL = css('--est-mal-barra') || '#c2261c';
  const sem = barCfg(lab, [
    { label: '2026-1 (SIGMA)', backgroundColor: COL0, data: W.map(w => w.s0) },
    { label: '2027-1 (CRM)', backgroundColor: W.map(w => w.est === 'En curso' ? ADC.alpha(COL1, .5) : COL1), data: W.map(w => w.est === 'Futura' ? null : w.s1) }], false);
  sem.options.plugins.tooltip.callbacks.afterTitle = it => { const w = W[it[0].dataIndex]; return 'Año pasado: semana del ' + dm(w.ini0) + (w.est === 'En curso' ? ' · semana en curso (parcial)' : ''); };
  // etiquetas de datos encima de cada barra (no en semanas futuras de 2027-1 ni en ceros)
  const lblSem = { anchor: 'end', align: 'end', offset: 1, color: AC.sec, font: { size: 9 },
    display: x => x.dataset.data[x.dataIndex] != null && x.dataset.data[x.dataIndex] !== 0, formatter: v => fmt(v) };
  sem.data.datasets.forEach(d => { d.datalabels = lblSem; });
  sem.options.scales.y.grace = '10%';
  sem.plugins = [ChartDataLabels];
  chart('ch-cmp-sem', sem);
  // acumulado: barras (2026-1 gris, 2027-1 azul) y línea de variación acumulada en el eje derecho (%)
  const cv = i => vr[i] == null ? AC.sec : vr[i] >= 0 ? OK : MAL;
  const fP = v => (v >= 0 ? '+' : '') + v.toFixed(1).replace('.', ',') + ' %';
  const lblBar = { anchor: 'end', align: 'end', offset: 1, color: AC.sec, font: { size: 9 },
    display: x => x.dataset.data[x.dataIndex] != null && W[x.dataIndex].est !== 'Futura', formatter: v => fmt(v) };
  const acu = barCfg(lab, [
    { type: 'line', label: 'Variación acumulada', data: vr, yAxisID: 'y2', borderColor: AC.sumi, backgroundColor: AC.sumi, borderWidth: 1.5,
      tension: .25, spanGaps: false, order: 0, pointRadius: 3.5, pointBackgroundColor: vr.map((_, i) => cv(i)), pointBorderColor: vr.map((_, i) => cv(i)),
      datalabels: { display: x => vr[x.dataIndex] != null, align: 'top', offset: 4, color: x => cv(x.dataIndex), font: { size: 10, weight: '600' }, formatter: fP } },
    { label: 'Acumulado 2026-1 (SIGMA)', backgroundColor: COL0, data: b0, order: 1, datalabels: lblBar },
    { label: 'Acumulado 2027-1 (CRM)', backgroundColor: W.map(w => w.est === 'En curso' ? ADC.alpha(COL1, .5) : COL1), data: b1, order: 1, datalabels: lblBar }], false);
  acu.options.scales.y.grace = '10%';
  acu.options.scales.y2 = { position: 'right', grid: { display: false }, border: { display: false }, grace: '15%',
    ticks: { callback: v => v + ' %' } };
  acu.options.plugins.tooltip.callbacks.label = c => ' ' + c.dataset.label + ': ' + (c.raw == null ? '—' : c.dataset.yAxisID === 'y2' ? fP(c.raw) : fmt(c.raw));
  acu.options.plugins.tooltip.callbacks.afterTitle = it => { const w = W[it[0].dataIndex]; return 'Año pasado: hasta la semana del ' + dm(w.ini0) + (w.est === 'En curso' ? ' · semana en curso: 2026-1 cortado al mismo día' : ''); };
  // línea vertical punteada entre la última semana de enero y la primera de febrero
  const marcaFeb = { id: 'marcaFeb', afterDatasetsDraw(ch) {
    if (!(kFeb > 0)) return;
    const x = (ch.scales.x.getPixelForValue(kFeb - 1) + ch.scales.x.getPixelForValue(kFeb)) / 2, a = ch.chartArea, g = ch.ctx;
    g.save(); g.strokeStyle = AC.sec; g.lineWidth = 1; g.setLineDash([4, 4]);
    g.beginPath(); g.moveTo(x, a.top); g.lineTo(x, a.bottom); g.stroke(); g.setLineDash([]);
    g.fillStyle = AC.sec; g.font = '11px Inter, system-ui, sans-serif'; g.textAlign = 'left'; g.fillText('Inicia proceso de febrero', x + 4, a.top + 10);
    g.restore(); } };
  acu.plugins = [ChartDataLabels, marcaFeb];
  chart('ch-cmp-acu', acu);
  document.getElementById('cmp-nota').innerHTML =
    '<b>2027-1:</b> oportunidades del CRM del periodo 20271 en etapa Inscrito, Admitido o Matriculado, por su fecha de inscripción (las inscritas antes del 19-oct-2026 quedan en la semana 1; las que no tienen fecha no se cuentan). ' +
    '<b>2026-1:</b> inscritos que reportó SIGMA para ese periodo (261), por fecha de inscripción. La barra clara es la semana en curso, todavía incompleta; la comparación a hoy corta el 2026-1 en el mismo día del año pasado. ' +
    '<b>Variación acumulada</b> (línea, eje derecho): acumulado 2027-1 contra el acumulado 2026-1 a la misma semana, <span class="c-v">verde</span> si vamos por encima y <span class="c-r">rojo</span> si vamos por debajo; sin % cuando 2026-1 tiene menos de ' + MIN_CMP + ' inscritos. ' +
    'Desde la semana del 1 de febrero empieza el segundo proceso de admisión: el acumulado y la variación vuelven a cero y cuentan solo lo inscrito desde febrero (la gráfica por semana no cambia). Las barras grises de 2026-1 siguen hasta abril como referencia de lo que viene. Matrículas: cuando IUSH envíe las fechas de matrícula de 2026-1.';
}
