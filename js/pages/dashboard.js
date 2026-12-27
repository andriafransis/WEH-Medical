import { canReport } from '../lib.js';
import { isLate } from './faults.js';
import { sb, state, t, esc, $, num, nm, options, statusChip, statusLabel, STATUSES, fmtDate, visibleBranches, ICON, curSection, sectionSwitch, bindSectionSwitch, sectionLabel, myFaultSections } from '../lib.js';

export async function render(view, _args, ctx) {
  ctx.setTitle(t('nav_dashboard'));
  const branch = sessionStorage.getItem('neh.dashBranch') || '';
  const sec = curSection();
  const now = new Date(Date.now() + 2 * 3600e3);
  const hour = now.getUTCHours();
  const first = (state.profile?.full_name || '').trim().split(/\s+/)[0] || '';
  const dateTxt = new Date().toLocaleDateString(state.lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Cairo' });
  view.innerHTML = `
    <header class="hero">
      <div class="hero-txt">
        <small class="hero-date">${esc(dateTxt)}</small>
        <h1>${esc(t(hour < 12 ? 'greet_morning' : 'greet_evening'))}${first ? '، ' + esc(first) : ''}</h1>
        <p class="muted">${esc(t(sec === 'it' ? 'dashboard_sub_it' : 'dashboard_sub'))}</p>
      </div>
      <div class="hero-act">
        <label class="sr-only" for="dashBranch">${esc(t('branch'))}</label>
        <select id="dashBranch" class="select">${options(visibleBranches(), branch, { empty: t('all_branches') })}</select>
        <a class="btn" href="#/equipment" aria-label="${esc(t('search_equipment'))}">${ICON.search}<span>${esc(t('search_equipment'))}</span></a>
        <button class="btn primary" id="dScan">${ICON.qr}<span>${esc(t('scan_device_btn'))}</span></button>
      </div>
    </header>
    ${sectionSwitch('dashSec')}
    <div id="dashBody"><div class="skel-grid">${'<div class="skel"></div>'.repeat(4)}</div><div class="skel big"></div></div>`;
  $('#dScan').onclick = async () => (await import('./scan.js')).scanModal();
  bindSectionSwitch(() => render(view, _args, ctx), 'dashSec');
  $('#dashBranch').onchange = (e) => { sessionStorage.setItem('neh.dashBranch', e.target.value); render(view, _args, ctx); };

  const b = branch || null;
  const recentQ = (col) => {
    let q = sb.from('v_equipment').select('id,ecn,name,status,branch_code,created_at,updated_at').eq('is_archived', false).eq('section', sec).order(col, { ascending: false }).limit(6);
    if (b) q = q.eq('branch_id', b);
    return q;
  };
  let attQ = sb.from('v_equipment').select('id,ecn,name,status,branch_code,warranty_expiry,updated_at').eq('is_archived', false).eq('section', sec)
    .in('status', ['under_maintenance', 'out_of_service']).order('updated_at', { ascending: false }).limit(6);
  if (b) attQ = attQ.eq('branch_id', b);

  let fq = sb.from('v_faults').select('no,ref,title,priority,status,branch_code,ecn,reported_at,device_down,hours_open,section').in('section', myFaultSections()).in('status', ['open', 'in_progress', 'waiting_parts']).order('reported_at', { ascending: false }).limit(50);
  if (b) fq = fq.eq('branch_id', b);
  // this month (Cairo time): preventive maintenance + faults
  const ym = new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 7);
  const mStart = new Date(`${ym}-01T00:00:00+02:00`).toISOString();
  let pq = sb.from('v_pm').select('state,month').eq('section', sec).eq('is_archived', false).or(`month.eq.${ym},state.eq.overdue`);
  if (b) pq = pq.eq('branch_id', b);
  let mq = sb.from('v_faults').select('status,branch_id,branch_code,section,response_hours,repair_hours').in('section', myFaultSections()).gte('reported_at', mStart);
  if (b) mq = mq.eq('branch_id', b);
  const months = [...Array(6)].map((_, i) => { const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5 + i, 1)); return d.toISOString().slice(0, 7); });
  let tq = sb.from('v_faults').select('status,reported_at,section').in('section', myFaultSections()).gte('reported_at', new Date(`${months[0]}-01T00:00:00+02:00`).toISOString());
  if (b) tq = tq.eq('branch_id', b);
  const [stats, recentAdd, recentMod, att, fo, pmr, mfr, tr] = await Promise.all([
    sb.rpc('dashboard_stats', { p_branch: b, p_section: sec }), recentQ('created_at'), recentQ('updated_at'), attQ, fq, pq, mq, tq,
  ]);
  for (const r of [stats, recentAdd, recentMod, att]) if (r.error) throw r.error;
  const openF = fo.error ? [] : fo.data;
  if (!ctx.isCurrent()) return;
  const s = stats.data, bs = s.by_status || {};

  const bars = (rows, labelFn) => {
    const max = Math.max(1, ...rows.map((r) => r.n));
    return rows.length ? rows.slice(0, 8).map((r) => `<div class="bar-row"><span class="bl">${esc(labelFn(r))}</span>
      <span class="bar"><i style="width:${(r.n / max) * 100}%"></i></span><b>${num(r.n)}</b></div>`).join('') : `<p class="muted">${esc(t('no_data'))}</p>`;
  };
  const eqList = (rows, dateCol) => rows.length ? `<ul class="mini-list">${rows.map((r) => `
      <li><a href="#/e/${encodeURIComponent(r.ecn)}"><span class="ecn">${esc(r.ecn)}</span><span class="nm">${esc(r.name)}</span>
      ${statusChip(r.status)}<small class="muted">${fmtDate(r[dateCol])}</small></a></li>`).join('')}</ul>` : `<p class="muted">${esc(t('no_data'))}</p>`;
  const total = s.total || 0;

  const pmRows = pmr.error ? [] : pmr.data, mf = mfr.error ? [] : mfr.data;
  const pmMonth = pmRows.filter((x) => x.month === ym && x.state !== 'skipped');
  const OPEN = ['open', 'in_progress', 'waiting_parts'], CLOSED = ['resolved', 'closed'];
  const byBr = {}; mf.forEach((x) => { byBr[x.branch_code] = (byBr[x.branch_code] || 0) + 1; });
  // ---- KPIs ----
  const ready = total ? Math.round((bs.operational || 0) * 100 / total) : 0;
  const ring = (p) => { const r = 34, c = 2 * Math.PI * r; return `<svg class="ring" viewBox="0 0 84 84" aria-hidden="true">
    <circle cx="42" cy="42" r="${r}" class="ring-bg"/><circle cx="42" cy="42" r="${r}" class="ring-fg ${p >= 85 ? 'ok' : p >= 60 ? 'warn' : 'bad'}"
      stroke-dasharray="${(c * p / 100).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 42 42)"/>
    <text x="42" y="47" text-anchor="middle">${p}%</text></svg>`; };
  const urgent = openF.filter((x) => x.priority === 'urgent').length, untaken = openF.filter((x) => x.status === 'open').length;
  const pmDone = pmMonth.filter((x) => x.state === 'completed').length, pmLate = pmRows.filter((x) => x.state === 'overdue').length;
  const fixed = mf.filter((x) => x.repair_hours != null);
  const avg = (arr, k) => arr.length ? arr.reduce((t2, x) => t2 + (+x[k] || 0), 0) / arr.length : null;
  const hrs = (h) => h == null ? '—' : h < 1 ? `${num(Math.round(h * 60))} ${t('min_short')}` : h < 48 ? `${num(Math.round(h * 10) / 10)} ${t('hour_short')}` : `${num(Math.round(h / 24))} ${t('day_short')}`;
  const aRep = avg(fixed, 'repair_hours'), aResp = avg(mf.filter((x) => x.response_hours != null), 'response_hours');
  const kpis = `<section class="kpi-row">
    <a class="kc kc-ready" href="#/equipment"><div class="kc-ring">${ring(ready)}</div><div><span class="kc-l">${esc(t('kpi_readiness'))}</span>
      <b class="kc-n">${num(bs.operational || 0)}<small> / ${num(total)}</small></b><span class="kc-s">${esc(t('kpi_readiness_sub'))}</span></div></a>
    <a class="kc ${openF.length ? (urgent ? 'bad' : 'warn') : 'ok'}" href="#/faults"><span class="kc-ico">${ICON.alert}</span><span class="kc-l">${esc(t('open_faults'))}</span>
      <b class="kc-n">${num(openF.length)}</b><span class="kc-s">${urgent ? `<em class="bad">${num(urgent)} ${esc(t('urgent_short'))}</em> · ` : ''}${num(untaken)} ${esc(t('not_taken'))}</span></a>
    <a class="kc ${pmLate ? 'bad' : ''}" href="#/pm"><span class="kc-ico">${ICON.calendar}</span><span class="kc-l">${esc(t('kpi_pm_month'))}</span>
      <b class="kc-n">${num(pmDone)}<small> / ${num(pmMonth.length)}</small></b>
      <span class="kc-bar"><i style="width:${pmMonth.length ? Math.round(pmDone * 100 / pmMonth.length) : 0}%"></i></span>
      <span class="kc-s">${pmLate ? `<em class="bad">${num(pmLate)} ${esc(t('pm_overdue'))}</em>` : esc(t('kpi_pm_ok'))}</span></a>
    <a class="kc" href="#/reports?r=monthly"><span class="kc-ico">${ICON.clock}</span><span class="kc-l">${esc(t('kpi_repair'))}</span>
      <b class="kc-n">${esc(hrs(aRep))}</b><span class="kc-s">${esc(t('kpi_response'))}: ${esc(hrs(aResp))} · ${num(mf.length)} ${esc(t('kpi_faults_month'))}</span></a>
  </section>`;

  // ---- 6-month trend ----
  const trow = tr.error ? [] : tr.data;
  const mOf = (x) => new Date(new Date(x.reported_at).getTime() + 2 * 3600e3).toISOString().slice(0, 7);
  const series = months.map((mm) => { const r = trow.filter((x) => mOf(x) === mm); return { mm, all: r.length, done: r.filter((x) => CLOSED.includes(x.status)).length }; });
  const tmax = Math.max(1, ...series.map((x) => x.all));
  const mLabel = (mm) => t('m_' + (+mm.slice(5)));
  const trend = `<section class="panel trend">
    <div class="panel-head"><div><h2>${esc(t('trend_title'))}</h2><small class="muted">${esc(t('trend_sub'))}</small></div>
      <div class="legend"><span class="lg-all">${esc(t('trend_reported'))}</span><span class="lg-done">${esc(t('trend_fixed'))}</span></div></div>
    <div class="tchart" role="img" aria-label="${esc(series.map((x) => `${mLabel(x.mm)}: ${x.all} / ${x.done}`).join('، '))}">
      ${series.map((x, i) => `<a class="tcol ${i === series.length - 1 ? 'cur' : ''}" href="#/faults?tab=all&m=${x.mm}">
        <span class="tbars"><i class="ta" style="height:${x.all / tmax * 100}%"><em>${num(x.all)}</em></i><i class="td" style="height:${x.done / tmax * 100}%"></i></span>
        <small>${esc(mLabel(x.mm))}</small></a>`).join('')}
    </div></section>`;

  // ---- needs attention ----
  const PR = { urgent: 0, high: 1, normal: 2, low: 3 };
  const attF = openF.slice().sort((a, c) => (PR[a.priority] ?? 9) - (PR[c.priority] ?? 9) || (c.hours_open || 0) - (a.hours_open || 0)).slice(0, 5);
  const attItems = [
    ...attF.map((f) => `<li><a href="#/f/${f.no}"><span class="ai ${f.priority === 'urgent' || f.device_down ? 'bad' : 'warn'}">${ICON.alert}</span>
      <span class="at"><b>${esc(f.title)}</b><small>${f.ecn ? `<span class="ecn">${esc(f.ecn)}</span> ` : ''}${esc(f.branch_code || '')} · ${esc(hrs(f.hours_open))}</small></span>
      <span class="chip ${f.priority === 'urgent' ? 'bad' : ''}">${esc(t('fs_' + f.status))}</span></a></li>`),
    ...(att.data || []).filter((e) => e.status === 'out_of_service').slice(0, Math.max(0, 6 - attF.length)).map((e) => `<li><a href="#/e/${encodeURIComponent(e.ecn)}">
      <span class="ai bad">${ICON.box}</span><span class="at"><b>${esc(e.name)}</b><small><span class="ecn">${esc(e.ecn)}</span> ${esc(e.branch_code || '')}</small></span>${statusChip(e.status)}</a></li>`),
    ...(pmLate ? [`<li><a href="#/pm?tab=overdue"><span class="ai warn">${ICON.calendar}</span><span class="at"><b>${esc(t('att_pm_late', { n: num(pmLate) }))}</b><small>${esc(t('att_pm_late_sub'))}</small></span></a></li>`] : []),
  ];
  const attention = `<section class="panel attention">
    <div class="panel-head"><h2>${esc(t('needs_you'))}</h2>${canReport() ? `<a class="btn sm" href="#/faults/new">${ICON.plus}<span>${esc(t('report_fault'))}</span></a>` : ''}</div>
    ${attItems.length ? `<ul class="att-list">${attItems.join('')}</ul>` : `<div class="all-good">${ICON.check}<b>${esc(t('all_good'))}</b><small class="muted">${esc(t('all_good_sub'))}</small></div>`}
  </section>`;

  $('#dashBody').innerHTML = `
    ${kpis}
    <div class="dash-2">${trend}${attention}</div>

    <section class="fleet" aria-label="${esc(t(sec === 'it' ? 'total_it' : 'total_equipment'))}">
      <a class="fleet-total" href="#/equipment"><span>${esc(t(sec === 'it' ? 'total_it' : 'total_equipment'))}</span><b>${num(total)}</b>
        <small>${esc(t('fleet_ready', { p: ready }))}</small></a>
      <div class="fleet-body">
        <div class="fleet-bar" role="img" aria-label="${esc(STATUSES.map((st) => `${statusLabel(st)} ${bs[st] || 0}`).join('، '))}">
          ${STATUSES.filter((st) => bs[st]).map((st) => `<i class="fb-${st}" style="flex:${bs[st]}"></i>`).join('') || '<i class="fb-empty" style="flex:1"></i>'}</div>
        <div class="fleet-legend">${STATUSES.map((st) => `<a class="fl fl-${st}" href="#/equipment?status=${st}"><i></i><span>${esc(statusLabel(st))}</span><b>${num(bs[st] || 0)}</b></a>`).join('')}</div>
      </div>
    </section>

    <section class="branch-grid">
      ${(s.by_branch || []).map((x) => `
        <a class="branch-card" href="#/equipment?branch=${x.id}">
          <div class="bc-head"><span class="code">${esc(x.code)}</span><b>${esc(nm(x))}</b></div>
          <div class="bc-num">${num(x.total)}<small>${esc(t('devices'))}</small></div>
          <div class="bc-foot"><span class="ok">${num(x.operational)} ${esc(statusLabel('operational'))}</span>
          <span class="warn">${num(x.attention)} ${esc(t('need_attention'))}</span></div>
        </a>`).join('')}
    </section>

    <div class="grid-2">
    <section class="panel tabbed" id="distPanel">
      <div class="tabs" role="tablist">
        ${[['st', t('dist_status')], ['dep', t('dist_department')], ['cat', t('dist_category')], ['man', t('dist_manufacturer')]].map(([k, l], i) =>
          `<button role="tab" class="tab ${i ? '' : 'on'}" data-tab="${k}" aria-selected="${!i}">${esc(l)}</button>`).join('')}
      </div>
      <div class="tab-body" data-body="st">${bars(STATUSES.map((st) => ({ st, n: bs[st] || 0 })).filter((x) => x.n), (r) => statusLabel(r.st))}</div>
      <div class="tab-body" data-body="dep" hidden>${bars(s.by_department || [], (r) => nm(r))}</div>
      <div class="tab-body" data-body="cat" hidden>${bars(s.by_category || [], (r) => nm(r))}</div>
      <div class="tab-body" data-body="man" hidden>${bars(s.by_manufacturer || [], (r) => r.name)}</div>
    </section>

    <section class="panel tabbed" id="listPanel">
      <div class="tabs" role="tablist">
        <button role="tab" class="tab on" data-tab="att" aria-selected="true">${ICON.alert}${esc(t('requiring_attention'))}</button>
        <button role="tab" class="tab" data-tab="new" aria-selected="false">${esc(t('recently_added'))}</button>
        <button role="tab" class="tab" data-tab="mod" aria-selected="false">${esc(t('recently_modified'))}</button>
      </div>
      <div class="tab-body" data-body="att">${s.warranty_expiring ? `<p class="hint">${esc(t('warranty_soon', { n: num(s.warranty_expiring) }))}</p>` : ''}${eqList(att.data, 'updated_at')}</div>
      <div class="tab-body" data-body="new" hidden>${eqList(recentAdd.data, 'created_at')}</div>
      <div class="tab-body" data-body="mod" hidden>${eqList(recentMod.data, 'updated_at')}</div>
    </section>
    </div>`;
  view.querySelectorAll('.tabbed').forEach((panel) => panel.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => {
    panel.querySelectorAll('[data-tab]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', x === b); });
    panel.querySelectorAll('[data-body]').forEach((x) => x.hidden = x.dataset.body !== b.dataset.tab);
  }));
}
