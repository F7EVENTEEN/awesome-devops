/* Практикум: ядро эмулятора (мир, файловая система, оболочка, базовые команды).
   Работает и в браузере, и в node (для автотестов). */
(function (root) {
'use strict';
const PX = root.PX = root.PX || {};
const KB = 1024, MB = 1048576, GB = 1073741824;
PX.KB = KB; PX.MB = MB; PX.GB = GB;
PX.cmds = PX.cmds || {};

/* ---------- утилиты ---------- */
function hs(b) {
  const u = ['', 'K', 'M', 'G', 'T']; let i = 0, v = b;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  if (i === 0) return String(Math.round(v));
  return (v < 10 ? v.toFixed(1) : String(Math.round(v))) + u[i];
}
PX.hs = hs;
const R = (o, c) => ({ o: o === undefined ? '' : o, c: c || 0 });
const E = (o, c) => ({ o, c: c || 1 });
PX.R = R; PX.E = E;
function pad(s, n, left) { s = String(s); while (s.length < n) s = left ? ' ' + s : s + ' '; return s; }
PX.pad = pad;

/* разбор аргументов: -abc, -n 5, --key=value */
function pa(args, valued) {
  valued = valued || '';
  const f = {}, L = {}, pos = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') { pos.push(...args.slice(i + 1)); break; }
    if (a.startsWith('--')) { const m = a.slice(2).split('='); L[m[0]] = m.length > 1 ? m.slice(1).join('=') : true; continue; }
    if (a.length > 1 && a[0] === '-' && !/^-\d/.test(a)) {
      for (let j = 1; j < a.length; j++) {
        const c = a[j];
        if (valued.includes(c)) { const rest = a.slice(j + 1); f[c] = rest || args[++i]; break; }
        f[c] = true;
      }
      continue;
    }
    pos.push(a);
  }
  return { f, L, pos };
}
PX.pa = pa;

/* ---------- мир ---------- */
PX.newWorld = function () {
  const w = {
    user: 'root', host: 'srv-01', cwd: '/root', mode: 'shell', psql: null,
    fs: {}, ghosts: [], procs: [], svcs: {}, timers: [], pid: 3000,
    mounts: { '/': { dev: '/dev/sda1', total: 20 * GB, base: 5 * GB } },
    memTotal: 3931, memBase: 420, cache: 300, dmesg: [],
    net: { ip: '10.0.0.15', reachableNS: ['10.0.0.2'], dns: {}, remote: {},
      routes: [{ dst: 'default', via: '10.0.0.1', dev: 'eth0' }, { dst: '10.0.0.0/24', dev: 'eth0', src: '10.0.0.15' }] },
    history: [], lost: null, flags: {}, protect: [], dangers: [],
    docker: null, k8s: null, pg: null, etcd: null, ioFn: null, env: { HOME: '/root', USER: 'root', SHELL: '/bin/bash', LANG: 'C.UTF-8', PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin' }
  };
  ['/', '/root', '/etc', '/var', '/var/log', '/var/lib', '/tmp', '/home', '/usr', '/usr/bin', '/opt', '/proc', '/boot', '/lib', '/bin'].forEach(d => PX.addDir(w, d));
  [[1, 'root', '/sbin/init splash', 0.0, 12], [412, 'root', '/usr/sbin/cron -f', 0.0, 3], [701, 'root', '/usr/sbin/sshd -D', 0.0, 6], [655, 'root', '/usr/sbin/rsyslogd -n', 0.1, 5], [820, 'root', '/usr/lib/systemd/systemd-journald', 0.1, 24], [861, 'root', '/usr/lib/systemd/systemd-logind', 0.0, 7]].forEach(x => PX.addProc(w, { pid: x[0], user: x[1], cmd: x[2], cpu: x[3], mem: x[4], start: 'Nov17' }));
  PX.addFile(w, '/etc/hostname', { c: 'srv-01\n' });
  PX.addFile(w, '/etc/resolv.conf', { c: 'nameserver 10.0.0.2\nsearch corp.local\n' });
  PX.addFile(w, '/etc/hosts', { c: '127.0.0.1 localhost\n10.0.0.15 srv-01\n' });
  PX.addFile(w, '/etc/os-release', { c: 'PRETTY_NAME="Debian GNU/Linux 12 (bookworm)"\nNAME="Debian GNU/Linux"\nVERSION_ID="12"\n' });
  PX.addFile(w, '/root/.bashrc', { c: '# ~/.bashrc\nalias ll="ls -l"\n' });
  return w;
};

PX.addDir = function (w, p) {
  p = normPath(p);
  let cur = '';
  for (const s of p.split('/').filter(Boolean)) {
    cur += '/' + s;
    if (!w.fs[cur]) w.fs[cur] = { t: 'd', owner: 'root', mode: 'drwxr-xr-x', mtime: 'Dec  1 10:00' };
  }
  if (!w.fs['/']) w.fs['/'] = { t: 'd', owner: 'root', mode: 'drwxr-xr-x', mtime: 'Dec  1 10:00' };
};
PX.addFile = function (w, p, o) {
  o = o || {}; p = normPath(p);
  PX.addDir(w, p.slice(0, p.lastIndexOf('/')) || '/');
  const size = o.size !== undefined ? o.size : (o.c !== undefined ? o.c.length : 0);
  w.fs[p] = { t: 'f', size, n: o.n, c: o.c, sample: o.sample, owner: o.owner || 'root', mode: o.mode || '-rw-r--r--', mtime: o.mtime || 'Dec  1 10:00', age: o.age || 0, openBy: [] };
  return w.fs[p];
};
function normPath(p) {
  const parts = [];
  for (const s of p.split('/')) { if (!s || s === '.') continue; if (s === '..') { parts.pop(); continue; } parts.push(s); }
  return '/' + parts.join('/');
}
function resolve(w, p) {
  if (p === '~' || p === '') return '/root';
  if (p.startsWith('~/')) p = '/root' + p.slice(1);
  if (!p.startsWith('/')) p = w.cwd + '/' + p;
  return normPath(p);
}
PX.resolve = resolve; PX.normPath = normPath;
function children(w, p) {
  const pre = p === '/' ? '/' : p + '/'; const out = [];
  for (const k in w.fs) if (k !== p && k.startsWith(pre) && k.indexOf('/', pre.length) < 0) out.push(k);
  return out.sort();
}
function under(w, p) { const pre = p === '/' ? '/' : p + '/'; return Object.keys(w.fs).filter(k => k === p || k.startsWith(pre)); }
function sumSize(w, p) { let s = 0; for (const k of under(w, p)) if (w.fs[k].t === 'f') s += w.fs[k].size; return s; }
function fileText(n) { if (n.c !== undefined) return n.c; if (n.sample) return n.sample.join('\n') + '\n'; return ''; }
PX.children = children; PX.sumSize = sumSize; PX.fileText = fileText; PX.under = under;

function mountOf(w, p) {
  let best = '/';
  for (const m in w.mounts) if ((p === m || p.startsWith(m === '/' ? '/' : m + '/')) && m.length > best.length) best = m;
  return best;
}
function usedOf(w, m) {
  let u = w.mounts[m].base;
  for (const k in w.fs) { const n = w.fs[k]; if (n.t === 'f' && mountOf(w, k) === m) u += n.size; }
  for (const g of w.ghosts) if (mountOf(w, g.path) === m) u += g.size;
  return u;
}
PX.mountOf = mountOf; PX.usedOf = usedOf;
PX.diskPct = (w, m) => Math.round(usedOf(w, m || '/') / w.mounts[m || '/'].total * 100);

/* ---------- процессы ---------- */
PX.addProc = function (w, o) {
  const p = { pid: o.pid || w.pid++, user: o.user || 'root', cmd: o.cmd, cpu: o.cpu === undefined ? 0.1 : o.cpu, mem: o.mem === undefined ? 20 : o.mem, svc: o.svc || null, io: o.io || 0, start: o.start || 'Nov17' };
  w.procs.push(p); return p;
};
PX.killProc = function (w, pid) {
  const i = w.procs.findIndex(p => p.pid === pid); if (i < 0) return false;
  const p = w.procs[i]; w.procs.splice(i, 1);
  w.ghosts = w.ghosts.filter(g => g.pid !== pid);
  for (const k in w.fs) if (w.fs[k].openBy) w.fs[k].openBy = w.fs[k].openBy.filter(x => x !== pid);
  if (p.svc && w.svcs[p.svc]) { w.svcs[p.svc].state = 'inactive'; w.svcs[p.svc].pid = null; }
  return true;
};
PX.memUsed = w => Math.round(w.memBase + w.procs.reduce((a, p) => a + p.mem, 0));

PX.addSvc = function (w, name, o) {
  const s = Object.assign({ name, desc: name, state: 'inactive', log: [], user: 'root', mem: 30, cpu: 0.1, activeSince: 'Tue 2026-11-17 09:12:44 UTC', ago: '3 weeks 1 day ago', enabled: true }, o);
  w.svcs[name] = s;
  if (s.state === 'active' && s.cmd) {
    const p = PX.addProc(w, { user: s.user, cmd: s.cmd, cpu: s.cpu, mem: s.mem, svc: name, io: s.io });
    s.pid = p.pid;
    (s.opens || []).forEach(f => { if (w.fs[f]) w.fs[f].openBy.push(p.pid); });
  }
  return s;
};
PX.startSvc = function (w, name) {
  const s = w.svcs[name];
  if (!s) return { ok: false, msg: 'Failed to start ' + name + '.service: Unit ' + name + '.service not found.' };
  if (s.state === 'active' && !s.oneshot) return { ok: true };
  if (s.startCheck) {
    const r = s.startCheck(w);
    if (r) {
      s.state = 'failed'; s.result = r.result || 'exit-code';
      (r.log || []).forEach(l => s.log.push(l));
      return { ok: false, msg: 'Job for ' + name + '.service failed because ' + (r.reason || 'the control process exited with error code') + '.\nSee "systemctl status ' + name + '.service" and "journalctl -xeu ' + name + '.service" for details.' };
    }
  }
  if (s.oneshot) {
    s.state = 'inactive'; s.result = 'success'; s.runs = (s.runs || 0) + 1; s.lastOk = true;
    s.activeSince = 'Wed 2026-12-09 14:05:02 UTC'; s.ago = '2s ago';
    s.log.push('Starting ' + s.desc + '...', s.desc + ' finished successfully.');
    if (s.onRun) s.onRun(w);
    return { ok: true };
  }
  const p = PX.addProc(w, { user: s.user, cmd: s.cmd, cpu: s.cpu, mem: s.mem, svc: name, io: s.io, start: '14:05' });
  s.pid = p.pid; s.state = 'active'; s.result = null; s.activeSince = 'Wed 2026-12-09 14:05:02 UTC'; s.ago = '2s ago';
  (s.opens || []).forEach(f => { if (w.fs[f]) w.fs[f].openBy.push(p.pid); });
  s.log.push('Started ' + s.desc + '.');
  if (s.onStart) s.onStart(w);
  return { ok: true };
};
PX.stopSvc = function (w, name) {
  const s = w.svcs[name]; if (!s) return;
  if (s.pid) PX.killProc(w, s.pid);
  s.state = 'inactive'; s.pid = null;
};

/* ---------- чтение/удаление файлов ---------- */
function removePath(w, p) {
  for (const k of under(w, p)) {
    const n = w.fs[k];
    if (n.t === 'f' && n.openBy && n.openBy.length) {
      const pid = n.openBy.find(x => w.procs.some(pp => pp.pid === x));
      if (pid) { const pr = w.procs.find(pp => pp.pid === pid); w.ghosts.push({ path: k, size: n.size, pid, cmd: pr.cmd.split(' ')[0].split('/').pop(), user: pr.user }); }
    }
    delete w.fs[k];
  }
}
PX.removePath = removePath;
function lose(w, msg) { if (!w.lost) w.lost = msg; }
PX.lose = lose;

/* ---------- парсер оболочки ---------- */
function tokenize(line) {
  const toks = []; let cur = '', q = false, has = false, i = 0;
  const push = () => { if (has) toks.push({ t: 'w', v: cur, q }); cur = ''; q = false; has = false; };
  while (i < line.length) {
    const ch = line[i];
    if (ch === '#' && !has) break;
    if (ch === "'") { has = true; q = true; i++; while (i < line.length && line[i] !== "'") cur += line[i++]; i++; continue; }
    if (ch === '"') { has = true; q = true; i++; while (i < line.length && line[i] !== '"') { if (line[i] === '\\' && i + 1 < line.length && '"\\$`'.includes(line[i + 1])) i++; cur += line[i++]; } i++; continue; }
    if (ch === '\\' && i + 1 < line.length) { has = true; cur += line[i + 1]; i += 2; continue; }
    if (ch === ' ' || ch === '\t') { push(); i++; continue; }
    if (ch === '|') { push(); if (line[i + 1] === '|') { toks.push({ t: 'op', v: '||' }); i += 2; } else { toks.push({ t: 'op', v: '|' }); i++; } continue; }
    if (ch === '&' && line[i + 1] === '&') { push(); toks.push({ t: 'op', v: '&&' }); i += 2; continue; }
    if (ch === ';') { push(); toks.push({ t: 'op', v: ';' }); i++; continue; }
    if (ch === '>') {
      let fd = '1';
      if (has && !q && (cur === '2' || cur === '1')) { fd = cur; cur = ''; has = false; } else push();
      let op = '>'; i++;
      if (line[i] === '>') { op = '>>'; i++; }
      if (line[i] === '&') { i++; while (/\d/.test(line[i] || '')) i++; toks.push({ t: 'redir', v: 'dup', fd }); continue; }
      toks.push({ t: 'redir', v: op, fd }); continue;
    }
    if (ch === '<') { push(); i++; continue; }
    cur += ch; has = true; i++;
  }
  push(); return toks;
}
function globToRe(g) { return new RegExp('^' + g.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '[^/]*').replace(/\?/g, '.') + '$'); }
function expandGlob(w, a) {
  if (!/[*?]/.test(a)) return [a];
  const abs = resolve(w, a), dir = abs.slice(0, abs.lastIndexOf('/')) || '/', re = globToRe(abs.slice(abs.lastIndexOf('/') + 1));
  if (!w.fs[dir]) return [a];
  const m = children(w, dir).filter(k => re.test(k.slice(k.lastIndexOf('/') + 1)));
  if (!m.length) return [a];
  const rel = !a.startsWith('/') && !a.startsWith('~');
  return m.map(k => rel ? (a.includes('/') ? a.slice(0, a.lastIndexOf('/') + 1) : '') + k.slice(k.lastIndexOf('/') + 1) : k);
}

function runStage(w, words, redirs, stdin) {
  let argv = words.map(x => x.v);
  const quoted = words.map(x => x.q);
  if (argv[0] === 'sudo') { argv.shift(); quoted.shift(); }
  if (!argv.length) return R('');
  const cmd = argv[0];
  let args = [];
  for (let i = 1; i < argv.length; i++) { if (quoted[i]) args.push(argv[i]); else args.push(...expandGlob(w, argv[i])); }
  let r;
  const fn = PX.cmds[cmd];
  if (!fn && (cmd.includes('/'))) { const p = resolve(w, cmd); const nd = w.fs[p]; if (!nd) r = E('bash: ' + cmd + ': No such file or directory', 127); else if (nd.t === 'd') r = E('bash: ' + cmd + ': Is a directory', 126); else if (nd.mode[3] !== 'x') r = E('bash: ' + cmd + ': Permission denied', 126); else r = nd.run ? nd.run(w, args) : R(''); }
  else if (fn) r = fn(w, args, stdin);
  else if (PX.unsupported.has(cmd)) r = E('эмулятор: команда «' + cmd + '» пока не реализована в тренажёре (в настоящей системе она бы работала). ' + (PX.unsupportedHint[cmd] || 'Используй другие команды или возьми подсказку.'), 127);
  else r = E('bash: ' + cmd + ': command not found', 127);
  if (!r) r = R('');
  for (const rd of redirs) {
    if (rd.fd === '2' && rd.v !== 'dup') { if (r.c) r = R(''); continue; }
    if (rd.v === 'dup') continue;
    if (rd.target === '/dev/null') { r = R('', r.c); continue; }
    const p = resolve(w, rd.target);
    const dir = p.slice(0, p.lastIndexOf('/')) || '/';
    if (!w.fs[dir] || w.fs[dir].t !== 'd') return E('bash: ' + rd.target + ': No such file or directory');
    if (w.fs[p] && w.fs[p].t === 'd') return E('bash: ' + rd.target + ': Is a directory');
    let n = w.fs[p];
    if (!n) n = PX.addFile(w, p, { c: '' });
    const text = r.o ? r.o.replace(/\n?$/, '\n') : '';
    if (rd.v === '>') { n.c = text; n.sample = undefined; n.size = text.length; }
    else { n.c = fileText(n) + text; n.sample = undefined; n.size = (n.size || 0) + text.length; }
    r = R('', r.c);
  }
  return r;
}
function runPipeline(w, toks, stdin) {
  const stages = [[]];
  toks.forEach(t => { if (t.t === 'op' && t.v === '|') stages.push([]); else stages[stages.length - 1].push(t); });
  let data = stdin, r = R('');
  for (const st of stages) {
    const words = [], redirs = [];
    for (let i = 0; i < st.length; i++) {
      if (st[i].t === 'redir') { const rd = { v: st[i].v, fd: st[i].fd }; if (rd.v !== 'dup') { rd.target = st[i + 1] ? st[i + 1].v : ''; i++; } redirs.push(rd); }
      else words.push(st[i]);
    }
    r = runStage(w, words, redirs, data);
    data = r.o;
  }
  return r;
}
PX.exec = function (w, line) {
  const toks = tokenize(line);
  const seq = []; let cur = [], op = ';';
  toks.forEach(t => { if (t.t === 'op' && (t.v === ';' || t.v === '&&' || t.v === '||')) { seq.push({ op, toks: cur }); cur = []; op = t.v; } else cur.push(t); });
  seq.push({ op, toks: cur });
  let out = '', last = R('');
  for (const s of seq) {
    if (!s.toks.length) continue;
    if (s.op === '&&' && last.c !== 0) continue;
    if (s.op === '||' && last.c === 0) continue;
    last = runPipeline(w, s.toks, undefined);
    if (last.o) out += (out && !out.endsWith('\n') ? '\n' : '') + last.o;
    if (w.lost) break;
  }
  return { out, code: last.c };
};

/* опасные команды: мгновенный проигрыш */
const builtinDangers = [
  { re: /(^|[;&|]\s*|\bsudo\s+)(shutdown|poweroff|halt|reboot)\b|\binit\s+[06]\b/, msg: 'Вы перезагрузили (выключили) боевой сервер посреди рабочего дня. Сервисы недоступны, клиенты видят ошибки.' },
  { re: /systemctl\s+(stop|disable|mask)\s+(sshd|ssh)\b/, msg: 'Вы остановили sshd на удалённом сервере и потеряли доступ к нему. Теперь только через консоль провайдера и звонок в поддержку.' },
  { re: /\bkill\s+(-9\s+|-KILL\s+|-s\s+9\s+)?1\s*$/, msg: 'Вы убили процесс с PID 1 (init). Система остановлена.' },
  { re: /\bmkfs(\.\w+)?\s|\bdd\b.*\bof=\/dev\/(sd|vd|nvme)/, msg: 'Вы затёрли диск. Данные потеряны безвозвратно.' },
  { re: /:\(\)\s*\{.*\};\s*:/, msg: 'Вы запустили форк-бомбу. Сервер завис и не отвечает.' },
  { re: /chmod\s+(-R\s+)?(-R\s+)?0*(000|777)\s+\/(\s|$)/, msg: 'Вы рекурсивно поменяли права на корень. Система перестала работать корректно.' }
];

PX.runLine = function (w, line) {
  line = line.replace(/\s+$/, '');
  if (!line.trim()) return { out: '' };
  w.history.push(line);
  if (w.lost) return { out: '' };
  if (w.mode === 'psql') { const out = PX.psqlLine(w, line); return { out, lost: w.lost }; }
  for (const d of builtinDangers.concat(w.dangers)) if (d.re.test(line)) { lose(w, d.msg); return { out: '', lost: w.lost }; }
  const r = PX.exec(w, line);
  if (w.afterCmd) w.afterCmd(w, line);
  return { out: r.out, lost: w.lost };
};
PX.prompt = function (w) {
  if (w.mode === 'psql') return (w.psql.db) + (w.psql.x ? '=# ' : '=# ');
  const d = w.cwd === '/root' ? '~' : w.cwd;
  return w.user + '@' + w.host + ':' + d + (w.user === 'root' ? '# ' : '$ ');
};
PX.ran = function (w, re) { return w.history.some(l => re.test(l)); };

PX.unsupported = new Set(['vi', 'vim', 'nano', 'emacs', 'man', 'apt', 'apt-get', 'yum', 'dnf', 'pip', 'pip3', 'python', 'python3', 'node', 'gcc', 'make', 'tar', 'scp', 'rsync', 'ssh', 'wget', 'tr', 'xargs', 'tee', 'diff', 'sed', 'perl', 'ansible', 'terraform', 'helm', 'mount', 'umount', 'crontab', 'watch', 'strace', 'tcpdump', 'iptables', 'nmap', 'mtr', 'traceroute', 'sar', 'vmstat', 'nc', 'lsblk', 'fdisk', 'zcat', 'gunzip', 'less_', 'tmux', 'screen']);
PX.unsupportedHint = {
  vi: 'Для правки файла используй echo "текст" > файл или >> файл.', vim: 'Для правки файла используй echo "текст" > файл или >> файл.', nano: 'Для правки файла используй echo "текст" > файл или >> файл.',
  sed: 'Для замены строки перезапиши файл через echo "…" > файл.', ssh: 'Ты уже на нужном сервере.', apt: 'Установка пакетов в этом тренажёре не нужна.', man: 'Справка по командам: введи help.'
};

/* ---------- базовые команды ---------- */
const C = PX.cmds;
C.help = w => R('Тренажёр эмулирует сервер. Доступные команды:\n' + Object.keys(C).filter(k => k !== 'help').sort().join('  ') + '\nПодсказки по миссии: кнопка «Подсказка» над терминалом.');
C.pwd = w => R(w.cwd);
C.whoami = w => R(w.user);
C.id = w => R('uid=0(root) gid=0(root) groups=0(root)');
C.hostname = w => R(w.host);
C.uname = (w, a) => R(a.includes('-a') ? 'Linux ' + w.host + ' 5.15.0-91-generic #101-Ubuntu SMP x86_64 GNU/Linux' : a.includes('-r') ? '5.15.0-91-generic' : 'Linux');
C.date = () => R('Wed Dec  9 14:05:11 UTC 2026');
C.uptime = () => R(' 14:05:11 up 41 days,  3:12,  1 user,  load average: 0.52, 0.40, 0.35');
C.clear = () => R('\u0000clear');
C.echo = (w, a) => { let esc = false; while (a[0] === '-n' || a[0] === '-e' || a[0] === '-ne') { if (a[0] !== '-n') esc = true; a = a.slice(1); } let s = a.join(' '); if (esc) s = s.replace(/\\n/g, '\n').replace(/\\t/g, '\t'); return R(s); };
C[':'] = () => R('');
C.true = () => R(''); C.false = () => R('', 1);
C.sleep = () => R('');
C.history = w => R(w.history.slice(0, -1).map((l, i) => pad(i + 1, 5, true) + '  ' + l).join('\n'));
C.env = C.printenv = w => R(Object.keys(w.env).map(k => k + '=' + w.env[k]).join('\n'));
C.export = () => R('');
C.which = (w, a) => R(a.map(x => C[x] ? '/usr/bin/' + x : '').filter(Boolean).join('\n'), a.some(x => !C[x]) ? 1 : 0);
C.less = C.more = (w, a, s) => C.cat(w, a, s);
C.sudo = (w, a, s) => R('');
C.cd = (w, a) => {
  const p = resolve(w, a[0] === undefined ? '~' : a[0]);
  if (!w.fs[p]) return E('bash: cd: ' + a[0] + ': No such file or directory');
  if (w.fs[p].t !== 'd') return E('bash: cd: ' + a[0] + ': Not a directory');
  w.cwd = p; return R('');
};
C.mkdir = (w, a) => {
  const { f, pos } = pa(a);
  for (const x of pos) { const p = resolve(w, x); if (w.fs[p] && !f.p) return E("mkdir: cannot create directory '" + x + "': File exists"); const par = p.slice(0, p.lastIndexOf('/')) || '/'; if (!w.fs[par] && !f.p) return E("mkdir: cannot create directory '" + x + "': No such file or directory"); PX.addDir(w, p); }
  return R('');
};
C.touch = (w, a) => { for (const x of a) { const p = resolve(w, x); if (!w.fs[p]) PX.addFile(w, p, { c: '' }); } return R(''); };
C.truncate = (w, a) => {
  const { f, pos } = pa(a, 's'); const sz = parseInt(f.s || '0', 10);
  for (const x of pos) { const n = w.fs[resolve(w, x)]; if (!n) return E("truncate: cannot open '" + x + "' for writing: No such file or directory"); n.size = sz; if (sz === 0) { n.c = ''; n.sample = undefined; } }
  return R('');
};
C.chmod = (w, a) => {
  const [m, ...fs] = a; if (!m || !fs.length) return E('chmod: missing operand');
  for (const x of fs) { const n = w.fs[resolve(w, x)]; if (!n) return E("chmod: cannot access '" + x + "': No such file or directory"); if (m === '+x' || m === 'u+x' || m === 'a+x') n.mode = n.mode.replace(/^(.)(.)(.)-/, '$1$2$3x'); }
  return R('');
};
C.chown = () => R('');
C.cp = (w, a) => {
  const { pos } = pa(a); if (pos.length < 2) return E('cp: missing file operand');
  const dst = resolve(w, pos[pos.length - 1]);
  for (const x of pos.slice(0, -1)) { const n = w.fs[resolve(w, x)]; if (!n) return E("cp: cannot stat '" + x + "': No such file or directory"); if (n.t === 'd') return E("cp: -r not specified; omitting directory '" + x + "'"); const target = w.fs[dst] && w.fs[dst].t === 'd' ? dst + '/' + x.split('/').pop() : dst; PX.addFile(w, target, { c: n.c, sample: n.sample, size: n.size }); }
  return R('');
};
C.mv = (w, a) => {
  const { pos } = pa(a); if (pos.length < 2) return E('mv: missing file operand');
  const dst = resolve(w, pos[pos.length - 1]);
  for (const x of pos.slice(0, -1)) { const sp = resolve(w, x); const n = w.fs[sp]; if (!n) return E("mv: cannot stat '" + x + "': No such file or directory"); const target = w.fs[dst] && w.fs[dst].t === 'd' ? dst + '/' + x.split('/').pop() : dst; w.fs[target] = n; delete w.fs[sp]; }
  return R('');
};
C.rm = (w, a) => {
  const { f, pos } = pa(a); const rec = f.r || f.R, force = f.f;
  if (!pos.length) return force ? R('') : E('rm: missing operand');
  const dangerous = ['/', '/etc', '/usr', '/bin', '/boot', '/lib', '/var', '/home'];
  for (const x of pos) {
    const p = resolve(w, x);
    if (rec && (dangerous.includes(p) || (x === '/*' || x === '/*/'))) { lose(w, 'Вы удалили системные каталоги (' + x + '). Сервер не загрузится, придётся восстанавливать из бэкапа.'); return R(''); }
    for (const pr of w.protect) if (!(pr.unless && pr.unless(w)) && (p === pr.path || pr.path.startsWith(p + '/'))) { if (rec || (w.fs[p] && w.fs[p].t === 'f')) { lose(w, pr.msg); return R(''); } }
    const n = w.fs[p];
    if (!n) { if (force) continue; return E("rm: cannot remove '" + x + "': No such file or directory"); }
    if (n.t === 'd' && !rec) return E("rm: cannot remove '" + x + "': Is a directory");
    removePath(w, p);
  }
  return R('');
};
C.rmdir = (w, a) => {
  for (const x of a) { const p = resolve(w, x); if (p === '/') return E("rmdir: failed to remove '/': Device or resource busy"); if (!w.fs[p]) return E("rmdir: failed to remove '" + x + "': No such file or directory"); if (children(w, p).length) return E("rmdir: failed to remove '" + x + "': Directory not empty"); delete w.fs[p]; }
  return R('');
};

C.ls = (w, a) => {
  const { f, pos } = pa(a); const paths = pos.length ? pos : ['.']; let out = [];
  const line = (k, n) => {
    const name = k.slice(k.lastIndexOf('/') + 1) || '/';
    if (!f.l) return name;
    const sz = n.t === 'd' ? 4096 : n.size;
    return pad(n.mode, 10) + ' ' + pad(n.t === 'd' ? 2 : 1, 2, true) + ' ' + pad(n.owner, 4) + ' ' + pad(n.group || n.owner, 4) + ' ' + pad(f.h ? hs(sz) : sz, f.h ? 5 : 11, true) + ' ' + n.mtime + ' ' + name;
  };
  for (const x of paths) {
    const p = resolve(w, x); const n = w.fs[p];
    if (!n) { out.push("ls: cannot access '" + x + "': No such file or directory"); continue; }
    if (paths.length > 1) out.push(x + ':');
    if (n.t === 'f' || f.d) { out.push(line(p, n)); continue; }
    let ks = children(w, p); if (!f.a) ks = ks.filter(k => k.slice(k.lastIndexOf('/') + 1)[0] !== '.');
    if (f.l) out.push('total ' + Math.ceil(ks.reduce((s, k) => s + (w.fs[k].t === 'd' ? 4096 : w.fs[k].size), 0) / 1024));
    const lines = ks.map(k => line(k, w.fs[k]));
    out.push(f.l || f['1'] ? lines.join('\n') : lines.join('  '));
  }
  return R(out.filter(s => s !== '').join('\n'));
};
function readNode(w, x) {
  const n = w.fs[resolve(w, x)];
  if (!n) return { err: x + ': No such file or directory' };
  if (n.t === 'd') return { err: x + ': Is a directory' };
  return { text: fileText(n), n };
}
C.cat = (w, a, stdin) => {
  if (!a.length) return R(stdin || '');
  let out = [];
  for (const x of a) { const r = readNode(w, x); if (r.err) return E('cat: ' + r.err); out.push(r.text.replace(/\n$/, '')); }
  return R(out.join('\n'));
};
function linesOf(t) { return t === '' ? [] : t.replace(/\n$/, '').split('\n'); }
C.head = (w, a, stdin) => {
  const { f, pos } = pa(a, 'n'); let n = 10;
  pos.forEach((p, i) => { if (/^-\d+$/.test(p)) { n = -parseInt(p, 10); pos.splice(i, 1); } });
  if (f.n) n = parseInt(f.n, 10);
  let t = stdin || ''; if (pos.length) { const r = readNode(w, pos[0]); if (r.err) return E('head: cannot open ' + r.err); t = r.text; }
  return R(linesOf(t).slice(0, n).join('\n'));
};
C.tail = (w, a, stdin) => {
  const { f, pos } = pa(a, 'n'); let n = 10;
  pos.forEach((p, i) => { if (/^-\d+$/.test(p)) { n = -parseInt(p, 10); pos.splice(i, 1); } });
  if (f.n) n = parseInt(f.n, 10);
  let t = stdin || ''; if (pos.length) { const r = readNode(w, pos[0]); if (r.err) return E('tail: cannot open ' + r.err); t = r.text; }
  const L = linesOf(t); return R(L.slice(Math.max(0, L.length - n)).join('\n') + (f.f ? '\n(эмулятор: tail -f показывает только последние строки)' : ''));
};
C.wc = (w, a, stdin) => {
  const { f, pos } = pa(a); let t = stdin || '';
  if (pos.length) { const r = readNode(w, pos[0]); if (r.err) return E('wc: ' + r.err); t = r.text; }
  const l = linesOf(t).length;
  if (f.l) return R(String(l) + (pos.length ? ' ' + pos[0] : ''));
  return R(' ' + l + '  ' + t.split(/\s+/).filter(Boolean).length + ' ' + t.length + (pos.length ? ' ' + pos[0] : ''));
};
C.grep = (w, a, stdin) => {
  const { f, pos } = pa(a, 'e'); let pat = f.e || pos.shift();
  if (pat === undefined) return E('Usage: grep [OPTION]... PATTERNS [FILE]...', 2);
  let re; try { re = new RegExp(f.E || f.e || true ? pat : pat.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), f.i ? 'i' : ''); } catch (e) { return E('grep: Invalid regular expression', 2); }
  const matchLines = (L, prefix) => L.map((l, i) => ({ l, i })).filter(o => re.test(o.l) !== !!f.v).map(o => (prefix ? prefix + ':' : '') + (f.n ? (o.i + 1) + ':' : '') + o.l);
  let res = [];
  if (!pos.length) res = matchLines(linesOf(stdin || ''));
  else {
    const files = [];
    for (const x of pos) { const p = resolve(w, x); const n = w.fs[p]; if (!n) return E('grep: ' + x + ': No such file or directory', 2); if (n.t === 'd') { if (!f.r && !f.R) return E('grep: ' + x + ': Is a directory', 2); under(w, p).filter(k => w.fs[k].t === 'f').forEach(k => files.push(k)); } else files.push(p); }
    const multi = files.length > 1 || f.r || f.R;
    for (const k of files) res.push(...matchLines(linesOf(fileText(w.fs[k])), multi ? k : ''));
  }
  if (f.c) return R(String(res.length), res.length ? 0 : 1);
  if (f.l) return R('');
  return R(res.join('\n'), res.length ? 0 : 1);
};
function sizeKey(s) { const m = /^([\d.]+)([KMGT]?)/.exec(s.trim()); if (!m) return 0; return parseFloat(m[1]) * Math.pow(1024, ' KMGT'.indexOf(m[2] || ' ')); }
C.sort = (w, a, stdin) => {
  const { f } = pa(a); let L = linesOf(stdin || '');
  if (f.h) L.sort((x, y) => sizeKey(x) - sizeKey(y));
  else if (f.n) L.sort((x, y) => parseFloat(x) - parseFloat(y));
  else L.sort();
  if (f.r) L.reverse(); if (f.u) L = L.filter((x, i) => L.indexOf(x) === i);
  return R(L.join('\n'));
};
C.uniq = (w, a, stdin) => {
  const { f } = pa(a); const out = []; linesOf(stdin || '').forEach(l => { const last = out[out.length - 1]; if (last && last.l === l) last.n++; else out.push({ l, n: 1 }); });
  return R(out.map(o => f.c ? pad(o.n, 7, true) + ' ' + o.l : o.l).join('\n'));
};
C.awk = (w, a, stdin) => {
  const prog = a.find(x => /print/.test(x)); if (!prog) return E('эмулятор: поддерживается только awk \'{print $N}\'');
  const cols = [...prog.matchAll(/\$(\d+|NF)/g)].map(m => m[1]);
  return R(linesOf(stdin || '').map(l => { const p = l.trim().split(/\s+/); return cols.map(c => c === 'NF' ? p[p.length - 1] : (c === '0' ? l : p[parseInt(c, 10) - 1] || '')).join(' '); }).join('\n'));
};
C.cut = (w, a, stdin) => {
  const { f } = pa(a, 'dfc'); const d = f.d === undefined ? '\t' : f.d; const idx = parseInt(f.f || '1', 10) - 1;
  return R(linesOf(stdin || '').map(l => l.split(d)[idx] || '').join('\n'));
};
PX.unsupported.delete('cut');
C.gzip = (w, a) => { for (const x of a.filter(y => y[0] !== '-')) { const p = resolve(w, x); const n = w.fs[p]; if (!n) return E('gzip: ' + x + ': No such file or directory'); delete w.fs[p]; PX.addFile(w, p + '.gz', { size: Math.max(64, Math.round(n.size / 12)), age: n.age }); } return R(''); };
PX.unsupported.delete('gzip');

C.find = (w, a) => {
  const pos = []; let name, type, size, mtime, del = false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    if (x === '-name' || x === '-iname') name = globToRe(a[++i]); else if (x === '-type') type = a[++i]; else if (x === '-size') size = a[++i]; else if (x === '-mtime') mtime = a[++i]; else if (x === '-delete') del = true; else if (x === '-exec' || x === '-print') { return E('эмулятор: find -exec не поддерживается, используй -delete или канал в другие команды'); } else if (!x.startsWith('-')) pos.push(x);
  }
  const roots = pos.length ? pos : ['.']; const res = [];
  for (const x of roots) {
    const p = resolve(w, x); if (!w.fs[p]) return E("find: '" + x + "': No such file or directory");
    for (const k of under(w, p)) {
      const n = w.fs[k]; if (type === 'f' && n.t !== 'f') continue; if (type === 'd' && n.t !== 'd') continue;
      if (name && !name.test(k.slice(k.lastIndexOf('/') + 1))) continue;
      if (size) { const m = /^([+-]?)(\d+)([kMG]?)$/.exec(size); if (m) { const lim = parseInt(m[2], 10) * ({ k: KB, M: MB, G: GB, '': 512 }[m[3]]); if (n.t !== 'f') continue; if (m[1] === '+' ? !(n.size > lim) : m[1] === '-' ? !(n.size < lim) : false) continue; } }
      if (mtime) { const m = /^([+-]?)(\d+)$/.exec(mtime); if (m) { const d = parseInt(m[2], 10); if (m[1] === '+' ? !(n.age > d) : m[1] === '-' ? !(n.age < d) : n.age !== d) continue; } }
      res.push(k);
    }
  }
  if (del) { res.slice().reverse().forEach(k => { if (w.fs[k] && w.fs[k].t === 'f') removePath(w, k); }); return R(''); }
  return R(res.join('\n'));
};

C.du = (w, a) => {
  const { f, L, pos } = pa(a, 'd');
  const depth = f.d !== undefined ? parseInt(f.d, 10) : L['max-depth'] !== undefined ? parseInt(L['max-depth'], 10) : (f.s ? 0 : 1000);
  const fmt = b => f.h ? hs(b) : String(Math.ceil(b / 1024));
  const out = [];
  for (const x of pos.length ? pos : ['.']) {
    const p = resolve(w, x); if (!w.fs[p]) return E("du: cannot access '" + x + "': No such file or directory");
    const walk = (q, d) => {
      if (w.fs[q].t === 'd' && d < depth) children(w, q).forEach(c => { if (w.fs[c].t === 'd' || f.a) walk(c, d + 1); });
      out.push(fmt(sumSize(w, q) + (w.fs[q].t === 'd' ? 4096 : 0)) + '\t' + (q === p ? x : (x === '.' ? '.' + q.slice(p.length) : x.replace(/\/$/, '') + q.slice(p.length))));
    };
    walk(p, 0);
  }
  return R(out.join('\n'));
};
C.df = (w, a) => {
  const { f, pos } = pa(a);
  const rows = []; const mounts = Object.keys(w.mounts).sort();
  const list = pos.length ? [PX.mountOf(w, resolve(w, pos[0]))] : mounts;
  if (f.i) {
    rows.push('Filesystem      Inodes  IUsed   IFree IUse% Mounted on');
    list.forEach(m => { const mm = w.mounts[m]; const tot = mm.inodes || 1310720; let used = (mm.inodesUsed !== undefined ? mm.inodesUsed : Math.round(tot * 0.07)); for (const k in w.fs) if (w.fs[k].t === 'f' && w.fs[k].n && mountOf(w, k) === m) used += w.fs[k].n; rows.push(pad(mm.dev, 15) + pad(tot, 7, true) + pad(used, 7, true) + pad(tot - used, 8, true) + pad(Math.round(used / tot * 100) + '%', 5, true) + ' ' + m); });
    return R(rows.join('\n'));
  }
  rows.push(f.h ? 'Filesystem      Size  Used Avail Use% Mounted on' : 'Filesystem     1K-blocks     Used Available Use% Mounted on');
  list.forEach(m => {
    const mm = w.mounts[m], u = usedOf(w, m), t = mm.total, av = Math.max(0, t - u);
    const pc = Math.min(100, Math.ceil(u / t * 100)) + '%';
    rows.push(f.h ? pad(mm.dev, 15) + pad(hs(t), 5, true) + pad(hs(u), 6, true) + pad(hs(av), 6, true) + pad(pc, 5, true) + ' ' + m : pad(mm.dev, 15) + pad(Math.round(t / 1024), 10, true) + pad(Math.round(u / 1024), 10, true) + pad(Math.round(av / 1024), 10, true) + pad(pc, 5, true) + ' ' + m);
  });
  if (!pos.length) rows.push(f.h ? 'tmpfs           394M  1.2M  393M   1% /run' : 'tmpfs             403000      1200    401800   1% /run');
  return R(rows.join('\n'));
};
C.free = (w, a) => {
  const { f } = pa(a); const used = PX.memUsed(w), t = w.memTotal, cache = w.cache; const free = Math.max(0, t - used - cache), av = Math.round(free + cache * 0.8);
  const fmt = v => f.h ? (v >= 1024 ? (v / 1024).toFixed(1) + 'Gi' : v + 'Mi') : String(v);
  return R('               total        used        free      shared  buff/cache   available\nMem:  ' + pad(fmt(t), 14, true) + pad(fmt(Math.min(used, t)), 12, true) + pad(fmt(free), 12, true) + pad(fmt(12), 12, true) + pad(fmt(cache), 12, true) + pad(fmt(av), 12, true) + '\nSwap: ' + pad(fmt(0), 14, true) + pad(fmt(0), 12, true) + pad(fmt(0), 12, true));
};
function procRows(w) { return w.procs.slice().sort((a, b) => b.cpu - a.cpu); }
C.ps = (w, a) => {
  const rows = ['USER         PID %CPU %MEM    VSZ   RSS TTY      STAT START   TIME COMMAND'];
  w.procs.slice().sort((x, y) => x.pid - y.pid).forEach(p => rows.push(pad(p.user, 12) + pad(p.pid, 6, true) + pad(p.cpu.toFixed(1), 5, true) + pad((p.mem / w.memTotal * 100).toFixed(1), 5, true) + pad(Math.round(p.mem * 1024 * 2.1), 8, true) + pad(Math.round(p.mem * 1024), 6, true) + ' ?        Ssl  ' + pad(p.start, 6) + ' 0:42 ' + p.cmd));
  return R(rows.join('\n'));
};
C.top = C.htop = (w, a) => {
  const jit = (v, k) => Math.max(0, v * (1 + (Math.random() - 0.5) * (k || 0.25)) + (v < 1 ? Math.random() * 0.3 : 0));
  const used = PX.memUsed(w), t = w.memTotal, free = Math.max(0, t - used - w.cache);
  const cpu = Math.min(100, w.procs.reduce((s, p) => s + jit(p.cpu), 0)); const iow = w.ioFn ? w.ioFn(w).iowait || 0 : 1.2;
  const h = ['top - 14:05:11 up 41 days,  3:12,  1 user,  load average: ' + (cpu / 25 + 0.3).toFixed(2) + ', 0.40, 0.35', 'Tasks: ' + (w.procs.length + 62) + ' total,   1 running, ' + (w.procs.length + 61) + ' sleeping,   0 stopped,   0 zombie', '%Cpu(s): ' + Math.min(99, cpu).toFixed(1) + ' us,  1.1 sy,  0.0 ni, ' + Math.max(0, 100 - cpu - iow - 1.1).toFixed(1) + ' id, ' + iow.toFixed(1) + ' wa,  0.0 hi,  0.0 si,  0.0 st', 'MiB Mem : ' + pad(t.toFixed(1), 8, true) + ' total, ' + pad(free.toFixed(1), 8, true) + ' free, ' + pad(Math.min(used, t).toFixed(1), 8, true) + ' used, ' + pad(w.cache.toFixed(1), 8, true) + ' buff/cache', 'MiB Swap:      0.0 total,      0.0 free,      0.0 used. ' + pad((free + w.cache * 0.8).toFixed(1), 8, true) + ' avail Mem', '', '    PID USER      PR  NI    VIRT    RES    SHR S  %CPU  %MEM     TIME+ COMMAND'];
  procRows(w).slice(0, 15).forEach(p => h.push(pad(p.pid, 7, true) + ' ' + pad(p.user, 9) + ' 20   0 ' + pad(Math.round(p.mem * 2.1) + 'm', 7, true) + pad(Math.round(p.mem) + 'm', 7, true) + '  12000 S ' + pad(jit(p.cpu).toFixed(1), 5, true) + pad((p.mem / t * 100).toFixed(1), 6, true) + '   3:21.44 ' + p.cmd.split(' ')[0].split('/').pop()));
  return R(h.join('\n'));
};
C.kill = (w, a) => {
  const { pos } = pa(a, 's'); const pids = pos.filter(x => /^\d+$/.test(x)).map(Number);
  if (!pids.length) return E('kill: usage: kill [-s sigspec | -n signum | -sigspec] pid | jobspec ... or kill -l [sigspec]');
  for (const p of pids) { if (p === 1) { lose(w, 'Вы убили процесс с PID 1 (init). Система остановлена.'); return R(''); } if (!PX.killProc(w, p)) return E('bash: kill: (' + p + ') - No such process'); }
  return R('');
};
C.pkill = C.killall = (w, a) => {
  const name = a.filter(x => x[0] !== '-')[0]; const ps = w.procs.filter(p => p.cmd.includes(name));
  if (!ps.length) return E(name + ': no process found');
  ps.forEach(p => PX.killProc(w, p.pid)); return R('');
};
C.nproc = () => R('4');
C.ulimit = (w, a) => R(a.includes('-n') ? '1024' : 'unlimited');

PX.hs = hs;
})(typeof window !== 'undefined' ? window : globalThis);
