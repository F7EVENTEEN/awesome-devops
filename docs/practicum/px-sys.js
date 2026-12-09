/* Практикум: службы, журнал, диск и ввод-вывод, сеть, Docker. */
(function (root) {
'use strict';
const PX = root.PX;
const { R, E, pad, pa, hs, resolve, MB, GB } = PX;
const C = PX.cmds;
['nc', 'tr', 'scp', 'rsync'].forEach(x => PX.unsupported.delete(x));

/* ---------- systemctl ---------- */
const unitName = n => n.replace(/\.service$/, '');
function fmtStatus(w, s) {
  const lines = [];
  const dot = s.state === 'active' ? '●' : s.state === 'failed' ? '×' : '○';
  lines.push(dot + ' ' + s.name + '.service - ' + s.desc);
  lines.push('     Loaded: loaded (/lib/systemd/system/' + s.name + '.service; ' + (s.enabled ? 'enabled' : 'disabled') + '; preset: enabled)');
  if (s.state === 'active') lines.push('     Active: active (running) since ' + s.activeSince + '; ' + s.ago);
  else if (s.state === 'failed') lines.push('     Active: failed (Result: ' + (s.result || 'exit-code') + ') since ' + s.activeSince + '; ' + s.ago);
  else if (s.oneshot && s.lastOk) lines.push('     Active: inactive (dead) since ' + s.activeSince + '; ' + s.ago);
  else lines.push('     Active: inactive (dead)');
  if (s.statusExtra && s.state === 'failed') s.statusExtra.forEach(l => lines.push(l));
  if (s.state === 'active') {
    lines.push('   Main PID: ' + s.pid + ' (' + (s.cmd || '').split(' ')[0].split('/').pop() + ')');
    lines.push('      Tasks: 3 (limit: 4600)');
    const pr = w.procs.find(p => p.pid === s.pid);
    lines.push('     Memory: ' + (pr ? hs(pr.mem * MB) : '10.0M'));
  }
  const log = s.log.slice(-8);
  if (log.length) { lines.push(''); log.forEach(l => lines.push(/^[A-Z][a-z]{2} \d/.test(l) ? l : 'Dec 09 14:0' + (3 + (log.indexOf(l) % 3)) + ':' + pad(10 + log.indexOf(l) * 7, 2) + ' ' + w.host + ' ' + s.name + '[' + (s.pid || 1) + ']: ' + l)); }
  return lines.join('\n');
}
C.systemctl = (w, a) => {
  const { f, L, pos } = pa(a);
  const sub = pos[0]; let name = pos[1] && unitName(pos[1]);
  if (!sub) return R('UNIT  LOAD  ACTIVE SUB  DESCRIPTION');
  if (sub === 'list-timers') {
    const rows = ['NEXT                        LEFT          LAST                        PASSED       UNIT                         ACTIVATES'];
    w.timers.forEach(t => rows.push(pad(t.next, 28) + pad(t.left, 14) + pad(t.last, 28) + pad(t.passed, 13) + pad(t.unit, 29) + t.activates));
    rows.push('', w.timers.length + ' timers listed.'); return R(rows.join('\n'));
  }
  if (sub === 'list-units' || sub === 'list-unit-files') {
    const failed = f.failed || L.failed || a.includes('--failed') || a.includes('--state=failed');
    const rows = ['UNIT                       LOAD   ACTIVE SUB     DESCRIPTION'];
    Object.values(w.svcs).filter(s => !failed || s.state === 'failed').forEach(s => rows.push(pad(s.name + '.service', 27) + 'loaded ' + pad(s.state, 7) + pad(s.state === 'active' ? 'running' : s.state === 'failed' ? 'failed' : 'dead', 8) + s.desc));
    return R(rows.join('\n'));
  }
  if (sub === 'daemon-reload') return R('');
  if (!name) return E('Too few arguments.');
  if (sub === 'status' && /\.timer$/.test(pos[1])) {
    const t = w.timers.find(x => x.unit === pos[1]); if (!t) return E('Unit ' + pos[1] + ' could not be found.', 4);
    return R('● ' + t.unit + ' - Daily rotation of log files\n     Loaded: loaded (/lib/systemd/system/' + t.unit + '; enabled; preset: enabled)\n     Active: active (waiting) since Tue 2026-11-17 09:12:44 UTC; 3 weeks 1 day ago\n    Trigger: ' + t.next + '; ' + t.left + ' left\n   Triggers: ● ' + t.activates);
  }
  const s = w.svcs[name];
  if (!s) return E('Unit ' + name + '.service could not be found.', sub === 'status' ? 4 : 5);
  if (sub === 'status') return R(fmtStatus(w, s), s.state === 'active' ? 0 : 3);
  if (sub === 'is-active') return R(s.state, s.state === 'active' ? 0 : 3);
  if (sub === 'enable') { s.enabled = true; return R('Created symlink /etc/systemd/system/multi-user.target.wants/' + name + '.service.'); }
  if (sub === 'disable') { s.enabled = false; return R('Removed /etc/systemd/system/multi-user.target.wants/' + name + '.service.'); }
  if (sub === 'start') { const r = PX.startSvc(w, name); return r.ok ? R('') : E(r.msg); }
  if (sub === 'stop') { PX.stopSvc(w, name); if (s.onStop) s.onStop(w); return R(''); }
  if (sub === 'restart' || sub === 'reload') { if (sub === 'restart') PX.stopSvc(w, name); const r = PX.startSvc(w, name); return r.ok ? R('') : E(r.msg); }
  return E('Unknown command verb ' + sub + '.');
};
C.service = (w, a) => C.systemctl(w, [a[1], a[0]]);
C.logrotate = (w, a) => {
  const { f, pos } = pa(a);
  if (f.d) return R('reading config file /etc/logrotate.conf\nincluding /etc/logrotate.d\nhandling 14 logs\n\nrotating pattern: /var/log/*.log  after 1 days (7 rotations)');
  const r = PX.startSvc(w, 'logrotate'); return r.ok ? R('') : E(r.msg);
};
C.nginx = (w, a) => a.includes('-t') ? R('nginx: the configuration file /etc/nginx/nginx.conf syntax is ok\nnginx: configuration file /etc/nginx/nginx.conf test is successful') : (a.includes('reload') ? C.systemctl(w, ['restart', 'nginx']) : R(''));

/* ---------- journalctl, dmesg ---------- */
function journalFiles(w) { return PX.children(w, '/var/log/journal').flatMap(d => w.fs[d].t === 'd' ? PX.children(w, d) : [d]).filter(k => w.fs[k].t === 'f'); }
C.journalctl = (w, a) => {
  const { f, L } = pa(a, 'unKtn');
  if (L['disk-usage']) { const t = journalFiles(w).reduce((s, k) => s + w.fs[k].size, 0); return R('Archived and active journals take up ' + hs(t) + ' in the file system.'); }
  const vs = L['vacuum-size'], vt = L['vacuum-time'], vf = L['vacuum-files'];
  if (vs || vt || vf) {
    const files = journalFiles(w); const arch = files.filter(k => /system@/.test(k)).sort((x, y) => w.fs[y].age - w.fs[x].age);
    const before = files.reduce((s, k) => s + w.fs[k].size, 0); const out = [];
    const mul = { K: 1024, M: MB, G: GB };
    const del = k => { out.push('Deleted archived journal ' + k + ' (' + hs(w.fs[k].size) + ').'); delete w.fs[k]; };
    if (vs) { const m = /^(\d+)([KMG]?)$/.exec(vs); if (!m) return E('Failed to parse disk size: ' + vs); const lim = parseInt(m[1], 10) * (mul[m[2]] || 1); for (const k of arch) { const tot = journalFiles(w).reduce((s, x) => s + w.fs[x].size, 0); if (tot <= lim) break; del(k); } }
    if (vt) { const m = /^(\d+)(d|days|h|w)?$/.exec(vt); if (!m) return E('Failed to parse time: ' + vt); const days = parseInt(m[1], 10) * (m[2] === 'w' ? 7 : m[2] === 'h' ? 1 / 24 : 1); for (const k of arch) if (w.fs[k].age > days) del(k); }
    if (vf) { const keep = parseInt(vf, 10); arch.slice(0, Math.max(0, arch.length - keep)).forEach(del); }
    const after = journalFiles(w).reduce((s, k) => s + w.fs[k].size, 0);
    out.push('Vacuuming done, freed ' + hs(before - after) + ' of archived journals from /var/log/journal/.'); return R(out.join('\n'));
  }
  if (f.k) return R(w.dmesg.join('\n'));
  if (f.u || L.unit) { const n = unitName(f.u || L.unit); const s = w.svcs[n]; if (!s) return R('-- No entries --'); const N = f.n ? parseInt(f.n, 10) : 50; return R(s.log.slice(-N).map((l, i) => /^[A-Z][a-z]{2} \d/.test(l) ? l : 'Dec 09 14:0' + (i % 6) + ':' + pad(10 + i * 3, 2) + ' ' + w.host + ' ' + n + '[' + (s.pid || 1) + ']: ' + l).join('\n') || '-- No entries --'); }
  return R((w.journalTail || ['Dec 09 14:05:01 ' + w.host + ' CRON[3412]: (root) CMD (command -v debian-sa1)']).join('\n'));
};
C.dmesg = w => R(w.dmesg.join('\n'));

/* ---------- lsof ---------- */
function listening(w) {
  const out = [];
  Object.values(w.svcs).forEach(s => { if (s.state === 'active' && s.port) { (Array.isArray(s.port) ? s.port : [s.port]).forEach(pt => out.push({ svc: s, port: pt })); } });
  return out;
}
PX.listening = listening;
C.lsof = (w, a) => {
  const { f, pos } = pa(a, 'ipP');
  const head = 'COMMAND   PID USER   FD   TYPE DEVICE   SIZE/OFF NLINK    NODE NAME';
  if (a.includes('+L1')) {
    const rows = w.ghosts.map((g, i) => pad(g.cmd.slice(0, 9), 9) + pad(g.pid, 5, true) + ' ' + pad(g.user, 6) + ' 4w   REG  253,0 ' + pad(g.size, 10, true) + '     0 ' + pad(131090 + i, 7, true) + ' ' + g.path + ' (deleted)');
    return R(rows.length ? [head].concat(rows).join('\n') : '');
  }
  if (f.i !== undefined || a.some(x => /^-i/.test(x))) {
    const m = a.join(' ').match(/:(\d+)/); const port = m ? parseInt(m[1], 10) : null;
    const rows = listening(w).filter(l => !port || l.port === port).map(l => pad(l.svc.cmd.split(' ')[0].split('/').pop().slice(0, 9), 9) + pad(l.svc.pid, 5, true) + ' ' + pad(l.svc.user, 6) + '    6u  IPv4  27590      0t0  TCP *:' + l.port + ' (LISTEN)');
    return R(rows.length ? 'COMMAND   PID USER   FD   TYPE DEVICE SIZE/OFF NODE NAME\n' + rows.join('\n') : '', rows.length ? 0 : 1);
  }
  if (f.p) { const pid = parseInt(f.p, 10); const rows = []; for (const k in w.fs) if (w.fs[k].openBy && w.fs[k].openBy.includes(pid)) rows.push('app  ' + pid + ' root    4w   REG  253,0 ' + pad(w.fs[k].size, 10, true) + ' 131090 ' + k); return R(rows.length ? head + '\n' + rows.join('\n') : ''); }
  if (pos.length) { const p = resolve(w, pos[0]); const n = w.fs[p]; if (n && n.openBy && n.openBy.length) { const pr = w.procs.find(x => x.pid === n.openBy[0]); return R(head + '\n' + pad(pr.cmd.split(' ')[0].split('/').pop().slice(0, 9), 9) + pad(pr.pid, 5, true) + ' root    4w   REG  253,0 ' + pad(n.size, 10, true) + '     1  131090 ' + p, 0); } return R('', 1); }
  return R(head);
};

/* ---------- диск: iostat, iotop, ionice ---------- */
function ioState(w) {
  if (w.ioFn) return w.ioFn(w);
  return { iowait: 1.2, devs: [{ name: 'sda', r: 3, rk: 60, ra: 0.6, wr: 11, wk: 140, wa: 1.1, aq: 0.02, util: 2.4 }] };
}
C.iostat = (w, a) => {
  const st = ioState(w), x = a.includes('-x');
  const out = ['Linux 5.15.0-91-generic (' + w.host + ') \t12/09/26 \t_x86_64_\t(4 CPU)', '', 'avg-cpu:  %user   %nice %system %iowait  %steal   %idle', '           ' + pad((100 - st.iowait - 3).toFixed(2), 6, true) + '    0.00' + pad('2.10', 8, true) + pad(st.iowait.toFixed(2), 8, true) + '    0.00' + pad('0.90', 8, true), ''];
  if (!x) { out.push('Device             tps    kB_read/s    kB_wrtn/s    kB_read    kB_wrtn'); st.devs.forEach(d => out.push(pad(d.name, 14) + pad((d.r + d.wr).toFixed(2), 10, true) + pad(d.rk.toFixed(2), 13, true) + pad(d.wk.toFixed(2), 13, true) + '    8123456   21456789')); return R(out.join('\n')); }
  out.push('Device            r/s     rkB/s  r_await     w/s     wkB/s  w_await  aqu-sz  %util');
  st.devs.forEach(d => out.push(pad(d.name, 12) + pad(d.r.toFixed(2), 10, true) + pad(d.rk.toFixed(2), 10, true) + pad(d.ra.toFixed(2), 9, true) + pad(d.wr.toFixed(2), 8, true) + pad(d.wk.toFixed(2), 10, true) + pad(d.wa.toFixed(2), 9, true) + pad(d.aq.toFixed(2), 8, true) + pad(d.util.toFixed(2), 7, true)));
  return R(out.join('\n'));
};
function ioProcs(w) { return w.procs.filter(p => p.io > 0).sort((x, y) => y.io - x.io); }
C.iotop = w => {
  const ps = ioProcs(w), tot = ps.reduce((s, p) => s + (p.ionice === 3 ? p.io * 0.3 : p.io), 0);
  const rows = ['Total DISK READ:         0.00 B/s | Total DISK WRITE:      ' + pad(tot.toFixed(2), 7, true) + ' M/s', '    TID  PRIO  USER     DISK READ  DISK WRITE  SWAPIN      IO    COMMAND'];
  ps.forEach(p => rows.push(pad(p.pid, 7, true) + (p.ionice === 3 ? '  idle ' : '  be/4 ') + pad(p.user, 9) + '    0.00 B/s ' + pad(p.io.toFixed(2), 7, true) + ' M/s  0.00 %  ' + pad((p.io > 20 ? 95 : 3).toFixed(2), 5, true) + ' % ' + p.cmd));
  return R(rows.join('\n'));
};
C.pidstat = (w, a) => {
  const rows = ['Linux 5.15.0-91-generic (' + w.host + ') \t12/09/26 \t_x86_64_\t(4 CPU)', '', '14:05:11      UID       PID   kB_rd/s   kB_wr/s kB_ccwr/s iodelay  Command'];
  ioProcs(w).forEach(p => rows.push('14:05:12        0' + pad(p.pid, 10, true) + '      0.00' + pad((p.io * 1024).toFixed(2), 10, true) + '      0.00' + pad(p.io > 20 ? 4120 : 12, 8, true) + '  ' + p.cmd.split(' ')[0].split('/').pop()));
  return R(rows.join('\n'));
};
C.ionice = (w, a) => {
  const { f } = pa(a, 'cnp'); const pid = parseInt(f.p, 10);
  const pr = w.procs.find(p => p.pid === pid); if (!pr) return E('ionice: ioprio_set failed: No such process');
  if (f.c !== undefined) pr.ionice = parseInt(f.c, 10); return R('');
};
C.renice = (w, a) => {
  const { f, pos } = pa(a, 'np'); const pid = parseInt(f.p || pos[pos.length - 1], 10); const pr = w.procs.find(p => p.pid === pid);
  if (!pr) return E('renice: failed to set priority for ' + pid + ' (process ID): No such process'); pr.nice = parseInt(f.n || pos[0], 10);
  return R(pid + ' (process ID) old priority 0, new priority ' + pr.nice);
};
C.nice = () => R('0');

/* ---------- сеть ---------- */
function nameservers(w) { const n = w.fs['/etc/resolv.conf']; return n ? PX.fileText(n).split('\n').filter(l => /^nameserver\s+/.test(l)).map(l => l.split(/\s+/)[1]) : []; }
PX.resolveHost = function (w, host, o) {
  o = o || {};
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return { ip: host };
  if (host === 'localhost') return { ip: '127.0.0.1' };
  const h = o.noHosts ? null : w.fs['/etc/hosts']; if (h) { for (const l of PX.fileText(h).split('\n')) { const p = l.trim().split(/\s+/); if (p.slice(1).includes(host)) return { ip: p[0] }; } }
  const ns = nameservers(w);
  if (!ns.length) return { err: 'timeout' };
  for (const s of ns) if (w.net.reachableNS.includes(s)) { const ip = w.net.dns[host]; return ip ? { ip, ns: s } : { err: 'nxdomain', ns: s }; }
  return { err: 'timeout' };
};
function hasDefault(w) { return w.net.routes.some(r => r.dst === 'default'); }
function onLink(w, ip) { return ip === w.net.ip || ip === '127.0.0.1' || /^10\.0\.0\./.test(ip); }
PX.tcpCheck = function (w, ip, port) {
  if (!onLink(w, ip) && !hasDefault(w)) return 'unreachable';
  if (ip === w.net.ip || ip === '127.0.0.1') return listening(w).some(l => l.port === port) ? 'open' : 'refused';
  const r = w.net.remote[ip + ':' + port]; if (r === undefined) return 'refused'; return r === 'timeout' ? 'timeout' : r === 'refused' ? 'refused' : 'open';
};
C.ss = C.netstat = (w, a) => {
  const rows = ['State   Recv-Q  Send-Q   Local Address:Port    Peer Address:Port  Process'];
  listening(w).forEach(l => rows.push('LISTEN  0       511            0.0.0.0:' + pad(l.port, 11) + '  0.0.0.0:*      users:(("' + l.svc.cmd.split(' ')[0].split('/').pop() + '",pid=' + l.svc.pid + ',fd=6))'));
  rows.push('LISTEN  0       128            0.0.0.0:22           0.0.0.0:*      users:(("sshd",pid=701,fd=3))');
  return R(rows.join('\n'));
};
C.ip = (w, a) => {
  const sub = a[0];
  if (sub === 'a' || sub === 'addr' || sub === 'address') return R('1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536\n    inet 127.0.0.1/8 scope host lo\n2: eth0: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500\n    inet ' + w.net.ip + '/24 brd 10.0.0.255 scope global eth0');
  if (sub === 'route' || sub === 'r') {
    const op = a[1];
    if (op === 'get') { const ip = a[2]; if (onLink(w, ip)) return R(ip + ' dev eth0 src ' + w.net.ip + ' uid 0'); if (!hasDefault(w)) return E('RTNETLINK answers: Network is unreachable', 2); const d = w.net.routes.find(r => r.dst === 'default'); return R(ip + ' via ' + d.via + ' dev eth0 src ' + w.net.ip + ' uid 0\n    cache'); }
    if (op === 'add') { const dst = a[2]; const vi = a.indexOf('via'); if (vi < 0) return E('Error: either "to" is duplicate, or "' + a[3] + '" is a garbage.', 2); if (dst === 'default' && hasDefault(w)) return E('RTNETLINK answers: File exists', 2); w.net.routes.push({ dst, via: a[vi + 1], dev: 'eth0' }); return R(''); }
    if (op === 'del' || op === 'delete') { const i = w.net.routes.findIndex(r => r.dst === a[2]); if (i < 0) return E('RTNETLINK answers: No such process', 2); w.net.routes.splice(i, 1); return R(''); }
    return R(w.net.routes.map(r => r.dst + (r.via ? ' via ' + r.via : '') + ' dev ' + r.dev + (r.src ? ' proto kernel scope link src ' + r.src : '')).join('\n'));
  }
  return E('Object "' + sub + '" is unknown, try "ip help".');
};
C.ping = (w, a) => {
  const { f, pos } = pa(a, 'cWw'); const host = pos[0]; const cnt = f.c ? parseInt(f.c, 10) : 3;
  const r = PX.resolveHost(w, host);
  if (r.err) return E('ping: ' + host + ': ' + (r.err === 'timeout' ? 'Temporary failure in name resolution' : 'Name or service not known'), 2);
  if (!onLink(w, r.ip) && !hasDefault(w)) return E('ping: connect: Network is unreachable', 2);
  const out = ['PING ' + host + ' (' + r.ip + ') 56(84) bytes of data.']; for (let i = 1; i <= cnt; i++) out.push('64 bytes from ' + r.ip + ': icmp_seq=' + i + ' ttl=57 time=' + (11 + i * 0.3).toFixed(1) + ' ms');
  out.push('', '--- ' + host + ' ping statistics ---', cnt + ' packets transmitted, ' + cnt + ' received, 0% packet loss, time ' + (cnt - 1) * 1001 + 'ms'); return R(out.join('\n'));
};
C.dig = (w, a) => {
  const { pos } = pa(a); const host = pos.find(x => !x.startsWith('@') && !x.startsWith('+')) || '.'; const short = a.includes('+short'); const at = (pos.find(x => x.startsWith('@')) || '').slice(1);
  let r;
  if (at) r = w.net.reachableNS.includes(at) ? (w.net.dns[host] ? { ip: w.net.dns[host], ns: at } : { err: 'nxdomain', ns: at }) : { err: 'timeout' };
  else r = PX.resolveHost(w, host, { noHosts: true });
  const srv = at || nameservers(w)[0] || '127.0.0.53';
  if (r.err === 'timeout') return R(';; communications error to ' + srv + '#53: timed out\n;; communications error to ' + srv + '#53: timed out\n;; no servers could be reached', 9);
  if (short) return R(r.err ? '' : r.ip);
  const stats = a.includes('+stats') || !a.some(x => x.startsWith('+')) ;
  const o = ['; <<>> DiG 9.18.19-1~deb12u1-Debian <<>> ' + a.join(' '), ';; global options: +cmd', ';; Got answer:', ';; ->>HEADER<<- opcode: QUERY, status: ' + (r.err ? 'NXDOMAIN' : 'NOERROR') + ', id: 38271', ';; flags: qr rd ra; QUERY: 1, ANSWER: ' + (r.err ? 0 : 1) + ', AUTHORITY: 0, ADDITIONAL: 1', '', ';; QUESTION SECTION:', ';' + host + '.\t\t\tIN\tA', ''];
  if (!r.err) o.push(';; ANSWER SECTION:', host + '.\t\t300\tIN\tA\t' + r.ip, '');
  if (stats) o.push(';; Query time: 3 msec', ';; SERVER: ' + srv + '#53(' + srv + ') (UDP)', ';; WHEN: Wed Dec 09 14:05:11 UTC 2026', ';; MSG SIZE  rcvd: 60');
  return R(o.join('\n'));
};
C.getent = (w, a) => { const host = a[1]; const r = PX.resolveHost(w, host); return r.err ? R('', 2) : R(pad(r.ip, 16) + host); };
C.nslookup = C.host = (w, a) => { const host = a.filter(x => x[0] !== '-')[0]; const r = PX.resolveHost(w, host, { noHosts: true }); if (r.err === 'timeout') return E(';; communications error: timed out; no servers could be reached', 1); if (r.err) return E("** server can't find " + host + ': NXDOMAIN', 1); return R('Name:\t' + host + '\nAddress: ' + r.ip); };
const HTTP = { 200: 'OK', 301: 'Moved Permanently', 302: 'Found', 403: 'Forbidden', 404: 'Not Found', 500: 'Internal Server Error', 502: 'Bad Gateway', 503: 'Service Unavailable', 504: 'Gateway Time-out' };
PX.httpStatus = HTTP;
C.curl = (w, a) => {
  const { f, pos } = pa(a, 'owmXHd'); let url = pos[0]; if (!url) return E('curl: try \'curl --help\' for more information', 2);
  const m = /^(https?):\/\/([^/:]+)(?::(\d+))?(\/.*)?$/.exec(url) || /^()([^/:]+)(?::(\d+))?(\/.*)?$/.exec(url); if (!m) return E('curl: (3) URL using bad/illegal format or missing URL', 3);
  const scheme = m[1] || 'http', host = m[2], port = m[3] ? parseInt(m[3], 10) : (scheme === 'https' ? 443 : 80), path = m[4] || '/';
  const v = [];
  const rs = PX.resolveHost(w, host);
  if (rs.err) return E('curl: (6) Could not resolve host: ' + host, 6);
  let res;
  if (w.curlHook) res = w.curlHook(w, { host, ip: rs.ip, port, scheme, path, method: f.X || 'GET' });
  if (!res) {
    const t = PX.tcpCheck(w, rs.ip, port);
    if (t === 'unreachable') return E('curl: (7) Failed to connect to ' + host + ' port ' + port + ' after 0 ms: Network is unreachable', 7);
    if (t === 'refused') return E('curl: (7) Failed to connect to ' + host + ' port ' + port + ' after 0 ms: Couldn\'t connect to server', 7);
    if (t === 'timeout') return E('curl: (28) Failed to connect to ' + host + ' port ' + port + ' after 5001 ms: Timeout was reached', 28);
    const local = rs.ip === w.net.ip || rs.ip === '127.0.0.1';
    if (local) {
      const l = listening(w).find(x => x.port === port); const s = l.svc;
      if (s.upstream) { const up = w.svcs[s.upstream]; if (!up || up.state !== 'active') res = { code: 502, body: '<html><head><title>502 Bad Gateway</title></head><body><center><h1>502 Bad Gateway</h1></center><hr><center>nginx</center></body></html>' }; else if (up.slow) res = { code: 504, body: '<html><head><title>504 Gateway Time-out</title></head><body><center><h1>504 Gateway Time-out</h1></center><hr><center>nginx</center></body></html>' }; else res = { code: 200, body: up.body || '{"status":"ok"}' }; }
      else res = { code: 200, body: s.body || 'OK' };
    } else { const rr = w.net.remote[rs.ip + ':' + port]; res = typeof rr === 'object' ? rr : { code: 200, body: 'OK' }; }
  }
  const status = HTTP[res.code] || 'OK';
  if (f.v) v.push('*   Trying ' + rs.ip + ':' + port + '...', '* Connected to ' + host + ' (' + rs.ip + ') port ' + port, '> ' + (f.X || 'GET') + ' ' + path + ' HTTP/1.1', '> Host: ' + host, '> User-Agent: curl/7.88.1', '> Accept: */*', '>', '< HTTP/1.1 ' + res.code + ' ' + status, '< Server: nginx', '< Content-Type: text/html', '<');
  if (f.w) { const o = f.w.replace(/%\{http_code\}/g, String(res.code)).replace(/\\n/g, '\n'); return R((f.o === '/dev/null' ? '' : '') + o, 0); }
  if (f.I) return R('HTTP/1.1 ' + res.code + ' ' + status + '\nServer: nginx\nContent-Type: text/html\nConnection: keep-alive', 0);
  const body = f.o === '/dev/null' ? '' : res.body;
  const head = f.i ? 'HTTP/1.1 ' + res.code + ' ' + status + '\nServer: nginx\nContent-Type: text/html\n\n' : '';
  return R((v.length ? v.join('\n') + '\n' : '') + head + body, f.f && res.code >= 400 ? 22 : 0);
};
C.wget = (w, a) => C.curl(w, a);
PX.unsupported.delete('wget');
C.nc = (w, a) => {
  const { f, pos } = pa(a); const host = pos[0], port = parseInt(pos[1], 10); const rs = PX.resolveHost(w, host);
  if (rs.err) return E('nc: getaddrinfo for host "' + host + '" port ' + port + ': Name or service not known');
  const t = PX.tcpCheck(w, rs.ip, port);
  if (t === 'open') return R('Connection to ' + host + ' (' + rs.ip + ') ' + port + ' port [tcp/*] succeeded!');
  return E('nc: connect to ' + host + ' (' + rs.ip + ') port ' + port + ' (tcp) failed: ' + (t === 'refused' ? 'Connection refused' : t === 'timeout' ? 'Connection timed out' : 'Network is unreachable'));
};
C.telnet = (w, a) => {
  const host = a[0], port = parseInt(a[1], 10); const rs = PX.resolveHost(w, host); if (rs.err) return E(host + ': Name or service not known');
  const t = PX.tcpCheck(w, rs.ip, port);
  if (t === 'open') return R('Trying ' + rs.ip + '...\nConnected to ' + host + '.\nEscape character is \'^]\'.\n(эмулятор: соединение установлено, порт открыт)');
  return E('Trying ' + rs.ip + '...\ntelnet: Unable to connect to remote host: ' + (t === 'refused' ? 'Connection refused' : t === 'timeout' ? 'Connection timed out' : 'Network is unreachable'));
};

/* ---------- Docker ---------- */
function dockerSync(w) {
  const d = w.docker; if (!d) return;
  const p = '/var/lib/docker/overlay2'; if (!w.fs[p]) PX.addFile(w, p, { size: 0 });
  w.fs[p].size = d.images.reduce((s, i) => s + i.size, 0) + d.containers.reduce((s, c) => s + (c.layer || 0), 0);
}
PX.dockerSync = dockerSync;
C.docker = (w, a) => {
  const d = w.docker; if (!d) return E('Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?');
  const [sub, sub2] = a; const f = pa(a.slice(1)).f;
  if (sub === 'ps') { const list = d.containers.filter(c => f.a || c.status === 'running' || c.status === 'restarting'); return R(['CONTAINER ID   IMAGE                     COMMAND   CREATED       STATUS         NAMES'].concat(list.map(c => pad(c.id, 15) + pad(c.image, 26) + pad('"/entry"', 10) + pad('3 weeks ago', 14) + pad(c.status === 'running' ? 'Up 3 weeks' : c.status === 'restarting' ? 'Restarting (1) 9 seconds ago' : 'Exited (0) 2 weeks ago', 15) + c.name)).join('\n')); }
  if (sub === 'images') return R(['REPOSITORY                TAG       IMAGE ID       CREATED        SIZE'].concat(d.images.map(i => pad(i.repo, 26) + pad(i.tag, 10) + pad(i.id, 15) + pad(i.created || '3 weeks ago', 15) + hs(i.size).replace(/(\d)([KMG])$/, '$1.0$2').replace('.0.0', '.0') + 'B')).join('\n'));
  if (sub === 'system' && sub2 === 'df') {
    const used = d.images.filter(i => i.used), unused = d.images.filter(i => !i.used); const sz = x => hs(x.reduce((s, i) => s + i.size, 0)) + 'B';
    return R('TYPE            TOTAL     ACTIVE    SIZE      RECLAIMABLE\nImages          ' + pad(d.images.length, 10) + pad(used.length, 10) + pad(sz(d.images), 10) + sz(unused) + ' (' + Math.round(unused.reduce((s, i) => s + i.size, 0) / Math.max(1, d.images.reduce((s, i) => s + i.size, 0)) * 100) + '%)\nContainers      ' + pad(d.containers.length, 10) + pad(d.containers.filter(c => c.status === 'running').length, 10) + '120MB     0B (0%)\nLocal Volumes   2         2         1.2GB     0B (0%)');
  }
  if (sub === 'system' && sub2 === 'prune' || sub === 'image' && sub2 === 'prune') {
    const all = a.includes('-a') || a.includes('--all'); const before = d.images.reduce((s, i) => s + i.size, 0);
    if (!a.includes('-f') && !a.includes('--force')) return R('WARNING! This will remove:\n  - all stopped containers\n  - all networks not used by at least one container\n  - all ' + (all ? 'images without at least one container associated to them' : 'dangling images') + '\nAre you sure you want to continue? [y/N] (эмулятор: добавь -f для подтверждения)');
    d.containers = d.containers.filter(c => c.status === 'running');
    d.images = d.images.filter(i => i.used || (!all && i.tag !== '<none>'));
    dockerSync(w); return R('Deleted Images:\nTotal reclaimed space: ' + hs(before - d.images.reduce((s, i) => s + i.size, 0)) + 'B');
  }
  if (sub === 'rmi') { const i = d.images.findIndex(x => x.id === a[1] || x.repo + ':' + x.tag === a[1]); if (i < 0) return E('Error response from daemon: No such image: ' + a[1]); if (d.images[i].used) return E('Error response from daemon: conflict: unable to delete ' + a[1] + ' (image is being used by running container)'); d.images.splice(i, 1); dockerSync(w); return R('Untagged: ' + a[1]); }
  if (sub === 'rm' || sub === 'stop') { const nm = a.filter(x => x[0] !== '-')[1]; const c = d.containers.find(x => x.name === nm || x.id === nm); if (!c) return E('Error response from daemon: No such container: ' + nm); if (sub === 'rm') { if (c.status === 'running' && !a.includes('-f')) return E('Error response from daemon: You cannot remove a running container. Stop the container before attempting removal or force remove'); d.containers.splice(d.containers.indexOf(c), 1); } else c.status = 'exited'; dockerSync(w); return R(nm); }
  return R('эмулятор: подкоманда docker ' + (sub || '') + ' пока не реализована. Есть: ps, images, system df, system prune [-a] -f, rmi, rm, stop.');
};
C.podman = C.docker;
['docker'].forEach(x => PX.unsupported.delete(x));

})(typeof window !== 'undefined' ? window : globalThis);

(function (root) {
const PX = root.PX, { R, E, pa, resolve } = PX;
function send(w, a, name) {
  const { pos } = pa(a, 'eP'); const dst = pos[pos.length - 1] || ''; const m = /^(?:\w+@)?([\w.-]+):(.*)$/.exec(dst);
  if (!m) return E(name + ': укажи получателя в виде хост:путь, например backup-srv:/backup/');
  const h = (w.remoteHosts || {})[m[1]]; if (!h) return E('ssh: Could not resolve hostname ' + m[1] + ': Name or service not known');
  for (const x of pos.slice(0, -1)) { const p = resolve(w, x); const n = w.fs[p]; if (!n) return E(name + ': ' + x + ': No such file or directory'); PX.under(w, p).filter(k => w.fs[k].t === 'f').forEach(k => { h.files[m[2].replace(/\/$/, '') + '/' + k.split('/').pop()] = w.fs[k].size; }); }
  return R('');
}
PX.cmds.scp = (w, a) => send(w, a, 'scp'); PX.cmds.rsync = (w, a) => send(w, a, 'rsync');
})(typeof window !== 'undefined' ? window : globalThis);
