import { canReport } from '../lib.js';
import { isLate } from './faults.js';
import { sb, state, t, esc, $, num, nm, options, statusChip, statusLabel, STATUSES, fmtDate, visibleBranches, ICON, curSection, sectionSwitch, bindSectionSwitch, sectionLabel, myFaultSections } from '../lib.js';

export async function render(view, _args, ctx) {
  ctx.setTitle(t('nav_dashboard'));
  const branch = sessionStorage.getItem('neh.dashBranch') || '';
  const sec = curSection();
  view.innerHTML = `
    <div class="page-head">
      <div><h1>${esc(t('dashboard_title'))}</h1><p class="muted">${esc(t(sec === 'it' ? 'dashboard_sub_it' : 'dashboard_sub'))}</p></div>
      <div class="row gap-s">
        <label class="sr-only" for="dashBranch">${esc(t('branch'))}</label>
        <select id="dashBranch" class="select">${options(visibleBranches(), branch, { empty: t('all_branches') })}</select>
        <a class="btn" href="#/equipment" aria-label="${esc(t('search_equipment'))}">${ICON.search}<span>${esc(t('search_equipment'))}</span></a>
        <button class="btn primary" id="dScan">${ICON.qr}<span>${esc(t('scan_device_btn'))}</span></button>
      </div>
    </div>
    ${sectionSwitch('dashSec')}
    <div id="dashBody"><div class="loading"><span class="spinner"></span></div></div>`;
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
  const [stats, recentAdd, recentMod, att, fo] = await Promise.all([
    sb.rpc('dashboard_stats', { p_branch: b, p_section: sec }), recentQ('created_at'), recentQ('updated_at'), attQ, fq,
  ]);
  for (const r of [stats, recentAdd, recentMod, att]) if (r.error) throw r.error;
  const openF = fo.error ? [] : fo.data;
  if (!ctx.isCurrent()) return;
  const s = stats.data, bs = s.by_status || {};

  const card = (label, value, cls, href) => `<a class="stat ${cls}" href="${href}"><span>${esc(label)}</span><b>${num(value)}</b></a>`;
  const bars = (rows, labelFn) => {
    const max = Math.max(1, ...rows.map((r) => r.n));
    return rows.length ? rows.slice(0, 8).map((r) => `<div class="bar-row"><span class="bl">${esc(labelFn(r))}</span>
      <span class="bar"><i style="width:${(r.n / max) * 100}%"></i></span><b>${num(r.n)}</b></div>`).join('') : `<p class="muted">${esc(t('no_data'))}</p>`;
  };
  const eqList = (rows, dateCol) => rows.length ? `<ul class="mini-list">${rows.map((r) => `
      <li><a href="#/e/${encodeURIComponent(r.ecn)}"><span class="ecn">${esc(r.ecn)}</span><span class="nm">${esc(r.name)}</span>
      ${statusChip(r.status)}<small class="muted">${fmtDate(r[dateCol])}</small></a></li>`).join('')}</ul>` : `<p class="muted">${esc(t('no_data'))}</p>`;
  const total = s.total || 0;
  const fBy = (x) => openF.filter((f) => f.section === x).length;
  const fSplit = myFaultSections().length > 1 && openF.length ? `<span class="fs-split">${myFaultSections().filter(fBy).map((x) => `<span class="sec-tag ${x}">${esc(sectionLabel(x))} ${num(fBy(x))}</span>`).join(' ')}</span>` : '';

  $('#dashBody').innerHTML = `
    <section class="stats">
      ${card(t(sec === 'it' ? 'total_it' : 'total_equipment'), total, 'total', '#/equipment')}
      ${STATUSES.map((st) => card(statusLabel(st), bs[st] || 0, 'st-' + st, '#/equipment?status=' + st)).join('')}
    </section>

    <a class="fault-strip ${openF.some((x) => x.priority === 'urgent') ? 'urgent' : ''}" href="#/faults">
      <span class="fs-ico">${ICON.alert}</span>
      <span><b>${num(openF.length)}</b> ${esc(t('open_faults'))}${openF.filter((x) => x.status === 'open').length ? ` · <b>${num(openF.filter((x) => x.status === 'open').length)}</b> ${esc(t('not_taken'))}` : ''}${openF.filter((x) => x.priority === 'urgent').length ? ` · <b class="bad">${num(openF.filter((x) => x.priority === 'urgent').length)} ${esc(t('pr_urgent'))}</b>` : ''}${openF.filter(isLate).length ? ` · <b class="bad">${num(openF.filter(isLate).length)} ${esc(t('late'))}</b>` : ''}</span>
      ${fSplit}${canReport() ? `<span class="btn sm">${esc(t('report_fault'))}</span>` : ''}
    </a>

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
