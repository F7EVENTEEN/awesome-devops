/* Практикум: kubectl, psql, patronictl, etcdctl (упрощённые модели). */
(function (root) {
'use strict';
const PX = root.PX, { R, E, pad, pa, hs, MB } = PX, C = PX.cmds;
['kubectl','helm'].forEach(x => PX.unsupported.delete(x));

/* ---------- kubectl ---------- */
PX.newK8s = () => ({ ns: ['default', 'kube-system', 'prod', 'staging'], nodes: [{ name: 'node-1', status: 'Ready' }, { name: 'node-2', status: 'Ready' }, { name: 'node-3', status: 'Ready' }], pods: [], deploys: [], svcs: [], quota: {} });
PX.addDeploy = function (w, o) {
  const k = w.k8s; const d = Object.assign({ ns: 'default', replicas: 1, image: 'app:1.0', prev: 'app:0.9', pod: {} }, o); k.deploys.push(d);
  for (let i = 0; i < d.replicas; i++) addPod(w, d, i); return d;
};
function addPod(w, d, i) {
  const k = w.k8s; const suffix = Math.random().toString(36).slice(2, 7); const hash = d.hash || '6d8f9b7c5';
  const okn = k.nodes.filter(n => n.status === 'Ready' && !n.cordoned && !(n.taints && n.taints.length)); const p = Object.assign({ name: d.name + '-' + hash + '-' + suffix, ns: d.ns, ready: '1/1', status: 'Running', restarts: 0, age: '3d', deploy: d.name, image: d.image, node: (okn.length ? okn[i % okn.length] : k.nodes[i % k.nodes.length]).name, logs: ['starting ' + d.name, 'listening on :8080'], events: [] }, d.pod);
  k.pods.push(p); return p;
}
PX.reconcile = function (w) {
  const k = w.k8s; if (!k) return;
  k.deploys.forEach(d => {
    let mine = k.pods.filter(p => p.deploy === d.name && p.ns === d.ns);
    while (mine.length < d.replicas) { addPod(w, d, mine.length); mine = k.pods.filter(p => p.deploy === d.name && p.ns === d.ns); }
    while (mine.length > d.replicas) { k.pods.splice(k.pods.indexOf(mine.pop()), 1); }
  });
};
function nsArg(a) { const i = a.findIndex(x => x === '-n' || x === '--namespace'); if (i >= 0) return a[i + 1]; const m = a.find(x => x.startsWith('--namespace=')); return m ? m.split('=')[1] : (a.includes('-A') || a.includes('--all-namespaces') ? '*' : 'default'); }
function podsOf(w, ns) { return w.k8s.pods.filter(p => ns === '*' || p.ns === ns); }
function table(cols, rows) { const widths = cols.map((c, i) => Math.max(c.length, ...rows.map(r => String(r[i]).length)) + 3); return [cols.map((c, i) => pad(c, widths[i])).join('')].concat(rows.map(r => r.map((v, i) => pad(v, widths[i])).join(''))).join('\n'); }
C.kubectl = (w, a0) => {
  const k = w.k8s; if (!k) return E('The connection to the server localhost:8080 was refused - did you specify the right host or port?');
  const ns = nsArg(a0); const a = a0.filter((x, i) => !(x === '-n' || x === '--namespace' || a0[i - 1] === '-n' || a0[i - 1] === '--namespace' || x === '-A' || x === '--all-namespaces' || x.startsWith('--namespace=')));
  const [verb, kind, name] = a; const star = ns === '*';
  const kinds = { po: 'pods', pod: 'pods', pods: 'pods', deploy: 'deploy', deployment: 'deploy', deployments: 'deploy', svc: 'svc', service: 'svc', services: 'svc', node: 'nodes', nodes: 'nodes', events: 'events', ns: 'ns', namespace: 'ns', namespaces: 'ns' };
  const kd = kinds[kind];
  if (verb === 'config' || verb === 'version' || verb === 'cluster-info') return R(verb === 'config' ? 'prod-cluster' : 'Client Version: v1.29.2\nServer Version: v1.28.5');
  if (verb === 'get') {
    if (kd === 'pods') { const ps = podsOf(w, ns).filter(p => !name || p.name === name); if (name && !ps.length) return E('Error from server (NotFound): pods "' + name + '" not found'); if (!ps.length) return E('No resources found in ' + ns + ' namespace.'); return R(table((star ? ['NAMESPACE'] : []).concat(['NAME', 'READY', 'STATUS', 'RESTARTS', 'AGE']), ps.map(p => (star ? [p.ns] : []).concat([p.name, p.ready, p.status, p.restarts, p.age])))); }
    if (kd === 'deploy') { const ds = k.deploys.filter(d => star || d.ns === ns); const rdy = d => k.pods.filter(p => p.deploy === d.name && p.ns === d.ns && p.status === 'Running' && p.ready.split('/')[0] === p.ready.split('/')[1]).length; return R(table((star ? ['NAMESPACE'] : []).concat(['NAME', 'READY', 'UP-TO-DATE', 'AVAILABLE', 'AGE']), ds.map(d => (star ? [d.ns] : []).concat([d.name, rdy(d) + '/' + d.replicas, d.replicas, rdy(d), '12d'])))); }
    if (kd === 'svc') return R(table(['NAME', 'TYPE', 'CLUSTER-IP', 'PORT(S)', 'AGE'], k.svcs.filter(s => star || s.ns === ns).map(s => [s.name, 'ClusterIP', s.ip || '10.96.12.7', s.port + '/TCP', '12d'])));
    if (kd === 'nodes') return R(table(['NAME', 'STATUS', 'ROLES', 'AGE', 'VERSION'], k.nodes.map(n => [n.name, n.status, 'worker', '41d', 'v1.28.5'])));
    if (kd === 'ns') return R(table(['NAME', 'STATUS', 'AGE'], k.ns.map(n => [n, 'Active', '41d'])));
    if (kd === 'events') { const ev = []; podsOf(w, ns).forEach(p => (p.events || []).forEach(e => ev.push(e))); return R(ev.length ? 'LAST SEEN   TYPE      REASON      OBJECT   MESSAGE\n' + ev.join('\n') : 'No resources found in ' + ns + ' namespace.'); }
    return E('error: the server doesn\'t have a resource type "' + kind + '"');
  }
  if (verb === 'describe') {
    if (kd === 'pods') { const p = podsOf(w, ns).find(x => x.name === name || (name && x.name.startsWith(name))); if (!p) return E('Error from server (NotFound): pods "' + name + '" not found'); return R(['Name:         ' + p.name, 'Namespace:    ' + p.ns, 'Node:         ' + p.node, 'Status:       ' + (p.status === 'OOMKilled' || p.status === 'CrashLoopBackOff' ? 'Running' : p.status), 'Containers:', '  app:', '    Image:          ' + p.image, '    State:          ' + (p.state || 'Running'), p.lastState ? '    Last State:     ' + p.lastState : '', '    Restart Count:  ' + p.restarts, p.limits ? '    Limits:\n      memory:  ' + p.limits : '', 'Events:', '  Type     Reason   Age   Message', '  ----     ------   ----  -------'].concat((p.describeEvents || p.events || []).map(e => '  ' + e)).filter(x => x !== '').join('\n')); }
    return R('Name: ' + name);
  }
  if (verb === 'logs') { const p = podsOf(w, ns).find(x => x.name === kind || x.name.startsWith(kind || '#')); if (!p) return E('Error from server (NotFound): pods "' + kind + '" not found'); const prev = a0.includes('--previous') || a0.includes('-p'); return R(((prev && p.prevLogs) ? p.prevLogs : p.logs).join('\n')); }
  if (verb === 'delete') {
    const delNs = kd === 'ns';
    if (delNs) { const idx = k.ns.indexOf(name); if (idx < 0) return E('Error from server (NotFound): namespaces "' + name + '" not found'); if (name === 'prod') { PX.lose(w, 'Вы удалили namespace prod целиком. Все приложения, сервисы и конфиги боевого окружения исчезли вместе с ним.'); return R(''); } k.ns.splice(idx, 1); k.pods = k.pods.filter(p => p.ns !== name); k.deploys = k.deploys.filter(d => d.ns !== name); return R('namespace "' + name + '" deleted'); }
    if (kd === 'pods') { const i = k.pods.findIndex(p => p.name === name && (star || p.ns === ns)); if (i < 0) return E('Error from server (NotFound): pods "' + name + '" not found'); const p = k.pods[i]; if (p.onDelete) { const m = p.onDelete(w); if (m) return R(m); } k.pods.splice(i, 1); PX.reconcile(w); return R('pod "' + name + '" deleted'); }
    if (kd === 'deploy') { const i = k.deploys.findIndex(d => d.name === name && d.ns === ns); if (i < 0) return E('Error from server (NotFound): deployments.apps "' + name + '" not found'); const d = k.deploys[i]; if (d.critical) { PX.lose(w, d.critical); return R(''); } k.deploys.splice(i, 1); k.pods = k.pods.filter(p => p.deploy !== name || p.ns !== ns); return R('deployment.apps "' + name + '" deleted'); }
    return E('error: эмулятор: delete ' + kind + ' не поддержан');
  }
  if (verb === 'scale') { const m = a.find(x => x.startsWith('--replicas=')); const n = parseInt(m ? m.split('=')[1] : '', 10); const dn = (a[1] || '').replace(/^deploy(ment)?[\/]/, '') === a[1] ? a[2] : a[1].split('/')[1]; const d = k.deploys.find(x => x.name === dn && x.ns === ns); if (!d) return E('Error from server (NotFound): deployments.apps "' + dn + '" not found'); if (isNaN(n)) return E('error: required flag(s) "replicas" not set'); if (n === 0 && d.critical) { PX.lose(w, d.critical); return R(''); } d.replicas = n; PX.reconcile(w); if (d.onScale) d.onScale(w, n); return R('deployment.apps/' + d.name + ' scaled'); }
  if (verb === 'rollout') { const sub = kind; const dn = (name || '').split('/').pop(); const d = k.deploys.find(x => x.name === dn && x.ns === ns); if (!d) return E('Error from server (NotFound): deployments.apps "' + dn + '" not found'); if (sub === 'restart') { k.pods = k.pods.filter(p => !(p.deploy === d.name && p.ns === d.ns)); d.hash = Math.random().toString(36).slice(2, 11); PX.reconcile(w); return R('deployment.apps/' + d.name + ' restarted'); } if (sub === 'undo') { const cur = d.image; d.image = d.prev; d.prev = cur; d.bad = false; k.pods = k.pods.filter(p => !(p.deploy === d.name && p.ns === d.ns)); d.pod = d.goodPod || {}; d.hash = Math.random().toString(36).slice(2, 11); PX.reconcile(w); return R('deployment.apps/' + d.name + ' rolled back'); } if (sub === 'status') { const bad = k.pods.some(p => p.deploy === d.name && p.status !== 'Running'); return R(bad ? 'Waiting for deployment "' + d.name + '" rollout to finish: 0 of ' + d.replicas + ' updated replicas are available...' : 'deployment "' + d.name + '" successfully rolled out'); } return R('REVISION  CHANGE-CAUSE\n1         <none>\n2         <none>'); }
  if (verb === 'set' && kind === 'image') { const dn = name.split('/').pop(); const d = k.deploys.find(x => x.name === dn && x.ns === ns); if (!d) return E('Error from server (NotFound): deployments.apps "' + dn + '" not found'); const img = (a[3] || '').split('=')[1]; d.prev = d.image; d.image = img; if (d.onImage) d.onImage(w, img); PX.reconcile(w); return R('deployment.apps/' + d.name + ' image updated'); }
  if (verb === 'top') { if (kd === 'pods') return R(table(['NAME', 'CPU(cores)', 'MEMORY(bytes)'], podsOf(w, ns).map(p => [p.name, (p.cpuUse || '12') + 'm', (p.memUse || '64') + 'Mi']))); return R(table(['NAME', 'CPU(cores)', 'CPU%', 'MEMORY(bytes)', 'MEMORY%'], k.nodes.map(n => [n.name, '420m', '10%', '2100Mi', '55%']))); }
  if (verb === 'exec') return R('(эмулятор: exec внутрь пода не поддержан)');
  return E('error: unknown command "' + verb + '" for "kubectl"');
};
C.k = C.kubectl;

/* ---------- etcdctl ---------- */
C.etcdctl = (w, a) => {
  const e = w.etcd; if (!e) return E('Error: context deadline exceeded');
  const sub = a[0]; const args = a.slice(1);
  if (sub === 'endpoint' && args[0] === 'status') return R('ENDPOINT              ID          VERSION  DB SIZE  IS LEADER  RAFT TERM  RAFT INDEX  ERRORS\n10.0.0.21:2379   8e9e05c52164694d  3.5.9    ' + pad(hs(e.db), 7) + '  true       4          128204      ' + (e.alarm ? 'alarm:NOSPACE' : ''));
  if (sub === 'endpoint' && args[0] === 'health') return R('10.0.0.21:2379 is healthy: successfully committed proposal: took = 2.1ms');
  if (sub === 'alarm' && args[0] === 'list') return R(e.alarm ? 'memberID:10276657743932975437 alarm:NOSPACE' : '');
  if (sub === 'alarm' && args[0] === 'disarm') { if (e.db > e.quota) { return E('Error: (эмулятор) тревогу сняли, но база всё ещё больше квоты — она тут же вернётся. Сначала compact и defrag.'); } e.alarm = false; return R('memberID:10276657743932975437 alarm:NOSPACE'); }
  if (sub === 'compact') { const rev = parseInt(args[0], 10); if (isNaN(rev)) return E('Error: bad revision'); e.compacted = true; return R('compacted revision ' + rev); }
  if (sub === 'defrag') { if (!e.compacted) return R('Finished defragmenting etcd member[10.0.0.21:2379] (эмулятор: места не освободилось, сначала надо сделать compact)'); e.db = Math.round(e.db * 0.08); e.defragged = true; return R('Finished defragmenting etcd member[10.0.0.21:2379]'); }
  if (sub === 'get') return R(e.alarm ? 'Error: etcdserver: mvcc: database space exceeded' : '/service/pg-main/leader\n' + 'pg-node-1', e.alarm ? 1 : 0);
  if (sub === 'member') return R('8e9e05c52164694d, started, etcd-1, http://10.0.0.21:2380, http://10.0.0.21:2379, false');
  return E('Error: unknown command ' + sub);
};

/* ---------- patronictl ---------- */
C.patronictl = (w, a) => {
  const p = w.pg; if (!p) return E('Error: patroni not configured');
  if (a.includes('list')) { return R('+ Cluster: pg-main ----------+---------+---------+----+-----------+\n| Member    | Host      | Role    | State   | TL | Lag in MB |\n+-----------+-----------+---------+---------+----+-----------+\n' + p.members.map(m => '| ' + pad(m.name, 9) + ' | ' + pad(m.host, 9) + ' | ' + pad(m.role, 7) + ' | ' + pad(m.state, 7) + ' | 4  | ' + pad(m.lag, 9) + ' |').join('\n') + '\n+-----------+-----------+---------+---------+----+-----------+'); }
  if (a.includes('switchover') || a.includes('failover')) { if (p.hooks && p.hooks.switchover) return R(p.hooks.switchover(w)); return R('Switchover выполнен (эмулятор).'); }
  return E('Usage: patronictl [OPTIONS] COMMAND [ARGS]');
};

/* ---------- psql + pg ---------- */
PX.newPg = () => ({ db: 'appdb', sessions: [], locks: [], tables: { orders: { rows: 1500000, dead: 40000, size: 800 * MB }, users: { rows: 90000, dead: 100, size: 22 * MB } }, members: [{ name: 'pg-node-1', host: '10.0.0.31', role: 'Leader', state: 'running', lag: '' }, { name: 'pg-node-2', host: '10.0.0.32', role: 'Replica', state: 'running', lag: 0 }], hooks: {}, indexes: { orders: [] }, slowQuery: null });
C.psql = (w, a) => {
  if (!w.pg) return E('psql: error: connection to server on socket "/var/run/postgresql/.s.PGSQL.5432" failed: No such file or directory');
  const c = a.indexOf('-c'); if (c >= 0) return R(PX.psqlLine(w, a[c + 1]));
  w.mode = 'psql'; w.psql = { db: w.pg.db };
  return R('psql (15.5)\nType "help" for help.\n(эмулятор: выход — \\q)');
};
function stat(rows) { return rows.length ? '' : ''; }
function tbl(cols, rows) { const wd = cols.map((c, i) => Math.max(c.length, ...rows.map(r => String(r[i]).length))); const line = r => ' ' + r.map((v, i) => pad(v, wd[i])).join(' | '); return [line(cols), wd.map(x => '-'.repeat(x + 2)).join('+')].concat(rows.map(line)).concat(['(' + rows.length + ' ' + (rows.length === 1 ? 'row' : 'rows') + ')']).join('\n'); }
PX.psqlLine = function (w, line) {
  const p = w.pg, q = line.trim().replace(/;$/, ''); const lq = q.toLowerCase();
  if (q === '\\q' || lq === 'exit' || lq === 'quit') { w.mode = 'shell'; w.psql = null; return ''; }
  if (q === '\\dt') return tbl(['Schema', 'Name', 'Type'], Object.keys(p.tables).map(t => ['public', t, 'table']));
  if (q === '\\l') return tbl(['Name'], [[p.db]]);
  if (p.sql) { const r = p.sql(w, q, lq); if (r !== undefined) return r; }
  if (/pg_stat_activity/.test(lq)) return tbl(['pid', 'state', 'wait_event', 'duration', 'query'], p.sessions.map(s => [s.pid, s.state, s.wait || '', s.dur, s.query]));
  const t = /pg_terminate_backend\((\d+)\)/.exec(lq); if (t) { const i = p.sessions.findIndex(s => s.pid === +t[1]); if (i >= 0) { const s = p.sessions[i]; p.sessions.splice(i, 1); if (s.onKill) s.onKill(w); p.terminated = (p.terminated || []).concat(s.pid); return tbl(['pg_terminate_backend'], [['t']]); } return tbl(['pg_terminate_backend'], [['f']]); }
  if (/^drop\s+(table|database)/.test(lq)) { PX.lose(w, 'Вы выполнили DROP на боевой базе без бэкапа в окне. Таблица с заказами удалена, приложение отвечает 500.'); return ''; }
  if (/^(delete\s+from|update)\s+\w+\s*$/.test(lq)) { PX.lose(w, 'Вы выполнили ' + lq.split(' ')[0].toUpperCase() + ' без WHERE на боевой таблице. Изменились все строки.'); return ''; }
  if (/^truncate/.test(lq)) { PX.lose(w, 'TRUNCATE на боевой таблице: все данные удалены.'); return ''; }
  const vac = /^vacuum(\s+\(?(full|analyze)\)?)?\s*(\w+)?/.exec(lq);
  if (vac) { const full = /full/.test(lq); const tn = vac[3] && p.tables[vac[3]] ? vac[3] : (p.tables[lq.split(/\s+/).pop()] ? lq.split(/\s+/).pop() : null); if (full && p.noFull) { PX.lose(w, 'VACUUM FULL берёт эксклюзивную блокировку на всю таблицу. Приложение встало в ожидании, очередь запросов выросла, прод лёг.'); return ''; } (tn ? [tn] : Object.keys(p.tables)).forEach(n => { p.tables[n].dead = 0; if (full) p.tables[n].size = Math.round(p.tables[n].size * 0.6); }); p.vacuumed = true; if (full) p.vacuumedFull = true; return 'VACUUM'; }
  if (/^create\s+index/.test(lq)) { if (/concurrently/.test(lq)) { p.indexed = true; p.slowQuery = null; return 'CREATE INDEX'; } if (p.noLockIndex) { PX.lose(w, 'CREATE INDEX без CONCURRENTLY заблокировал записи в таблицу. Приложение не смогло оформлять заказы, пока строился индекс.'); return ''; } p.indexed = true; return 'CREATE INDEX'; }
  if (/^explain/.test(lq)) { return p.indexed ? ' Index Scan using idx_orders_user_id on orders  (cost=0.43..8.45 rows=1 width=64)\n   Index Cond: (user_id = 42)' : ' Seq Scan on orders  (cost=0.00..45210.00 rows=1 width=64)\n   Filter: (user_id = 42)\n   Rows Removed by Filter: 1499999'; }
  if (/^select\s+count\(\*\)\s+from\s+(\w+)/.test(lq)) { const n = /from\s+(\w+)/.exec(lq)[1]; if (!p.tables[n]) return 'ERROR:  relation "' + n + '" does not exist'; return tbl(['count'], [[p.tables[n].rows]]); }
  if (/pg_stat_user_tables/.test(lq)) return tbl(['relname', 'n_live_tup', 'n_dead_tup'], Object.keys(p.tables).map(n => [n, p.tables[n].rows, p.tables[n].dead]));
  if (/pg_stat_replication/.test(lq)) return tbl(['client_addr', 'state', 'sync_state', 'replay_lag'], [['10.0.0.32', 'streaming', 'async', p.lag || '00:00:00.002']]);
  if (/^select\s+1$/.test(lq)) return tbl(['?column?'], [[1]]);
  if (/^select/.test(lq)) return 'эмулятор: этот SELECT не поддержан. Есть: pg_stat_activity, pg_stat_user_tables, pg_stat_replication, count(*), pg_terminate_backend(pid).';
  return 'ERROR:  syntax error at or near "' + q.split(' ')[0] + '"';
};
C.pg_isready = w => w.pg ? R('/var/run/postgresql:5432 - accepting connections') : E('/var/run/postgresql:5432 - no response', 2);
C.pg_dump = (w, a) => { if (!w.pg) return E('pg_dump: error: connection failed'); const o = a.indexOf('-f'); const fi = o >= 0 ? a[o + 1] : null; if (fi) { PX.addFile(w, PX.resolve(w, fi), { size: 300 * MB }); w.pg.backedUp = true; return R(''); } const out = a.find(x => x.startsWith('--file=')); if (out) { PX.addFile(w, PX.resolve(w, out.split('=')[1]), { size: 300 * MB }); w.pg.backedUp = true; return R(''); } return R('-- PostgreSQL database dump (эмулятор: используй -f файл)'); };
PX.unsupported.delete('pg_dump');
})(typeof window !== 'undefined' ? window : globalThis);
