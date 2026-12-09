const path = require('path'); require('./px-core.js'); require('./px-sys.js'); require('./px-kube.js'); require('./px-more.js'); require('./missions.js'); require('./missions2.js');
let bad = 0;
for (const m of PX.missions) {
  const w = PX.startMission(m);
  if (PX.checkMission(m, w).won) { console.log('FAIL (выиграна до старта)', m.id); bad++; continue; }
  let cmds = m.solution;
  if (m.fix) cmds = cmds.slice(0, -1).concat(m.fix(w));
  if (m.dyn) cmds = m.dyn(cmds, w);
  for (const c of cmds) { const r = PX.runLine(w, c); if (r.lost) { console.log('FAIL lost on', c, w.lost); bad++; break; } }
  const r = PX.checkMission(m, w);
  const ok = r.won && r.steps.every(Boolean);
  console.log(ok ? 'ok  ' : 'FAIL', m.id, ok ? '' : JSON.stringify(r) + ' ' + (w.lost || ''));
  if (!ok) bad++;
  for (const c of m.lose || []) { const w2 = PX.startMission(m); PX.runLine(w2, c); if (!w2.lost) { console.log('FAIL lose not triggered', m.id, c); bad++; } }
}
process.exit(bad ? 1 : 0);
