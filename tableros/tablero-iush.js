/* Tablero de pauta de IUSH: filtros y render. La lectura y los cálculos están en datos-iush.js; la capa visual, en assets/ds. */

const { MESES, fCOP, fN, fP, div, fDate, days, addDays, weekStart, monthEnd, norm, esc, todayISO, cls, bgc, difCls } = IUSH.util;
const { META_PER, opt, CANALES, CANAL_LBL, HIST, SINPROG, nivOrd, RAW, METAS, FUE, PERIODOS, D, Z, NUM, add, M, entradas, metaMensual, filasRango, filasPauta, groupRows } = IUSH.pauta;
let SORT = {col: 'inv', dir: -1}, OPEN = {}, CHART_INV = null, CHART = null, CHART_MAT = null, CHART_FU = null, CHART_FU2 = null, QUICK = '', EVO = 'mes';

const fail = msg => { document.getElementById('ld-msg').textContent = msg };
IUSH.cargar('pauta').then(() => { prepare(); document.getElementById('loading').style.display = 'none' }).catch(e => fail(e.message));
function prepare(){
  const t = new Date().toLocaleString('es-CO', {day:'numeric', month:'short', hour:'2-digit', minute:'2-digit'});
  document.getElementById('last-upd').textContent = 'Datos cargados: ' + t;
  document.getElementById('last-upd-side').textContent = t;
  fill('f-nivel', [...new Set([...RAW.map(r => r.niv), ...METAS.map(m => m.niv)])].sort(nivOrd), document.getElementById('f-nivel').value);
  fill('f-medio', CANALES.filter(c => RAW.some(r => r.medio === c)), document.getElementById('f-medio').value, c => CANAL_LBL[c] || c);
  const q = [['sem','Esta semana'],['semAnt','Semana pasada'],['mes','Este mes']];
  document.getElementById('quick').innerHTML = q.map(([k,l]) => `<button class="qbtn" data-q="${k}" onclick="setQuick('${k}')">${l}</button>`).join('')
    + `<span class="f-sep"></span><button class="qbtn" data-mt onclick="toggleMetaTotal()" title="Meta total del periodo ${META_PER}; las fechas no cambian">Meta ${META_PER}</button>`;
  // desde el Resumen llegan las fechas, el nivel y el tipo de meta por la URL
  const qs = new URLSearchParams(location.search);
  if(qs.get('desde') && qs.get('hasta')){ document.getElementById('f-desde').value = qs.get('desde'); document.getElementById('f-hasta').value = qs.get('hasta'); QUICK = '';
    if(qs.get('nivel')) document.getElementById('f-nivel').value = qs.get('nivel'); if(qs.get('meta') === 'rango') opt.metaTotal = false }
  // con fechas libres (QUICK vacío) se respetan las que ya estén puestas
  if(!QUICK && document.getElementById('f-desde').value && document.getElementById('f-hasta').value){ cascade(); render() }
  else setQuick(QUICK || 'mes');
}

// ── Filtros ──────────────────────────────────────────────────────────────────
function fill(id, opts, sel, labelFn){ const el = document.getElementById(id), first = el.options[0].outerHTML;
  el.innerHTML = first + opts.map(o => `<option value="${esc(o)}"${o===sel?' selected':''}>${esc(labelFn ? labelFn(o) : o)}</option>`).join('');
  if(sel && !opts.includes(sel)) el.value = '' }
function setQuick(k){
  const hoy = todayISO(); let a, b = hoy;
  if(k === 'sem'){ a = weekStart(hoy) }
  else if(k === 'semAnt'){ a = addDays(weekStart(hoy), -7); b = addDays(a, 6) }
  else if(k === 'mes'){ a = hoy.slice(0,8) + '01' }
  else if(k === 'all'){ a = RAW.reduce((m, r) => r.d < m ? r.d : m, hoy) }
  else { const p = PERIODOS[k.slice(1)] || [hoy, hoy]; a = p[0]; b = p[1] < hoy ? p[1] : hoy }
  document.getElementById('f-desde').value = a; document.getElementById('f-hasta').value = b;
  QUICK = k; cascade(); render() }
function toggleMetaTotal(){ opt.metaTotal = !opt.metaTotal; render() }
function onDate(){ QUICK = ''; cascade(); render() }
function onSel(){ cascade(); render() }
function F(){ const g = id => document.getElementById(id).value;
  return { desde: g('f-desde'), hasta: g('f-hasta'), niv: g('f-nivel'), medio: g('f-medio'), prog: g('f-programa') } }
function cascade(){
  const f = F(), base = RAW.filter(r => IUSH.pauta.pasaPauta(r, f));
  fill('f-programa', [...new Set(base.map(r => r.pk))].sort((x, y) => D(x).localeCompare(D(y))), f.prog, D);
}
function resetFilters(){ ['f-nivel','f-medio','f-programa'].forEach(id => document.getElementById(id).value = ''); document.getElementById('q').value = ''; setQuick('mes') }

// ── Render ───────────────────────────────────────────────────────────────────
let ENT = [];
function render(){
  const f = F(); if(!f.desde || !f.hasta) return;
  document.querySelectorAll('.qbtn[data-q]').forEach(b => b.classList.toggle('on', b.dataset.q === QUICK));
  document.querySelectorAll('.qbtn[data-mt]').forEach(b => b.classList.toggle('on', opt.metaTotal));
  ENT = entradas(f);
  const T = M(ENT.reduce((a, e) => add(a, e), Z()));
  document.getElementById('rango-note').textContent = `${fDate(f.desde)} ${f.desde.slice(0,4)} – ${fDate(f.hasta)} ${f.hasta.slice(0,4)} · ${days(f.desde, f.hasta)} días`;
  renderKPIs(T); renderMedios(f); renderFunnel(T); renderFuentes(f); renderNivel(); renderMedio(f); renderSemana(f); renderDetalle();
}

function bar(p, lbl){ if(p === null) return '';
  return `<div class="kpi-bwrap"><div class="kpi-brow"><span>${lbl}</span><span class="${cls(p)}">${fP(p)}</span></div><div class="kpi-bar"><div class="kpi-bfill ${bgc(p)}" style="width:${Math.min(p*100,100)}%"></div></div></div>` }
function renderKPIs(T){
  const cplMeta = div(T.ppto, T.lm);
  const hero = (l, v, sub, extra) => `<div class="stat"><div class="stat-l">${l}</div><div class="stat-n">${v}</div>${sub ? `<div class="stat-s">${sub}</div>` : ''}${extra || ''}</div>`;
  const st = (l, v, sub) => `<div class="stat"><div class="stat-l">${l}</div><div class="stat-n">${v}</div>${sub ? `<div class="stat-s">${sub}</div>` : ''}</div>`;
  document.getElementById('kpi-grid').innerHTML =
    '<div class="stats-hero">' + [
      hero('Inversión total', fCOP(T.inv), 'Meta Ads + Google Ads', bar(div(T.inv, T.ppto), (opt.metaTotal ? 'Ejecución vs presupuesto del periodo ' : 'Ejecución vs presupuesto según la curva ') + fCOP(T.ppto))),
      hero('Leads CRM', fN(T.lc), `<span class="${difCls(T.dif)}">${T.dif === null ? '' : (T.dif > 0 ? '+' : '') + fP(T.dif) + ' vs plataforma'}</span>`, bar(T.cumL, 'Meta ' + fN(T.lm))),
      hero('Matrículas', '<span class="ad-fill">' + fN(T.mat) + '</span>', fP(T.conv) + ' de los leads CRM', bar(T.cumM, 'Meta ' + fN(T.mm))),
    ].join('') + '</div>' +
    '<div class="stats-row">' + [
      st('Registros plataforma', fN(T.lp), 'CPL plataforma ' + fCOP(T.cplP)),
      st('CPL CRM', fCOP(T.cplC), cplMeta ? 'CPL meta ' + fCOP(cplMeta) : 'sobre leads CRM de pauta'),
      st('Convertidos a aspirante', fN(T.cv), fP(T.cvr) + ' de los leads CRM'),
      st('Inscritos', fN(T.ins), fP(div(T.ins, T.cv)) + ' de los convertidos'),
      st('Admitidos', fN(T.adm), fP(div(T.adm, T.ins)) + ' de los inscritos'),
      st('Costo por matrícula', fCOP(T.cpm), T.mm ? 'meta ' + fCOP(div(T.ppto, T.mm)) : 'sobre matrículas de pauta'),
      st(opt.metaTotal ? 'Meta de matrículas del periodo' : 'Meta de matrículas del rango', fN(T.mm), !T.mm ? 'sin meta cargada para el rango' : opt.metaTotal ? 'meta completa del periodo' : 'según la curva mensual de las fechas elegidas'),
    ].join('') + '</div>';
}
const MEDIO_CARD = () => [['Facebook','Meta', ADC.c.meta],['Google','Google', ADC.c.google],['Sin UTM','Sin UTM', ADC.c.organico]];
function renderMedios(f){
  const g = groupRows(filasRango(f), r => r.medio);
  const cards = MEDIO_CARD().filter(([k]) => !f.medio || f.medio === k);
  const row = (l, v, sub) => `<div class="med-row"><span>${l}</span><b>${v}${sub ? `<i>${sub}</i>` : ''}</b></div>`;
  const tot = Object.values(g).reduce((a, x) => a + x.inv, 0);
  document.getElementById('med-grid').innerHTML = cards.map(([k, lbl, col]) => {
    const e = M(g[k] || Z());
    return `<div class="card med-card"><div class="med-head"><span class="med-dot" style="background:${col}"></span>${lbl}</div>
      <div class="med-inv">${fCOP(e.inv)}</div><div class="kpi-sub">inversión${tot && e.inv ? ' · ' + fP(e.inv / tot) + ' del total' : ''}</div>
      ${row('Registros plataforma', fN(e.lp), e.inv ? 'CPL ' + fCOP(e.cplP) : '')}
      ${row('Leads CRM', fN(e.lc), e.inv ? 'CPL ' + fCOP(e.cplC) : '')}
      ${row('Convertidos', fN(e.cv), fP(div(e.cv, e.lc)) + ' de leads')}
      ${row('Inscritos', fN(e.ins), fP(div(e.ins, e.cv)) + ' de convertidos')}
      ${row('Admitidos', fN(e.adm), fP(div(e.adm, e.ins)) + ' de inscritos')}
      ${row('Matrículas', fN(e.mat), fP(div(e.mat, e.adm)) + ' de admitidos')}
      ${row('Lead → matrícula', fP(e.conv))}</div>` }).join('') }

function renderFunnel(T){
  // costo por etapa = inversión del rango / volumen de pauta de la etapa; se colorea contra el costo meta cuando existe
  const cplMeta = div(T.ppto, T.lm), cpmMeta = div(T.ppto, T.mm);
  const steps = [['Registros plataforma', T.lp, T.lp, '', null], ['Leads CRM', T.lc, T.lcP, T.lp ? fP(div(T.lc, T.lp)) + ' de plataforma' : '', cplMeta],
    ['Convertidos a aspirante', T.cv, T.cvP, fP(div(T.cv, T.lc)) + ' de leads CRM', null], ['Inscritos', T.ins, T.insP, fP(div(T.ins, T.cv)) + ' de convertidos', null],
    ['Admitidos', T.adm, T.admP, fP(div(T.adm, T.ins)) + ' de inscritos', null], ['Matrículas', T.mat, T.matP, fP(div(T.mat, T.adm)) + ' de admitidos', cpmMeta]];
  const mx = Math.max(...steps.map(s => s[1]), 1);
  const costo = (v, meta) => { const c = div(T.inv, v); if(c === null) return '<span class="t-mute">—</span>';
    const k = meta ? (c <= meta ? 't-pos' : c <= meta * 1.25 ? 't-mid' : 't-neg') : '';
    return `<b class="${k}">${fCOP(c)}</b>${meta ? `<span class="t-mute">meta ${fCOP(meta)}</span>` : ''}` };
  document.getElementById('funnel').innerHTML =
    '<div class="f-row f-head"><div></div><div></div><div class="f-val"><span>Volumen</span><span>Tasa vs etapa anterior</span></div><div class="f-cost"><span>Costo por etapa</span></div></div>' +
    steps.map(([l, v, vp, c, meta], i) => `<div class="f-row"><div class="f-lbl">${l}</div>
    <div class="f-track"><div class="f-fill${i === steps.length - 1 ? ' dark' : ''}" style="width:${Math.max(v/mx*100, .4)}%"></div></div>
    <div class="f-val"><b>${fN(v)}</b><span class="t-mute">${c}</span></div><div class="f-cost">${costo(vp, meta)}</div></div>`).join('');
}
// Por nivel: una fila por nivel con lo principal; el chip abre una fila con el detalle del embudo
const COLS_NIV = [['inv','Inversión','cop'],['cumI','Ejec. ppto','cum'],['lc','Leads CRM','n',1],['cplC','CPL CRM','cop'],['cumL','Cumpl. leads','cum'],
  ['ins','Inscritos','n',1],['mat','Matrículas','n'],['cpm','Costo / mat.','cop'],['cumM','Cumpl. mat.','cum']];
let OPEN_NIV = {};
function togNiv(n){ OPEN_NIV[n] = !OPEN_NIV[n]; renderNivel() }
const NIV_TAG = {'Pregrado':'tag-pre','Posgrado':'tag-pos'};
function renderNivel(){
  const v = (l, x, c) => `<span>${l} <i class="${c||''}">${x}</i></span>`;
  const grp = (t, items) => `<div class="nv-det-grp"><b>${t}</b>${items.join('')}</div>`;
  const fila = (niv, e, total) => {
    const open = !!OPEN_NIV[niv], tag = NIV_TAG[niv] || 'tag-otr';
    let h = `<tr${total ? ' class="tr-total"' : ''}><td>${total ? 'Total' : `<span class="nv-chip${open ? ' open' : ''}" onclick="togNiv('${esc(niv)}')"><span class="car">▶</span><span class="nivel-tag ${tag}" style="margin:0">${esc(niv)}</span></span>`}</td>` +
      COLS_NIV.map(c => cell(e, c)).join('') + '</tr>';
    if(!total && open) h += `<tr class="nv-det"><td colspan="${COLS_NIV.length + 1}"><div class="nv-det-grid">` +
      grp('Plataforma', [v('Registros', fN(e.lp)), v('CPL', fCOP(e.cplP)), v('CRM vs plat.', e.dif === null ? '—' : (e.dif > 0 ? '+' : '') + fP(e.dif), difCls(e.dif))]) +
      grp('Embudo', [v('Convertidos', fN(e.cv)), v('Costo / insc.', fCOP(e.cpi)), v('Admitidos', fN(e.adm)), v('Costo / adm.', fCOP(e.cpa)), v('Insc. → adm.', fP(e.ia)), v('Adm. → mat.', fP(e.ap)), v('Lead → mat.', fP(e.conv))]) +
      grp('Metas', [v('Meta ppto', fCOP(e.ppto)), v('Meta leads', fN(e.lm)), v('Meta mat.', fN(e.mm))]) + '</div></td></tr>';
    return h };
  const niveles = [...new Set(ENT.map(e => e.niv))].sort(nivOrd);
  const tot = niv => M(ENT.filter(x => x.niv === niv).reduce((a, x) => add(a, x), Z()));
  const T = M(ENT.reduce((a, x) => add(a, x), Z()));
  document.getElementById('nivel-head').innerHTML = head('Nivel', COLS_NIV, false);
  document.getElementById('nivel-body').innerHTML = niveles.map(n => fila(n, tot(n))).join('') + fila('Total', T, true);
}
const COLS_BASE = [['inv','Inversión','cop'],['lp','Registros plat.','n'],['lc','Leads CRM','n'],['dif','CRM vs plat.','dif'],['cplP','CPL plat.','cop'],['cplC','CPL CRM','cop'],
  ['cv','Convertidos','n'],['ins','Inscritos','n'],['adm','Admitidos','n'],['mat','Matrículas','n'],['cpm','Costo / mat.','cop'],['conv','Lead → mat.','pct']];
const COLS_MES = [['pm','Ppto meta','cop',1],['cumP','Ejec. ppto','cum'],['lmm','Meta leads','n'],['cumLm','Cumpl. leads','cum'],['cplM','CPL meta','cop']];
const COLS_META = [['lm','Meta leads','n',1],['cumL','Cumpl. leads','cum'],['mm','Meta mat.','n'],['cumM','Cumpl. mat.','cum'],['ppto','Presupuesto','cop',1],['cumI','Ejecución','cum']];
function cell(e, [k, , t, grp]){ const v = e[k], g = grp ? ' grp' : '';
  if(t === 'cop') return `<td class="r${g}">${fCOP(v)}</td>`;
  if(t === 'n') return `<td class="r${g}">${fN(v)}</td>`;
  if(t === 'pct') return `<td class="r${g}">${fP(v)}</td>`;
  if(t === 'dif') return `<td class="r${g} ${difCls(v)}">${v === null ? '—' : (v > 0 ? '+' : '') + fP(v)}</td>`;
  if(t === 'cum') return `<td class="r${g} ${cls(v)}">${fP(v)}</td>` }
function head(first, cols, sortable){ return '<tr><th>' + first + '</th>' + cols.map(c => {
  const act = SORT.col === c[0]; return `<th class="r${c[3] ? ' grp' : ''}${sortable ? ' sortable' : ''}${sortable && act ? ' sort-act' : ''}"${sortable ? ` onclick="sortBy('${c[0]}')"` : ''}>${c[1]}${sortable && act ? (SORT.dir > 0 ? ' ↑' : ' ↓') : ''}</th>` }).join('') + '</tr>' }

let MEDIO_VISTA = 'niv';
function setMedioVista(k){ MEDIO_VISTA = k; document.querySelectorAll('[data-mv]').forEach(b => b.classList.toggle('on', b.dataset.mv === k)); renderMedio(F()) }
function renderMedio(f){
  const rows = filasRango(f), orden = (a, b) => (CANALES.indexOf(a) + 1 || 9) - (CANALES.indexOf(b) + 1 || 9);
  const cols = COLS_BASE.slice(); cols.splice(cols.findIndex(c => c[0] === 'cpm'), 0, ['cpi','Costo / insc.','cop']);
  cols.splice(cols.findIndex(c => c[0] === 'adm') + 1, 0, ['ia','Insc. → adm.','pct']);
  cols.splice(cols.findIndex(c => c[0] === 'mat') + 1, 0, ['ap','Adm. → mat.','pct']);
  const porNivel = MEDIO_VISTA === 'niv';
  document.getElementById('medio-head').innerHTML = head(porNivel ? 'Nivel / medio' : 'Medio', cols, false);
  const fila = (cl, lab, e) => `<tr${cl ? ` class="${cl}"` : ''}><td>${lab}</td>` + cols.map(c => cell(M(e), c)).join('') + '</tr>';
  let h = '';
  if(porNivel){
    const nv = groupRows(rows, r => r.niv);
    Object.keys(nv).sort(nivOrd).forEach(n => {
      h += fila('lv1', esc(n), nv[n]);
      const g = groupRows(rows.filter(r => r.niv === n), r => r.medio);
      Object.keys(g).filter(k => NUM.some(x => g[k][x])).sort(orden).forEach(k => h += fila('lv3', CANAL_LBL[k] || esc(k), g[k])) });
  } else {
    const g = groupRows(rows, r => r.medio);
    Object.keys(g).sort(orden).forEach(k => h += fila('', CANAL_LBL[k] || esc(k), g[k]));
  }
  const T = rows.reduce((a, r) => add(a, r), Z());
  document.getElementById('medio-body').innerHTML = h + fila('tr-total', 'Total', T);
}
let OPEN_EVO = {};
function togEvo(k){ OPEN_EVO[k] = !OPEN_EVO[k]; renderSemana(F()) }
function setEvo(k){ EVO = k; document.querySelectorAll('[data-ev]').forEach(b => b.classList.toggle('on', b.dataset.ev === k)); renderSemana(F()) }
function renderSemana(f){
  const mes = EVO === 'mes', rows = filasPauta(f);
  const g = groupRows(rows, r => mes ? r.d.slice(0,7) : weekStart(r.d)), ks = Object.keys(g).sort();
  // metas mensuales: por nivel; con filtro de medio o programa no aplican
  const conMeta = !f.medio && !f.prog;
  if(conMeta) ks.forEach(k => {
    let a = mes ? k + '-01' : k, b = mes ? monthEnd(k) : addDays(k, 6);
    if(!(mes && opt.metaTotal)) { if(f.desde > a) a = f.desde; if(f.hasta < b) b = f.hasta }
    Object.assign(g[k], metaMensual(a, b, f.niv)) });
  document.getElementById('semana-note').textContent = [f.prog ? 'con filtro de programa la inversión es solo la directa' : (mes ? 'por mes calendario · etapas por su propia fecha' : 'semanas de lunes a domingo · etapas por su propia fecha'),
    conMeta ? (mes && opt.metaTotal ? 'meta del mes completo' : 'meta mensual proporcional a los días del rango') : 'metas mensuales solo sin filtro de medio ni programa'].join(' · ');
  const lab = k => mes ? MESES[+k.slice(5,7)].replace(/^./, c => c.toUpperCase()) + ' ' + k.slice(0,4) : `${fDate(k)} – ${fDate(addDays(k, 6))}`;
  const cols = COLS_BASE.concat(COLS_MES);
  document.getElementById('sem-head').innerHTML = head(mes ? 'Mes' : 'Semana', cols, false);
  const T = M(ks.reduce((a, k) => add(a, g[k]), Z()));
  const lblM = {Facebook:'Meta', Google:'Google', 'Sin UTM':'Sin UTM'};
  const ordM = (a, b) => (CANALES.indexOf(a) + 1 || 9) - (CANALES.indexOf(b) + 1 || 9);
  // el chip abre una fila por medio con las mismas columnas; las metas son del total, no del medio
  const subM = k => { const gm = groupRows(rows.filter(r => (mes ? r.d.slice(0,7) : weekStart(r.d)) === k), r => r.medio);
    return Object.keys(gm).filter(m => NUM.some(x => gm[m][x])).sort(ordM).map(m => '<tr class="lv3"><td>' + (lblM[m] || esc(m)) + '</td>' +
      cols.map(c => COLS_MES.includes(c) ? `<td class="r${c[3] ? ' grp' : ''} t-mute">—</td>` : cell(M(gm[m]), c)).join('') + '</tr>').join('') };
  document.getElementById('sem-body').innerHTML = ks.slice().reverse().map(k => { const open = !!OPEN_EVO[k];
    return `<tr><td><span class="nv-chip${open ? ' open' : ''}" onclick="togEvo('${k}')"><span class="car">▶</span>${lab(k)}</span></td>` + cols.map(c => cell(M(g[k]), c)).join('') + '</tr>' + (open ? subM(k) : '') }).join('') +
    '<tr class="tr-total"><td>Total</td>' + cols.map(c => cell(T, c)).join('') + '</tr>';
  const C = ADC.c, labels = ks.map(k => mes ? lab(k) : fDate(k));
  const base = { responsive:true, maintainAspectRatio:false, interaction:{mode:'index', intersect:false},
    scales:{ x:{grid:{display:false}, ticks:{maxRotation:0, autoSkip:true}}, y:{beginAtZero:true, border:{display:false}, ticks:{maxTicksLimit:5}} } };
  const pr = ks.length < 4 ? 4 : 0;
  if(CHART_INV) CHART_INV.destroy(); if(CHART) CHART.destroy(); if(CHART_MAT) CHART_MAT.destroy();
  CHART_INV = new Chart(document.getElementById('chart-inv'), { type:'bar', data:{ labels, datasets:[ { label:'Inversión', data: ks.map(k => Math.round(g[k].inv)), backgroundColor:C.sec, maxBarThickness:28 } ] },
    options:{ ...base, plugins:{ legend:{display:false}, tooltip:{callbacks:{label: c => 'Inversión: ' + fCOP(c.raw)}} },
      scales:{ ...base.scales, y:{...base.scales.y, ticks:{maxTicksLimit:5, callback: v => '$' + (v/1e6).toLocaleString('es-CO') + 'M'}} } } });
  CHART = new Chart(document.getElementById('chart-sem'), { type:'line', data:{ labels, datasets:[
    { label:'Registros plataforma', data: ks.map(k => g[k].lp), borderColor:C.otro, backgroundColor:C.otro, tension:.25, pointRadius:pr },
    { label:'Leads CRM', data: ks.map(k => g[k].lc), borderColor:C.sumi, backgroundColor:C.sumi, tension:.25, pointRadius:pr } ] },
    options:{ ...base, plugins:{ legend:{position:'bottom'}, tooltip:{callbacks:{label: c => c.dataset.label + ': ' + fN(c.raw)}} } } });
  CHART_MAT = new Chart(document.getElementById('chart-mat'), { type:'line', data:{ labels, datasets:[
    { label:'Inscritos', data: ks.map(k => g[k].ins), borderColor:C.meta, backgroundColor:C.meta, tension:.25, pointRadius:pr },
    { label:'Matrículas', data: ks.map(k => g[k].mat), borderColor:C.tiktok, backgroundColor:C.tiktok, borderDash:[5,3], tension:.25, pointRadius:pr } ] },
    options:{ ...base, plugins:{ legend:{position:'bottom'}, tooltip:{callbacks:{label: c => c.dataset.label + ': ' + fN(c.raw)}} } } });
}

function sortBy(col){ SORT.dir = SORT.col === col ? -SORT.dir : -1; SORT.col = col; renderDetalle() }
function sorter(a, b){ const x = a.m[SORT.col], y = b.m[SORT.col];
  if(x === null && y === null) return 0; if(x === null) return 1; if(y === null) return -1; return SORT.dir * (x - y) }
const LCM = [['lcF','CRM Meta'],['lcG','CRM Google'],['lcO','CRM sin UTM']];
function renderDetalle(){
  const cols = COLS_BASE.filter(c => c[0] !== 'dif' && c[0] !== 'cplP');
  cols.splice(cols.findIndex(c => c[0] === 'cpm'), 0, ['cpi','Costo / insc.','cop'], ['cpa','Costo / adm.','cop']);
  cols.push(...COLS_META);
  cols.splice(cols.findIndex(c => c[0] === 'lc') + 1, 0, ...LCM.filter(([k]) => ENT.some(e => e[k])).map(([k, l]) => [k, l, 'n']));
  const q = norm(document.getElementById('q').value);
  document.getElementById('det-head').innerHTML = head('Nivel / programa', cols, true);
  const ents = ENT.filter(e => !q || norm(D(e.pk) + ' ' + e.niv).includes(q));
  const tree = {};
  ents.forEach(e => { const c = tree[e.niv] = tree[e.niv] || {t: Z(), progs: []}; add(c.t, e); c.progs.push(e) });
  const nvTag = n => ({'Pregrado':'<span class="nv nv-pre">PRE</span>','Posgrado':'<span class="nv nv-pos">POS</span>'}[n] || '<span class="nv nv-gen">' + (n === HIST ? 'HIST' : n === SINPROG ? 'S/P' : 'GRAL') + '</span>');
  let h = '';
  Object.keys(tree).sort(nivOrd).forEach(k => {
    const v = tree[k], m = M(v.t), cid = 'n_' + k.replace(/\W/g, '_'), oc = q ? true : !!OPEN[cid];
    h += `<tr class="lv1" onclick="tog('${cid}')"><td><span class="tog${oc ? ' open' : ''}" id="t-${cid}">▶</span>${esc(k)}${nvTag(k)}<span class="t-mute" style="font-weight:400;margin-left:6px">${v.progs.length}</span></td>` + cols.map(c => cell(m, c)).join('') + '</tr>';
    v.progs.map(e => ({e, m: M(e)})).sort(sorter).forEach(({e, m}) => {
      const tag = (!e.inv && (e.lc || e.ins)) ? '<span class="nv nv-gen">sin pauta</span>' : (!e.inv && !e.lc && (e.ppto || e.lm)) ? '<span class="nv nv-gen">solo meta</span>' : '';
      h += `<tr class="lv3${oc ? '' : ' hidden'}" data-p="${cid}"><td>${esc(D(e.pk))}${tag}</td>` + cols.map(c => cell(m, c)).join('') + '</tr>' }) });
  const T = M(ents.reduce((a, e) => add(a, e), Z()));
  h += '<tr class="tr-total"><td>Total</td>' + cols.map(c => cell(T, c)).join('') + '</tr>';
  document.getElementById('det-body').innerHTML = h;
}
// ── Pauta y otras fuentes (CRM de todas las fuentes) ─────────────────────────
const FUENTES = ['Pauta', 'Otras fuentes'];
const FU_COLOR = () => ({'Pauta':ADC.c.sumi, 'Otras fuentes':ADC.c.borde});
const FU_TAG = {'Pauta':'tag-pau', 'Otras fuentes':'tag-otr'};
function renderFuentes(f){
  const rows = FUE.filter(r => r.d >= f.desde && r.d <= f.hasta && (!f.niv || r.niv === f.niv)), Zf = () => ({lc:0, mat:0});
  const T = {}, MES = {};
  FUENTES.forEach(k => T[k] = Zf());
  rows.forEach(r => { const m = r.d.slice(0,7); MES[m] = MES[m] || Object.fromEntries(FUENTES.map(k => [k, Zf()]));
    [T[r.fu], MES[m][r.fu]].forEach(x => { x.lc += r.lc; x.mat += r.mat }) });
  const tl = FUENTES.reduce((a, k) => a + T[k].lc, 0), tm = FUENTES.reduce((a, k) => a + T[k].mat, 0);
  const it = (l, v, c) => `<div><div class="nm-label">${l}</div><div class="nm-value ${c||''}">${v}</div></div>`;
  document.getElementById('fuente-cards').innerHTML = FUENTES.map(k => `<div class="card nivel-card"><span class="nivel-tag ${FU_TAG[k]}">${k}</span><div class="nm-grid">
    ${it('Leads CRM', fN(T[k].lc))}${it('% de los leads', fP(div(T[k].lc, tl)))}${it('Matrículas', fN(T[k].mat))}${it('% de las matrículas', fP(div(T[k].mat, tm)))}
    ${it('Conversión', fP(div(T[k].mat, T[k].lc)))}</div></div>`).join('');
  const ks = Object.keys(MES).sort(), MESES_C = ks.map(k => MESES[+k.slice(5,7)].replace(/^./, c => c.toUpperCase()) + ' ' + k.slice(0,4));
  document.getElementById('fu-head').innerHTML = '<tr><th>Mes</th>' + FUENTES.map(k => `<th class="r grp">Leads ${k.toLowerCase()}</th><th class="r">Matrículas</th><th class="r">Conversión</th>`).join('') + '<th class="r grp">% leads de pauta</th></tr>';
  const tr = (lab, x, tot) => `<tr${tot ? ' class="tr-total"' : ''}><td>${lab}</td>` + FUENTES.map(k => `<td class="r grp">${fN(x[k].lc)}</td><td class="r">${fN(x[k].mat)}</td><td class="r">${fP(div(x[k].mat, x[k].lc))}</td>`).join('') +
    `<td class="r grp">${fP(div(x['Pauta'].lc, FUENTES.reduce((a, k) => a + x[k].lc, 0)))}</td></tr>`;
  document.getElementById('fu-body').innerHTML = ks.slice().reverse().map((k, i) => tr(MESES_C[ks.length - 1 - i], MES[k])).join('') + tr('Total', T, true);
  const FC = FU_COLOR(), base = { responsive:true, maintainAspectRatio:false, interaction:{mode:'index', intersect:false}, plugins:{ legend:{position:'bottom'} } };
  if(CHART_FU) CHART_FU.destroy(); if(CHART_FU2) CHART_FU2.destroy();
  CHART_FU = new Chart(document.getElementById('chart-fu'), { type:'bar', data:{ labels: MESES_C, datasets: FUENTES.map(k => ({ label: k, data: ks.map(m => MES[m][k].lc), backgroundColor: FC[k], stack:'leads', maxBarThickness:36 })) },
    options:{ ...base, plugins:{ ...base.plugins, tooltip:{callbacks:{label: c => c.dataset.label + ': ' + fN(c.raw)}} },
      scales:{ x:{stacked:true, grid:{display:false}, ticks:{maxRotation:0, autoSkip:true}}, y:{stacked:true, beginAtZero:true, border:{display:false}, ticks:{maxTicksLimit:5}} } } });
  CHART_FU2 = new Chart(document.getElementById('chart-fu2'), { type:'line', data:{ labels: MESES_C, datasets: FUENTES.map(k => ({ label: k, data: ks.map(m => MES[m][k].lc ? MES[m][k].mat / MES[m][k].lc * 100 : null), borderColor: FC[k], backgroundColor: FC[k], borderWidth:2, tension:.25, spanGaps:true })) },
    options:{ ...base, plugins:{ ...base.plugins, tooltip:{callbacks:{label: c => c.dataset.label + ': ' + (c.raw === null ? '—' : c.raw.toLocaleString('es-CO', {maximumFractionDigits:1}) + '%')}} },
      scales:{ x:{grid:{display:false}, ticks:{maxRotation:0, autoSkip:true}}, y:{beginAtZero:true, border:{display:false}, ticks:{maxTicksLimit:5, callback: v => v + '%'}} } } });
}
function tog(id){
  OPEN[id] = !OPEN[id]; const ic = document.getElementById('t-' + id); if(ic) ic.classList.toggle('open', OPEN[id]);
  document.querySelectorAll(`tr[data-p="${id}"]`).forEach(tr => tr.classList.toggle('hidden', !OPEN[id]));
}
function expandAll(on){ document.querySelectorAll('#det-body .tog').forEach(t => OPEN[t.id.slice(2)] = on); renderDetalle() }
