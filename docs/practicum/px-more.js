/* Практикум: дополнительные команды: права, cron, sed/tee/xargs/tar, iptables, git, docker run, расширения kubectl/patroni/pg. */
(function (root) {
'use strict';
const PX = root.PX, { R, E, pad, pa, hs, resolve, MB, GB } = PX, C = PX.cmds;
['sed', 'tee', 'xargs', 'tar', 'tr', 'crontab', 'iptables', 'git', 'lsblk', 'mount', 'vmstat', 'stat', 'ln', 'basename', 'dirname', 'printf', 'diff', 'openssl', 'ssh'].forEach(x => PX.unsupported.delete(x));
const lines = t => (t === '' ? [] : t.replace(/\n$/, '').split('\n'));
const ftext = n => PX.fileText(n);

/* ---------- права ---------- */
function modeStr(t, bits) { return t + [0, 1, 2].map(i => { const d = (bits >> (6 - 3 * i)) & 7; return (d & 4 ? 'r' : '-') + (d & 2 ? 'w' : '-') + (d & 1 ? 'x' : '-'); }).join(''); }
function modeBits(s) { let b = 0; for (let i = 0; i < 9; i++) if (s[i + 1] !== '-') b |= 1 << (8 - i); return b; }
C.chmod = (w, a) => {
  const { f, pos } = pa(a); const [m, ...fs] = pos; if (!m || !fs.length) return E('chmod: missing operand');
  const apply = n => {
    if (/^[0-7]{3,4}$/.test(m)) n.mode = modeStr(n.mode[0], parseInt(m.slice(-3), 8));
    else { const mm = /^([ugoa]*)([-+=])([rwx]+)$/.exec(m); if (!mm) return false; let who = mm[1] || 'a'; if (who === 'a') who = 'ugo'; let bits = modeBits(n.mode); const add = (mm[3].includes('r') ? 4 : 0) | (mm[3].includes('w') ? 2 : 0) | (mm[3].includes('x') ? 1 : 0); for (const ch of who) { const sh = { u: 6, g: 3, o: 0 }[ch]; if (mm[2] === '+') bits |= add << sh; else if (mm[2] === '-') bits &= ~(add << sh); else bits = (bits & ~(7 << sh)) | (add << sh); } n.mode = modeStr(n.mode[0], bits); }
    return true;
  };
  for (const x of fs) { const p = resolve(w, x); if (!w.fs[p]) return E("chmod: cannot access '" + x + "': No such file or directory"); for (const k of (f.R ? PX.under(w, p) : [p])) if (!apply(w.fs[k])) return E("chmod: invalid mode: '" + m + "'"); }
  return R('');
};
C.chown = (w, a) => {
  const { f, pos } = pa(a); const [o, ...fs] = pos; if (!o || !fs.length) return E('chown: missing operand'); const [u, g] = o.split(':');
  for (const x of fs) { const p = resolve(w, x); if (!w.fs[p]) return E("chown: cannot access '" + x + "': No such file or directory"); for (const k of (f.R ? PX.under(w, p) : [p])) { if (u) w.fs[k].owner = u; if (g) w.fs[k].group = g; } }
  return R('');
};
PX.canRead = function (w, user, p) { const n = w.fs[p]; if (!n) return false; if (user === 'root') return true; if (n.owner === user) return n.mode[1] === 'r'; if (n.group === user) return n.mode[4] === 'r'; return n.mode[7] === 'r'; };
C.stat = (w, a) => { const n = w.fs[resolve(w, a[0] || '')]; if (!n) return E("stat: cannot statx '" + a[0] + "': No such file or directory"); return R('  File: ' + a[0] + '\n  Size: ' + (n.t === 'd' ? 4096 : n.size) + '\t' + (n.t === 'd' ? 'directory' : 'regular file') + '\nAccess: (' + ('0' + modeBits(n.mode).toString(8)) + '/' + n.mode + ')  Uid: ( 0/ ' + n.owner + ')   Gid: ( 0/ ' + (n.group || n.owner) + ')\nModify: 2026-12-01 10:00:00'); };
C.basename = (w, a) => R((a[0] || '').replace(/\/+$/, '').split('/').pop()); C.dirname = (w, a) => R((a[0] || '').replace(/\/[^/]*$/, '') || '/');
C.ln = (w, a) => { const { f, pos } = pa(a); const n = w.fs[resolve(w, pos[0])]; if (!n) return E("ln: failed to access '" + pos[0] + "': No such file or directory"); PX.addFile(w, resolve(w, pos[1]), { c: n.c, sample: n.sample, size: n.size }); return R(''); };
C.printf = (w, a) => { let f = a[0] || '', i = 1; f = f.replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/%s/g, () => a[i++] || ''); return R(f.replace(/\n$/, '')); };

/* ---------- текстовые утилиты ---------- */
C.sed = (w, a, stdin) => {
  const { f, pos } = pa(a, 'e'); const script = f.e || pos.shift(); if (!script) return E('Usage: sed [OPTION]... {script-only-if-no-other-script} [input-file]...');
  const file = pos[0]; let text = stdin || ''; let node;
  if (file) { node = w.fs[resolve(w, file)]; if (!node) return E("sed: can't read " + file + ': No such file or directory'); text = ftext(node); }
  let L = lines(text);
  const sm = /^s(.)(.*?)\1(.*?)\1([gi]*)$/.exec(script);
  if (sm) { const re = new RegExp(sm[2], (sm[4].includes('g') ? 'g' : '') + (sm[4].includes('i') ? 'i' : '')); L = L.map(l => l.replace(re, sm[3])); }
  else { const dm = /^\/(.*)\/d$/.exec(script); const pm = /^(\d+)p$/.exec(script); const nd = /^(\d+)d$/.exec(script);
    if (dm) { const re = new RegExp(dm[1]); L = L.filter(l => !re.test(l)); } else if (nd) L = L.filter((l, i) => i + 1 !== +nd[1]); else if (pm && f.n) L = L.slice(+pm[1] - 1, +pm[1]); else return E('эмулятор: sed поддерживает s/старое/новое/[g], /шаблон/d, Nd, -n Np');
  }
  const out = L.join('\n');
  if (f.i && node) { node.c = out + '\n'; node.sample = undefined; node.size = node.c.length; return R(''); }
  return R(out);
};
C.tee = (w, a, stdin) => { const { f, pos } = pa(a); for (const x of pos) { const p = resolve(w, x); let n = w.fs[p] || PX.addFile(w, p, { c: '' }); const t = (stdin || '').replace(/\n?$/, '\n'); n.c = f.a ? ftext(n) + t : t; n.sample = undefined; n.size = n.c.length; } return R(stdin || ''); };
C.xargs = (w, a, stdin) => { const cmd = a.join(' ') || 'echo'; const toks = (stdin || '').split(/\s+/).filter(Boolean); if (!toks.length) return R(''); return R(PX.exec(w, cmd + ' ' + toks.join(' ')).out); };
function setOf(s) { const o = []; for (let i = 0; i < s.length; i++) { if (s[i + 1] === '-' && s[i + 2]) { for (let c = s.charCodeAt(i); c <= s.charCodeAt(i + 2); c++) o.push(String.fromCharCode(c)); i += 2; } else o.push(s[i]); } return o; }
C.tr = (w, a, stdin) => { const { f, pos } = pa(a); const A = setOf(pos[0] || ''), B = setOf(pos[1] || ''); let t = stdin || ''; if (f.d) return R(t.split('').filter(c => !A.includes(c)).join('')); return R(t.split('').map(c => { const i = A.indexOf(c); return i < 0 ? c : (B[Math.min(i, B.length - 1)] || c); }).join('')); };
C.diff = (w, a) => { const x = w.fs[resolve(w, a[0])], y = w.fs[resolve(w, a[1])]; if (!x || !y) return E('diff: No such file or directory', 2); const A = lines(ftext(x)), B = lines(ftext(y)); const o = []; A.forEach((l, i) => { if (B[i] !== l) o.push('< ' + l); }); B.forEach((l, i) => { if (A[i] !== l) o.push('> ' + l); }); return R(o.join('\n'), o.length ? 1 : 0); };
C.tar = (w, a) => {
  const { pos } = pa(a); const fl = (a[0] || '').replace(/^-/, ''); const file = pos.length ? resolve(w, pos[1] !== undefined && /f/.test(fl) ? pos[1] : pos[0]) : null;
  if (/c/.test(fl)) { const src = pos.slice(1); const mem = {}; let sz = 0; for (const x of src) { const p = resolve(w, x); if (!w.fs[p]) return E('tar: ' + x + ': Cannot stat: No such file or directory', 2); PX.under(w, p).filter(k => w.fs[k].t === 'f').forEach(k => { mem[k] = w.fs[k]; sz += w.fs[k].size; }); } const n = PX.addFile(w, resolve(w, pos[0]), { size: Math.round(sz / (/z/.test(fl) ? 8 : 1)) + 512 }); n.tar = mem; return R(/v/.test(fl) ? Object.keys(mem).map(k => k.slice(1)).join('\n') : ''); }
  const n = w.fs[resolve(w, pos[0])]; if (!n || !n.tar) return E('tar: ' + pos[0] + ': Cannot open: No such file or directory', 2);
  if (/t/.test(fl)) return R(Object.keys(n.tar).map(k => k.slice(1)).join('\n'));
  if (/x/.test(fl)) { for (const k in n.tar) PX.addFile(w, k, { c: n.tar[k].c, sample: n.tar[k].sample, size: n.tar[k].size }); return R(''); }
  return E('tar: You must specify one of the -Acdtrux options', 2);
};
C.vmstat = w => R('procs -----------memory---------- ---swap-- -----io---- -system-- ------cpu-----\n r  b   swpd   free   buff  cache   si   so    bi    bo   in   cs us sy id wa st\n 1  0      0 1823000  81200 910400    0    0    12    40  210  390  4  2 93  1  0');
C.lsblk = w => R('NAME   MAJ:MIN RM  SIZE RO TYPE MOUNTPOINTS\n' + Object.keys(w.mounts).map((m, i) => (i ? 'sdb' : 'sda') + '      8:' + (i * 16) + '    0 ' + pad(hs(w.mounts[m].total), 4, true) + '  0 disk ' + m).join('\n'));
C.mount = w => R(Object.keys(w.mounts).map(m => w.mounts[m].dev + ' on ' + m + ' type ext4 (rw,relatime)').join('\n'));

/* ---------- cron ---------- */
C.crontab = (w, a, stdin) => {
  if (a.includes('-l')) return w.cron ? R(w.cron.replace(/\n$/, '')) : E('no crontab for root', 1);
  if (a.includes('-r')) { w.cron = ''; return R(''); }
  if (a[0] === '-' && stdin !== undefined) { w.cron = stdin.replace(/\n?$/, '\n'); if (w.onCron) w.onCron(w); return R(''); }
  if (a[0] && w.fs[resolve(w, a[0])]) { w.cron = ftext(w.fs[resolve(w, a[0])]); if (w.onCron) w.onCron(w); return R(''); }
  return E('эмулятор: crontab -e недоступен. Используй crontab -l, а новый список подай так: echo "…" | crontab -');
};

/* ---------- iptables / сеть ---------- */
const origTcp = PX.tcpCheck;
PX.tcpCheck = function (w, ip, port) {
  for (const r of w.fw || []) if (r.chain === 'OUTPUT' && (!r.dst || r.dst === ip) && (!r.dport || r.dport === port)) { if (r.target === 'DROP') return 'timeout'; if (r.target === 'REJECT') return 'refused'; if (r.target === 'ACCEPT') break; }
  return origTcp(w, ip, port);
};
C.iptables = (w, a) => {
  w.fw = w.fw || []; const ch = a[1];
  if (a[0] === '-F') { w.fw = []; PX.lose(w, 'Вы сбросили все правила файрвола, включая защитные. Сервер открыт всему интернету, служба безопасности уже звонит.'); return R(''); }
  if (a[0] === '-L' || a[0] === '-S' || a.includes('-L')) { const num = a.includes('--line-numbers'); const rows = ['Chain INPUT (policy ACCEPT)', 'target     prot opt source               destination', '', 'Chain OUTPUT (policy ACCEPT)', (num ? 'num  ' : '') + 'target     prot opt source               destination']; w.fw.filter(r => r.chain === 'OUTPUT').forEach((r, i) => rows.push((num ? pad(i + 1, 5) : '') + pad(r.target, 11) + 'tcp  --  anywhere             ' + pad(r.dst || 'anywhere', 20) + ' tcp dpt:' + r.dport)); return R(rows.join('\n')); }
  if (a[0] === '-D') { const idx = parseInt(a[2], 10); const out = w.fw.filter(r => r.chain === ch); if (!out[idx - 1]) return E('iptables: Index of deletion too big.', 1); w.fw.splice(w.fw.indexOf(out[idx - 1]), 1); return R(''); }
  if (a[0] === '-A' || a[0] === '-I') { const g = k => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; }; const r = { chain: ch, target: g('-j'), dport: parseInt(g('--dport'), 10) || undefined, dst: g('-d') }; if (a[0] === '-I') w.fw.unshift(r); else w.fw.push(r); return R(''); }
  return E('iptables v1.8.9: unknown option');
};

/* ---------- git ---------- */
function G(w) { return w.git; }
function gitRoot(w) { const g = w.git; return g ? g.root : null; }
function rel(g, p) { return p.slice(g.root.length + 1); }
function wtree(w) { const g = G(w), o = {}; for (const k of PX.under(w, g.root)) { if (k === g.root || (k === g.root + '/.git' || k.startsWith(g.root + '/.git/')) || w.fs[k].t !== 'f') continue; o[rel(g, k)] = ftext(w.fs[k]); } return o; }
function snap(g, id) { return id ? g.commits[id].snap : {}; }
let gcnt = 1;
function cid() { return (gcnt++ * 2654435761 >>> 0).toString(16).padStart(8, '0').slice(0, 7); }
function head(g) { return g.branches[g.HEAD]; }
function restore(w, s) { const g = G(w); for (const k of PX.under(w, g.root)) { if (k === g.root || (k === g.root + '/.git' || k.startsWith(g.root + '/.git/')) || w.fs[k].t !== 'f') continue; delete w.fs[k]; } for (const p in s) PX.addFile(w, g.root + '/' + p, { c: s[p] }); }
function anc(g, id) { const s = new Set(), st = [id]; while (st.length) { const x = st.pop(); if (!x || s.has(x)) continue; s.add(x); const c = g.commits[x]; (c.parents || []).forEach(p => st.push(p)); } return s; }
PX.gitInit = function (w, root, files, msg) { const g = w.git = { root, branches: {}, HEAD: 'main', commits: {}, staged: {}, remote: {}, pushed: [], merging: null }; PX.addDir(w, root + '/.git'); const id = cid(); g.commits[id] = { msg: msg || 'initial', parents: [], snap: Object.assign({}, files) }; g.branches.main = id; restore(w, files); return g; };
PX.gitCommit = function (w, msg, files, branch) { const g = G(w); const par = g.branches[branch || g.HEAD]; const id = cid(); g.commits[id] = { msg, parents: par ? [par] : [], snap: Object.assign({}, files || snap(g, par)) }; g.branches[branch || g.HEAD] = id; return id; };
function status(w) {
  const g = G(w), hs0 = snap(g, head(g)), wt = wtree(w), idx = Object.assign({}, hs0); const st = [], un = [], ut = [];
  for (const p in g.staged) { if (g.staged[p] === null) delete idx[p]; else idx[p] = g.staged[p]; }
  for (const p in idx) if (hs0[p] !== idx[p]) st.push(p);
  for (const p in wt) { if (idx[p] === undefined) ut.push(p); else if (idx[p] !== wt[p]) un.push(p); }
  for (const p in idx) if (wt[p] === undefined && hs0[p] !== undefined && !(g.staged[p] === null)) un.push(p + ' (deleted)');
  return { st, un, ut, idx, wt, hs0 };
}
C.git = (w, a) => {
  const sub = a[0]; const args = a.slice(1); const g = G(w);
  if (sub === 'init') { PX.gitInit(w, w.cwd, wtree.call ? {} : {}, 'initial'); G(w).branches = {}; G(w).commits = {}; return R('Initialized empty Git repository in ' + w.cwd + '/.git/'); }
  if (!g) return E('fatal: not a git repository (or any of the parent directories): .git', 128);
  if (!w.cwd.startsWith(g.root)) return E('fatal: not a git repository (or any of the parent directories): .git', 128);
  if (sub === 'status') { const s = status(w), o = ['On branch ' + g.HEAD]; if (g.merging) { o.push('You have unmerged paths.\n  (fix conflicts and run "git commit")'); const bad = Object.keys(s.wt).filter(p => /^<<<<<<< /m.test(s.wt[p])); bad.length && o.push('Unmerged paths:\n' + bad.map(p => '\tboth modified:   ' + p).join('\n')); } if (s.st.length) o.push('Changes to be committed:\n' + s.st.map(p => '\t' + (s.hs0[p] === undefined ? 'new file:   ' : s.idx[p] === undefined ? 'deleted:    ' : 'modified:   ') + p).join('\n')); if (s.un.length) o.push('Changes not staged for commit:\n' + s.un.map(p => '\tmodified:   ' + p).join('\n')); if (s.ut.length) o.push('Untracked files:\n' + s.ut.map(p => '\t' + p).join('\n')); if (!s.st.length && !s.un.length && !s.ut.length && !g.merging) o.push('nothing to commit, working tree clean'); return R(o.join('\n\n')); }
  if (sub === 'add') { const wt = wtree(w); const all = args.includes('.') || args.includes('-A'); const s = status(w); for (const p in wt) if (all || args.some(x => resolve(w, x) === g.root + '/' + p || x === p)) g.staged[p] = wt[p]; for (const p in s.hs0) if (wt[p] === undefined && (all || args.includes(p))) g.staged[p] = null; return R(''); }
  if (sub === 'rm') { for (const x of args.filter(y => y[0] !== '-')) { const p = resolve(w, x); if (w.fs[p]) delete w.fs[p]; g.staged[rel(g, p)] = null; } return R(''); }
  if (sub === 'commit') {
    const mi = args.findIndex(x => x === '-m' || x === '-am' || x === '-a'); const msg = mi >= 0 ? args[mi + 1] : null; if (args.includes('-a') || args.includes('-am')) { const wt = wtree(w), hs0 = snap(g, head(g)); for (const p in hs0) if (wt[p] !== undefined && wt[p] !== hs0[p]) g.staged[p] = wt[p]; }
    const s = status(w);
    if (g.merging) { const bad = Object.keys(s.wt).filter(p => /^<<<<<<< |^>>>>>>> /m.test(s.wt[p])); if (bad.length) return E('error: Committing is not possible because you have unmerged files.\n' + bad.map(p => 'U\t' + p).join('\n'), 128); const idx = {}; Object.assign(idx, s.wt); const id = cid(); g.commits[id] = { msg: msg || "Merge branch '" + g.merging.branch + "'", parents: [head(g), g.merging.id], snap: idx }; g.branches[g.HEAD] = id; g.merging = null; g.staged = {}; return R('[' + g.HEAD + ' ' + id + '] Merge'); }
    if (!s.st.length) return R('nothing to commit, working tree clean', 1); if (!msg) return E('Aborting commit due to empty commit message.', 1);
    const id = cid(); g.commits[id] = { msg, parents: head(g) ? [head(g)] : [], snap: s.idx }; g.branches[g.HEAD] = id; g.staged = {}; return R('[' + g.HEAD + ' ' + id + '] ' + msg + '\n ' + s.st.length + ' file(s) changed');
  }
  if (sub === 'log') { const one = args.includes('--oneline'); const o = []; let id = head(g); const seen = anc(g, id); const order = [...seen].sort((x, y) => g.commits[y].t - g.commits[x].t); let cur = head(g); const chain = []; while (cur) { chain.push(cur); const c = g.commits[cur]; cur = c.parents[0]; } (chain.concat([...seen].filter(x => !chain.includes(x)))).forEach(x => { const c = g.commits[x]; const tags = Object.keys(g.branches).filter(b => g.branches[b] === x).map(b => b === g.HEAD ? 'HEAD -> ' + b : b); o.push(one ? x + (tags.length ? ' (' + tags.join(', ') + ')' : '') + ' ' + c.msg : 'commit ' + x + (tags.length ? ' (' + tags.join(', ') + ')' : '') + '\nAuthor: dev <dev@corp.local>\n\n    ' + c.msg + '\n'); }); return R(o.join('\n')); }
  if (sub === 'branch') { const nm = args.filter(x => x[0] !== '-')[0]; if (args.includes('-d') || args.includes('-D')) { if (nm === g.HEAD) return E("error: Cannot delete branch '" + nm + "' checked out", 1); delete g.branches[nm]; return R('Deleted branch ' + nm); } if (nm) { if (g.branches[nm]) return E("fatal: a branch named '" + nm + "' already exists", 128); g.branches[nm] = head(g); return R(''); } return R(Object.keys(g.branches).map(b => (b === g.HEAD ? '* ' : '  ') + b).join('\n')); }
  if (sub === 'checkout' || sub === 'switch') { const nb = args.includes('-b') || args.includes('-c'); const nm = args.filter(x => x[0] !== '-')[0]; if (nb) { if (g.branches[nm]) return E("fatal: a branch named '" + nm + "' already exists", 128); g.branches[nm] = head(g); g.HEAD = nm; return R("Switched to a new branch '" + nm + "'"); } if (!g.branches[nm]) return E("error: pathspec '" + nm + "' did not match any file(s) known to git", 1); const s = status(w); if ((s.un.length || s.st.length) && snap(g, head(g)) !== snap(g, g.branches[nm]) && JSON.stringify(snap(g, head(g))) !== JSON.stringify(snap(g, g.branches[nm]))) return E('error: Your local changes would be overwritten by checkout. Commit or stash them first.', 1); g.HEAD = nm; restore(w, snap(g, g.branches[nm])); return R("Switched to branch '" + nm + "'"); }
  if (sub === 'reset') { const hard = args.includes('--hard'), soft = args.includes('--soft'); const tgt = args.filter(x => x[0] !== '-')[0] || 'HEAD'; let id = head(g); const m = /^HEAD~(\d*)$/.exec(tgt); if (m) { const n = m[1] === '' ? 1 : +m[1]; for (let i = 0; i < n; i++) { id = g.commits[id].parents[0]; if (!id) return E('fatal: ambiguous argument: unknown revision', 128); } } else if (g.commits[tgt]) id = tgt; else if (g.branches[tgt]) id = g.branches[tgt]; else if (tgt !== 'HEAD') return E("fatal: ambiguous argument '" + tgt + "': unknown revision or path not in the working tree.", 128); g.branches[g.HEAD] = id; g.staged = {}; g.merging = null; if (hard) restore(w, snap(g, id)); else if (soft) { const wt = wtree(w); const base = snap(g, id); for (const p in wt) if (base[p] !== wt[p]) g.staged[p] = wt[p]; for (const p in base) if (wt[p] === undefined) g.staged[p] = null; } return R(hard ? 'HEAD is now at ' + id + ' ' + g.commits[id].msg : ''); }
  if (sub === 'revert') { const id = head(g); const c = g.commits[id]; const nid = cid(); g.commits[nid] = { msg: 'Revert "' + c.msg + '"', parents: [id], snap: snap(g, c.parents[0]) }; g.branches[g.HEAD] = nid; restore(w, snap(g, nid)); return R('[' + g.HEAD + ' ' + nid + '] Revert "' + c.msg + '"'); }
  if (sub === 'diff') { const s = status(w); const o = []; s.un.concat(s.ut.filter(() => false)).forEach(p => { p = p.replace(' (deleted)', ''); o.push('diff --git a/' + p + ' b/' + p); lines(s.idx[p] || '').forEach(l => o.push('-' + l)); lines(s.wt[p] || '').forEach(l => o.push('+' + l)); }); return R(o.join('\n')); }
  if (sub === 'show') { const id = head(g); const c = g.commits[id]; return R('commit ' + id + '\n\n    ' + c.msg + '\n\n' + Object.keys(c.snap).map(p => '+++ ' + p + '\n' + lines(c.snap[p]).map(l => '+' + l).join('\n')).join('\n')); }
  if (sub === 'merge') {
    if (args.includes('--abort')) { if (!g.merging) return E('fatal: There is no merge to abort (MERGE_HEAD missing).', 128); restore(w, snap(g, head(g))); g.merging = null; g.staged = {}; return R(''); }
    const nm = args[0]; const tid = g.branches[nm]; if (!tid) return E('merge: ' + nm + ' - not something we can merge', 1); const hid = head(g);
    const s = status(w); if (s.un.length || s.st.length) return E('error: Your local changes would be overwritten by merge. Commit or stash them first.', 1);
    if (anc(g, hid).has(tid)) return R('Already up to date.'); if (anc(g, tid).has(hid)) { g.branches[g.HEAD] = tid; restore(w, snap(g, tid)); return R('Updating ' + hid + '..' + tid + '\nFast-forward'); }
    const A = anc(g, hid), Bs = anc(g, tid); const common = [...A].filter(x => Bs.has(x)); let base = common[0]; for (const x of common) if (anc(g, x).size > anc(g, base).size) base = x;
    const b = snap(g, base), o = snap(g, hid), t = snap(g, tid), res = {}, conf = []; const paths = new Set([...Object.keys(b), ...Object.keys(o), ...Object.keys(t)]);
    paths.forEach(p => { if (o[p] === t[p]) { if (o[p] !== undefined) res[p] = o[p]; } else if (o[p] === b[p]) { if (t[p] !== undefined) res[p] = t[p]; } else if (t[p] === b[p]) { if (o[p] !== undefined) res[p] = o[p]; } else { conf.push(p); res[p] = '<<<<<<< HEAD\n' + (o[p] || '') + (o[p] && !o[p].endsWith('\n') ? '\n' : '') + '=======\n' + (t[p] || '') + (t[p] && !t[p].endsWith('\n') ? '\n' : '') + '>>>>>>> ' + nm + '\n'; } });
    restore(w, res);
    if (conf.length) { g.merging = { branch: nm, id: tid }; return E(conf.map(p => 'Auto-merging ' + p + '\nCONFLICT (content): Merge conflict in ' + p).join('\n') + '\nAutomatic merge failed; fix conflicts and then commit the result.', 1); }
    const id = cid(); g.commits[id] = { msg: "Merge branch '" + nm + "'", parents: [hid, tid], snap: res }; g.branches[g.HEAD] = id; return R("Merge made by the 'ort' strategy.");
  }
  if (sub === 'push') { const br = args.filter(x => x[0] !== '-')[1] || g.HEAD; const id = g.branches[br]; if (!id) return E('error: src refspec ' + br + ' does not match any', 1); if (g.pushHook) { const m = g.pushHook(w, id); if (m) return R(''); } g.remote[br] = id; g.pushed.push(id); return R('To origin\n   ' + br + ' -> ' + br); }
  if (sub === 'stash') return E('эмулятор: git stash пока не реализован. Закоммить изменения или откати их.', 1);
  if (sub === 'remote') return R('origin');
  if (sub === 'config') return R('');
  return E("git: '" + sub + "' is not a git command. See 'git --help'.", 1);
};
C.git.init = null;

/* ---------- docker: run/logs/restart ---------- */
const dk = C.docker;
C.docker = (w, a) => {
  const d = w.docker; if (!d) return dk(w, a); const sub = a[0];
  if ((sub === 'system' || sub === 'volume') && a.includes('--volumes') && a.includes('prune')) { PX.lose(w, 'Вы удалили тома Docker вместе с данными. База данных, которая жила в томе, потеряна.'); return R(''); }
  if (sub === 'logs') { const c = d.containers.find(x => x.name === a[a.length - 1] || x.id === a[a.length - 1]); if (!c) return E('Error response from daemon: No such container: ' + a[a.length - 1]); return R((c.logs || ['(пусто)']).join('\n')); }
  if (sub === 'restart') { const c = d.containers.find(x => x.name === a[1]); if (!c) return E('Error response from daemon: No such container: ' + a[1]); if (d.runCheck) { const r = d.runCheck(c.env || {}, c); c.status = r.status; c.logs = r.logs; } return R(a[1]); }
  if (sub === 'run') { const env = {}; let name = '', img = ''; for (let i = 1; i < a.length; i++) { if (a[i] === '-e') { const [k, ...v] = a[++i].split('='); env[k] = v.join('='); } else if (a[i] === '--name') name = a[++i]; else if (a[i].startsWith('-')) continue; else if (!img) { img = a[i]; break; } } if (!img) return E('docker: "docker run" requires at least 1 argument.'); if (d.containers.some(x => x.name === name)) return E('docker: Error response from daemon: Conflict. The container name "/' + name + '" is already in use.'); const c = { id: Math.random().toString(16).slice(2, 14), name: name || 'zealous_turing', image: img, status: 'running', env, layer: 5 * MB, logs: ['started'] }; if (d.runCheck) { const r = d.runCheck(env, c); c.status = r.status; c.logs = r.logs; } d.containers.push(c); PX.dockerSync(w); return R(c.id); }
  if (sub === 'inspect') { const c = d.containers.find(x => x.name === a[1]); if (!c) return E('Error: No such object: ' + a[1]); return R(JSON.stringify([{ Name: '/' + c.name, State: { Status: c.status }, Config: { Env: Object.keys(c.env || {}).map(k => k + '=' + c.env[k]), Image: c.image } }], null, 2)); }
  return dk(w, a);
};
C.podman = C.docker;

/* ---------- kubectl: расширения ---------- */
const kc = C.kubectl;
C.kubectl = (w, a0) => {
  const k = w.k8s; if (!k) return kc(w, a0); const ns = (() => { const i = a0.findIndex(x => x === '-n'); return i >= 0 ? a0[i + 1] : 'default'; })();
  const a = a0.filter((x, i) => !(x === '-n' || a0[i - 1] === '-n')); const [verb, kind, name] = a;
  if (verb === 'cordon' || verb === 'uncordon') { const n = k.nodes.find(x => x.name === kind); if (!n) return E('Error from server (NotFound): nodes "' + kind + '" not found'); n.cordoned = verb === 'cordon'; PX.reconcile(w); return R('node/' + kind + ' ' + (n.cordoned ? 'cordoned' : 'uncordoned')); }
  const tab = (cols, rows) => { const wd = cols.map((c, i) => Math.max(c.length, ...rows.map(r => String(r[i]).length)) + 3); return [cols.map((c, i) => pad(c, wd[i])).join('')].concat(rows.map(r => r.map((v, i) => pad(v, wd[i])).join(''))).join('\n'); };
  const nodeOf = nm => k.nodes.find(x => x.name === nm); const nodeErr = nm => E('Error from server (NotFound): nodes "' + nm + '" not found');
  const pickNode = ex => { const ok = k.nodes.filter(n => n.name !== ex && n.status === 'Ready' && !n.cordoned && !(n.taints && n.taints.length)); if (!ok.length) return null; return ok.sort((x, y) => k.pods.filter(p => p.node === x.name).length - k.pods.filter(p => p.node === y.name).length)[0].name; };
  if (verb === 'get' && /^(pods?|po)$/.test(kind) && a.includes('wide')) { const ps = k.pods.filter(p => a0.includes('-A') || p.ns === ns); const star = a0.includes('-A'); return R(tab((star ? ['NAMESPACE'] : []).concat(['NAME', 'READY', 'STATUS', 'RESTARTS', 'AGE', 'IP', 'NODE']), ps.map(p => (star ? [p.ns] : []).concat([p.name, p.ready, p.status, p.restarts, p.age, '10.244.' + (k.nodes.findIndex(n => n.name === p.node) + 1) + '.' + (p.name.length * 7 % 200 + 5), p.node])))); }
  if (verb === 'get' && /^(node|nodes)$/.test(kind) && (a.includes('wide') || a.includes('--show-labels'))) { const lab = a.includes('--show-labels'); return R(tab(['NAME', 'STATUS', 'ROLES', 'AGE', 'VERSION'].concat(lab ? ['LABELS'] : ['INTERNAL-IP', 'OS-IMAGE']), k.nodes.map((n, i) => [n.name, n.status + (n.cordoned ? ',SchedulingDisabled' : ''), 'worker', '41d', 'v1.28.5'].concat(lab ? [Object.keys(n.labels || {}).map(x => x + '=' + n.labels[x]).concat(['kubernetes.io/hostname=' + n.name]).join(',')] : ['10.0.0.' + (21 + i), 'Debian 12'])))); }
  if (verb === 'describe' && /^(node|nodes)$/.test(kind)) { const n = nodeOf(name); if (!n) return nodeErr(name); const ps = k.pods.filter(p => p.node === n.name); const ready = n.status === 'Ready'; return R(['Name:               ' + n.name, 'Roles:              worker', 'Labels:             ' + Object.keys(n.labels || {}).map(x => x + '=' + n.labels[x]).concat(['kubernetes.io/hostname=' + n.name]).join(', '), 'Taints:             ' + ((n.taints || []).length ? n.taints.join(', ') : '<none>') + (n.cordoned ? '\nUnschedulable:      true' : '\nUnschedulable:      false'), 'Conditions:', '  Type             Status   Reason', '  MemoryPressure   False    KubeletHasSufficientMemory', '  DiskPressure     False    KubeletHasNoDiskPressure', '  Ready            ' + (ready ? 'True    KubeletReady' : 'Unknown  NodeStatusUnknown   ' + (n.msg || 'Kubelet stopped posting node status.')), 'Non-terminated Pods:  (' + ps.length + ' in total)', '  Namespace    Name'].concat(ps.map(p => '  ' + pad(p.ns, 12) + ' ' + p.name)).join('\n')); }
  if (verb === 'drain') { const n = nodeOf(kind); if (!n) return nodeErr(kind); const ds = k.pods.filter(p => p.node === n.name && p.daemon); if (ds.length && !a.includes('--ignore-daemonsets')) return E('error: cannot delete DaemonSet-managed Pods (use --ignore-daemonsets to ignore): ' + ds.map(p => p.ns + '/' + p.name).join(', '), 1); n.cordoned = true; const out = ['node/' + n.name + ' cordoned']; const mv = k.pods.filter(p => p.node === n.name && !p.daemon); for (const p of mv) { const to = pickNode(n.name); if (!to) return E('error: не нашлось ноды, куда перенести ' + p.name + ' (в кластере нет свободных работоспособных нод)', 1); p.node = to; p.name = p.deploy + '-' + (p.name.split('-')[1] || 'x') + '-' + Math.random().toString(36).slice(2, 7); p.age = '1s'; out.push('evicting pod ' + p.ns + '/' + p.name); } out.push('node/' + n.name + ' drained'); w.flags.drained = (w.flags.drained || []).concat(n.name); return R(out.join('\n')); }
  if (verb === 'taint') { const n = nodeOf(a[2]); if (!n) return nodeErr(a[2]); const t = a[3]; n.taints = n.taints || []; if (/-$/.test(t)) n.taints = n.taints.filter(x => !x.startsWith(t.slice(0, -1))); else n.taints.push(t); PX.reconcile(w); return R('node/' + n.name + (/-$/.test(t) ? ' untainted' : ' tainted')); }
  if (verb === 'label' && /^(node|nodes)$/.test(kind)) { const n = nodeOf(name); if (!n) return nodeErr(name); n.labels = n.labels || {}; a.slice(3).filter(x => x.includes('=')).forEach(x => { const [kk, vv] = x.split('='); n.labels[kk] = vv; }); return R('node/' + name + ' labeled'); }
  if (verb === 'delete' && /^(node|nodes)$/.test(kind)) { const n = nodeOf(name); if (!n) return nodeErr(name); if (k.pods.some(p => p.node === n.name && !p.daemon)) { PX.lose(w, 'Вы удалили объект ноды, на которой ещё работали поды, без предварительного drain. Нагрузка потеряла место, часть сервисов недоступна.'); return R(''); } k.nodes.splice(k.nodes.indexOf(n), 1); return R('node "' + name + '" deleted'); }
  if (verb === 'delete' && /^(pods?|po)$/.test(kind)) { const p = k.pods.find(x => x.name === name && x.ns === ns); if (p && p.stuck) { const force = a.includes('--force') && (a.includes('--grace-period=0') || a.includes('--grace-period 0')); if (!force) { p.status = 'Terminating'; return R('pod "' + name + '" deleted\n(эмулятор: под завис в Terminating, потому что нода недоступна и не подтверждает удаление)'); } k.pods.splice(k.pods.indexOf(p), 1); PX.reconcile(w); return R('Warning: Immediate deletion does not wait for confirmation that the running resource has been terminated.\npod "' + name + '" force deleted'); } }
  if (verb === 'get' && /^(node|nodes)$/.test(kind)) return R('NAME      STATUS' + ' '.repeat(18) + 'ROLES    AGE   VERSION\n' + k.nodes.map(n => pad(n.name, 10) + pad(n.status + (n.cordoned ? ',SchedulingDisabled' : ''), 24) + 'worker   41d   v1.28.5').join('\n'));
  if (verb === 'get' && /^(endpoints|ep)$/.test(kind)) { return R('NAME   ENDPOINTS   AGE\n' + k.svcs.filter(s => s.ns === ns).map(s => { const pods = k.pods.filter(p => p.ns === ns && p.ready === '1/1' && p.status === 'Running' && Object.keys(s.selector || {}).every(x => (p.labels || {})[x] === s.selector[x])); return pad(s.name, 7) + pad(pods.length ? pods.map(p => '10.244.1.' + (p.name.length % 200 + 10) + ':' + s.port).join(',') : '<none>', 12) + '12d'; }).join('\n')); }
  if (verb === 'describe' && /^(svc|service)$/.test(kind)) { const s = k.svcs.find(x => x.name === name && x.ns === ns); if (!s) return E('Error from server (NotFound): services "' + name + '" not found'); const pods = k.pods.filter(p => p.ns === ns && p.status === 'Running' && Object.keys(s.selector || {}).every(x => (p.labels || {})[x] === s.selector[x])); return R('Name:         ' + s.name + '\nNamespace:    ' + ns + '\nSelector:     ' + Object.keys(s.selector || {}).map(x => x + '=' + s.selector[x]).join(',') + '\nType:         ClusterIP\nPort:         ' + s.port + '/TCP\nEndpoints:    ' + (pods.length ? pods.map(p => '10.244.1.5:' + s.port).join(',') : '<none>')); }
  if (verb === 'get' && /^(pods?|po)$/.test(kind) && (a.includes('--show-labels'))) { return R('NAME   READY   STATUS   LABELS\n' + k.pods.filter(p => p.ns === ns).map(p => pad(p.name, 24) + pad(p.ready, 8) + pad(p.status, 9) + Object.keys(p.labels || { app: p.deploy }).map(x => x + '=' + (p.labels || { app: p.deploy })[x]).join(',')).join('\n')); }
  if (verb === 'label') { const p = k.pods.find(x => x.name === name && x.ns === ns); if (!p) return E('Error from server (NotFound): pods "' + name + '" not found'); const kv = a.slice(3).filter(x => x.includes('=')); p.labels = Object.assign({ app: p.deploy }, p.labels); kv.forEach(x => { const [kk, vv] = x.split('='); if (p.labels[kk] !== undefined && vv !== p.labels[kk] && !a.includes('--overwrite')) return; p.labels[kk] = vv; }); return R('pod/' + name + ' labeled'); }
  if (verb === 'get' && kind === 'svc') return R(['NAME      TYPE        CLUSTER-IP     PORT(S)   AGE'].concat(k.svcs.filter(s => s.ns === ns).map(s => pad(s.name, 10) + pad('ClusterIP', 12) + pad(s.ip || '10.96.12.7', 15) + pad(s.port + '/TCP', 10) + '12d')).join('\n'));
  const r = kc(w, a0); PX.reconcile(w); return r;
};
C.k = C.kubectl;
const rec = PX.reconcile;
PX.reconcile = function (w) {
  rec(w); const k = w.k8s; if (!k) return;
  const ok = k.nodes.some(n => n.status === 'Ready' && !n.cordoned && !(n.taints && n.taints.length));
  k.pods.forEach(p => { if (p.needSched) { p.status = ok ? 'Running' : 'Pending'; p.ready = ok ? '1/1' : '0/1'; p.events = ok ? [] : ['Warning  FailedScheduling  2m  default-scheduler  0/3 nodes are available: 3 node(s) were unschedulable.']; p.restarts = 0; } });
};

/* ---------- patronictl / psql расширения ---------- */
C.patronictl = (w, a) => {
  const p = w.pg; if (!p) return E('Error: patroni not configured'); const mem = p.members;
  const row = m => '| ' + pad(m.name, 9) + ' | ' + pad(m.host, 9) + ' | ' + pad(m.role, 7) + ' | ' + pad(m.state, 7) + ' | 4  | ' + pad(m.lag === '' ? '' : m.lag, 9) + ' |';
  if (a.includes('list')) return R('+ Cluster: pg-main ----------+---------+---------+----+-----------+\n| Member    | Host      | Role    | State   | TL | Lag in MB |\n+-----------+-----------+---------+---------+----+-----------+\n' + mem.map(row).join('\n') + '\n+-----------+-----------+---------+---------+----+-----------+');
  if (a.includes('switchover') || a.includes('failover')) {
    if (!a.includes('--force')) return R('Are you sure you want to ' + (a.includes('failover') ? 'failover' : 'switchover') + ' cluster pg-main? [y/N]: (эмулятор: интерактивный ввод недоступен, добавь --force)');
    const lead = mem.find(m => m.role === 'Leader'); const ci = a.indexOf('--candidate'); const cand = ci >= 0 ? mem.find(m => m.name === a[ci + 1]) : mem.find(m => m.role === 'Replica' && m.state === 'running');
    if (!cand || cand === lead) return E('Error: No candidate found to ' + (a.includes('failover') ? 'failover' : 'switchover') + ' to');
    if (a.includes('switchover') && lead && lead.state !== 'running') return E('Error: Leader is not running, use failover');
    if (lead) { lead.role = 'Replica'; } cand.role = 'Leader'; p.switched = cand.name; p.op = a.includes('failover') ? 'failover' : 'switchover'; return R('Successfully ' + (a.includes('failover') ? 'failed over' : 'switched over') + ' to "' + cand.name + '"');
  }
  return E('Usage: patronictl [OPTIONS] COMMAND [ARGS]');
};
const pl = PX.psqlLine;
PX.psqlLine = function (w, line) {
  const p = w.pg, q = line.trim().replace(/;$/, ''), lq = q.toLowerCase();
  const tm = /pg_terminate_backend\(pid\)\s+from\s+pg_stat_activity(?:\s+where\s+(.*))?$/.exec(lq);
  if (tm) { const cond = tm[1] || ''; const wantIdle = /state\s*=\s*'idle'/.test(cond), wantIdleTx = /state\s*=\s*'idle in transaction'/.test(cond); const old = (cond.match(/interval\s+'(\d+)\s*minutes?'/) || [])[1];
    if (!wantIdle && !wantIdleTx) { PX.lose(w, 'Вы оборвали и активные запросы приложения. Пользователи увидели ошибки на оплате, часть заказов потеряна.'); return ''; }
    const kill = p.sessions.filter(s => (wantIdleTx ? s.state === 'idle in transaction' : s.state === 'idle')); kill.forEach(s => p.sessions.splice(p.sessions.indexOf(s), 1)); p.terminated = (p.terminated || []).concat(kill.map(s => s.pid)); p.killedIdle = true;
    return ' pg_terminate_backend\n----------------------\n' + kill.slice(0, 5).map(() => ' t').join('\n') + (kill.length > 5 ? '\n(' + kill.length + ' rows)' : '\n(' + kill.length + ' rows)'); }
  if (/^select\s+count\(\*\)\s+from\s+pg_stat_activity/.test(lq)) { const m = /state\s*=\s*'([^']+)'/.exec(lq); const n = p.sessions.filter(s => !m || s.state === m[1]).length; return ' count\n-------\n ' + n + '\n(1 row)'; }
  if (/^show\s+max_connections/.test(lq)) return ' max_connections\n-----------------\n ' + (p.maxConn || 100) + '\n(1 row)';
  if (/^alter\s+system\s+set\s+max_connections/.test(lq)) { p.maxConnSet = true; return 'ALTER SYSTEM\n(нужен перезапуск, чтобы применилось)'; }
  if (/^select\s+pg_reload_conf/.test(lq)) return ' pg_reload_conf\n----------------\n t\n(1 row)';
  if (/^select\s+pg_is_in_recovery/.test(lq)) return ' pg_is_in_recovery\n-------------------\n f\n(1 row)';
  return pl(w, line);
};
C.pg_restore = (w, a) => {
  if (!w.pg) return E('pg_restore: error: connection to server failed'); const { f, pos } = pa(a, 'dUd'); const file = pos[pos.length - 1]; const n = w.fs[resolve(w, file || '')]; if (!n || !n.pgdump) return E('pg_restore: error: could not open input file "' + file + '": No such file or directory', 1);
  if (a.includes('--clean') || a.includes('-c')) { PX.lose(w, 'Вы запустили pg_restore --clean поверх живой базы. Все данные, появившиеся после бэкапа (заказы за сутки), безвозвратно перезаписаны.'); return R(''); }
  for (const t in n.pgdump) if (!w.pg.tables[t]) { w.pg.tables[t] = Object.assign({}, n.pgdump[t]); w.pg.restored = (w.pg.restored || []).concat(t); }
  return R('');
};
PX.unsupported.delete('pg_restore');

/* inodes, du --inodes, touch */
PX.inodePct = (w, m) => { m = m || '/'; const mm = w.mounts[m]; const tot = mm.inodes || 1310720; let used = (mm.inodesUsed !== undefined ? mm.inodesUsed : Math.round(tot * 0.07)); for (const k in w.fs) if (w.fs[k].t === 'f' && PX.mountOf(w, k) === m) used += (w.fs[k].n || 0); return Math.round(used / tot * 100); };
const du0 = C.du;
C.du = (w, a) => { if (!a.includes('--inodes')) return du0(w, a); const { f, L, pos } = pa(a.filter(x => x !== '--inodes'), 'd'); const dep = f.d !== undefined ? +f.d : 1; const p = resolve(w, pos[0] || '.'); const out = []; const cnt = q => PX.under(w, q).reduce((s, k) => s + (w.fs[k].t === 'f' ? (w.fs[k].n || 1) : 1), 0); PX.children(w, p).filter(k => w.fs[k].t === 'd').forEach(k => out.push(cnt(k) + '\t' + k)); out.push(cnt(p) + '\t' + p); return R(out.join('\n')); };
const touch0 = C.touch; C.touch = (w, a) => PX.inodePct(w, PX.mountOf(w, resolve(w, a[0] || '/'))) >= 100 ? E("touch: cannot touch '" + a[0] + "': No space left on device") : touch0(w, a);
/* git: служебное для миссий */
PX.gitReach = (w, id) => Object.values(w.git.branches).some(b => anc(w.git, b).has(id));
PX.gitAnc = (w, id) => anc(w.git, id);
PX.gitSnap = (w, id) => snap(w.git, id);
})(typeof window !== 'undefined' ? window : globalThis);
