(function () {
'use strict';
const $ = id => document.getElementById(id);
const KEY = 'px-progress-v1';
let prog = {}; try { prog = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(prog)); } catch (e) {} };
let cur = null, w = null, hintN = 0, histPos = 0, exam = null, timer = null, over = false;
const M = PX.missions;
const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

function renderList() {
  const tracks = [...new Set(M.map(m => m.track))]; let h = '';
  tracks.forEach(t => {
    h += '<h4>' + esc(t) + '</h4>';
    M.filter(m => m.track === t).forEach(m => {
      const st = prog[m.id] && prog[m.id].done ? '✅' : '▫️';
      h += '<button class="item' + (cur && cur.id === m.id ? ' active' : '') + '" data-id="' + m.id + '"><span class="st">' + st + '</span><span>' + esc(m.title) + '</span><span class="lv">ур. ' + m.level + '</span></button>';
    });
  });
  $('list').innerHTML = h;
  const done = M.filter(m => prog[m.id] && prog[m.id].done).length;
  $('score').textContent = 'Пройдено: ' + done + ' / ' + M.length;
}
function print(text, cls) { const t = $('term'); const d = document.createElement('div'); if (cls) d.className = cls; d.textContent = text; t.appendChild(d); t.scrollTop = t.scrollHeight; }
function setPrompt() { $('prompt').textContent = PX.prompt(w); }
function open(id) {
  stopLive();
  cur = M.byId(id); w = PX.startMission(cur); hintN = 0; over = false;
  $('intro').classList.add('hidden'); $('mission').classList.remove('hidden');
  $('m-title').textContent = cur.title; $('m-meta').textContent = cur.track + ' · уровень ' + cur.level;
  $('m-server').textContent = cur.server || ''; $('m-server').classList.toggle('hidden', !cur.server);
  $('m-story').textContent = cur.story; $('m-goal').textContent = cur.goal;
  $('right').classList.remove('hidden'); $('book').classList.toggle('hidden', !!exam); if (!exam) showDoc(cur.theory.key);
  $('m-hints').innerHTML = ''; $('term').innerHTML = '';
  print('Подключено к ' + w.host + '. Введи help для списка команд.', 'p'); setPrompt();
  refresh(); renderList(); $('cmd').focus();
}
function refresh() {
  const r = PX.checkMission(cur, w);
  $('m-steps').innerHTML = cur.steps.map((s, i) => '<li class="' + (r.steps[i] ? 'done' : '') + '">' + esc(s.text) + '</li>').join('');
  const hb = $('btn-hint'); hb.textContent = 'Подсказка (' + hintN + '/' + cur.hints.length + ')'; hb.disabled = !!exam || hintN >= cur.hints.length; $('btn-restart').classList.toggle('hidden', false); hb.classList.toggle('hidden', !!exam);
  return r;
}
function modal(cls, html) { $('modal').className = 'modal ' + cls; $('modal').innerHTML = html; $('overlay').classList.remove('hidden'); over = true; }
function closeModal() { $('overlay').classList.add('hidden'); over = false; $('cmd').focus(); }
function finish(won, msg) {
  if (exam) {
    exam.results.push({ id: cur.id, title: cur.title, won, hints: 0 });
    modal(won ? 'win' : 'lose', '<h2>' + (won ? '✅ Миссия выполнена' : '💥 Миссия провалена') + '</h2><p>' + esc(msg || '') + '</p><button class="btn" id="m-next">Дальше</button>');
    $('m-next').onclick = () => { closeModal(); nextExam(); };
    return;
  }
  if (won) {
    prog[cur.id] = { done: true, hints: hintN }; save(); renderList();
    const nxt = M[M.indexOf(cur) + 1];
    modal('win', '<h2>✅ Инцидент закрыт</h2><p>' + esc(cur.title) + ': выполнено. Подсказок использовано: ' + hintN + '.</p><p class="muted">Закрепи теорию по ссылке в миссии.</p><button class="btn" id="m-close">Остаться</button> ' + (nxt ? '<button class="btn" id="m-next">Следующая миссия</button>' : ''));
    $('m-close').onclick = closeModal; if (nxt) $('m-next').onclick = () => { closeModal(); open(nxt.id); };
  } else {
    modal('lose', '<h2>💥 Вы проиграли</h2><p>' + esc(msg) + '</p><p class="muted">Миссия начнётся заново. На настоящем проде так просто не откатишь, поэтому всегда проверяй команду перед Enter.</p><button class="btn" id="m-again">Попробовать снова</button>');
    $('m-again').onclick = () => { closeModal(); open(cur.id); };
  }
}
let live = null;
function stopLive() { if (live) { clearInterval(live.t); live.note.textContent = '(top завершён)'; live = null; $('cmd').disabled = false; $('cmd').focus(); } }
function startLive(line) {
  print(PX.prompt(w) + line, 'c'); PX.runLine(w, line);
  const box = document.createElement('div'); box.className = 'live'; $('term').appendChild(box);
  const note = document.createElement('div'); note.className = 'p'; note.textContent = 'q или Ctrl+C: выйти'; $('term').appendChild(note);
  const draw = () => { box.textContent = PX.cmds.top(w, []).o; $('term').scrollTop = $('term').scrollHeight; };
  draw(); live = { t: setInterval(draw, 1500), note }; $('cmd').disabled = true; $('term').focus();
  const c = refresh(); if (c.won) setTimeout(() => { stopLive(); finish(true); }, 250);
}
function submit(line) {
  if (/^\s*(sudo\s+)?(top|htop)\s*$/.test(line)) { startLive(line); return; }
  print(PX.prompt(w) + line, 'c');
  const r = PX.runLine(w, line);
  if (r.out === '\u0000clear') $('term').innerHTML = ''; else if (r.out) print(r.out.replace('\u0000clear', ''), /^(bash:|эмулятор:|.*: command not found)/.test(r.out) ? 'e' : '');
  setPrompt();
  if (w.lost) { finish(false, w.lost); return; }
  const c = refresh();
  if (c.won) {
    c.steps.forEach(() => 0);
    setTimeout(() => finish(true), 250);
  }
}
/* экзамен */
function startExam() {
  const n = Math.min(5, M.length); const ids = M.map(m => m.id).sort(() => Math.random() - 0.5).slice(0, n);
  exam = { ids, i: -1, results: [], left: 30 * 60 };
  $('exambar').classList.remove('hidden'); document.body.classList.add('exam');
  clearInterval(timer); timer = setInterval(() => { exam.left--; drawBar(); if (exam.left <= 0) endExam(true); }, 1000);
  nextExam();
}
function drawBar() { if (!exam) return; const m = Math.floor(exam.left / 60), s = exam.left % 60; $('exambar').innerHTML = '<b>ЭКЗАМЕН</b><span>Задание ' + Math.min(exam.i + 1, exam.ids.length) + ' из ' + exam.ids.length + '</span><span>⏱ ' + m + ':' + String(s).padStart(2, '0') + '</span><span class="muted">подсказок и теории нет</span><button class="btn ghost" id="ex-skip">Пропустить</button><button class="btn ghost" id="ex-end">Завершить</button>'; $('ex-skip').onclick = () => { exam.results.push({ id: cur.id, title: cur.title, won: false }); nextExam(); }; $('ex-end').onclick = () => endExam(false); }
function nextExam() { exam.i++; if (exam.i >= exam.ids.length) return endExam(false); open(exam.ids[exam.i]); drawBar(); }
function endExam(timeout) {
  clearInterval(timer); const r = exam.results; const rest = exam.ids.slice(exam.i + (timeout ? 0 : 0)).filter(id => !r.find(x => x.id === id));
  const total = exam.ids.length, ok = r.filter(x => x.won).length;
  modal(ok === total ? 'win' : 'lose', '<h2>Итоги экзамена' + (timeout ? ' (время вышло)' : '') + '</h2><p>Результат: <b>' + ok + ' из ' + total + '</b></p><ul>' + exam.ids.map(id => { const x = r.find(y => y.id === id); return '<li>' + (x && x.won ? '✅' : '❌') + ' ' + esc(M.byId(id).title) + '</li>'; }).join('') + '</ul><button class="btn" id="ex-close">Закрыть</button>');
  exam = null; document.body.classList.remove('exam'); $('exambar').classList.add('hidden'); $('ex-close').onclick = () => { closeModal(); renderList(); $('mission').classList.add('hidden'); $('right').classList.add('hidden'); $('intro').classList.remove('hidden'); };
}


/* учебник: мини-рендер markdown */
function inl(s) {
  s = esc(s);
  s = s.replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>');
  s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (m, t, u) => /^https?:/.test(u) ? '<a href="' + u + '" target="_blank" rel="noopener">' + t + '</a>' : t);
  return s;
}
function md(src) {
  const L = src.replace(/\r/g, '').split('\n'); let h = '', i = 0, hid = 0;
  while (i < L.length) {
    const l = L[i];
    if (/^```/.test(l)) { let b = []; i++; while (i < L.length && !/^```/.test(L[i])) b.push(L[i++]); i++; h += '<pre><code>' + esc(b.join('\n')) + '</code></pre>'; continue; }
    const m = /^(#{1,4})\s+(.*)$/.exec(l); if (m) { h += '<h' + m[1].length + ' id="bh' + (hid++) + '">' + inl(m[2]) + '</h' + m[1].length + '>'; i++; continue; }
    if (/^\|/.test(l) && /^\|?[\s:|-]+\|?\s*$/.test(L[i + 1] || '')) {
      const row = x => x.replace(/^\||\|$/g, '').split('|').map(c => c.trim()); let t = '<table><tr>' + row(l).map(c => '<th>' + inl(c) + '</th>').join('') + '</tr>'; i += 2;
      while (i < L.length && /^\|/.test(L[i])) { t += '<tr>' + row(L[i]).map(c => '<td>' + inl(c) + '</td>').join('') + '</tr>'; i++; } h += t + '</table>'; continue;
    }
    if (/^\s*([-*]|\d+\.)\s+/.test(l)) { const ord = /^\s*\d+\./.test(l); let t = ord ? '<ol>' : '<ul>'; while (i < L.length && /^\s*([-*]|\d+\.)\s+/.test(L[i])) { t += '<li>' + inl(L[i].replace(/^\s*([-*]|\d+\.)\s+/, '')) + '</li>'; i++; } h += t + (ord ? '</ol>' : '</ul>'); continue; }
    if (/^>\s?/.test(l)) { h += '<blockquote>' + inl(l.replace(/^>\s?/, '')) + '</blockquote>'; i++; continue; }
    if (!l.trim()) { i++; continue; }
    let p = []; while (i < L.length && L[i].trim() && !/^(#{1,4}\s|```|\||\s*([-*]|\d+\.)\s|>)/.test(L[i])) p.push(L[i++]); h += '<p>' + inl(p.join(' ')) + '</p>';
  }
  return h;
}
function showDoc(key) {
  const T = window.PX_THEORY || {}; const sel = $('book-doc');
  if (!sel.options.length) Object.keys(T).forEach(k => { const o = document.createElement('option'); o.value = k; o.textContent = T[k].title; sel.appendChild(o); });
  if (!T[key]) return; sel.value = key; $('book-body').innerHTML = md(T[key].md); $('book-body').scrollTop = 0;
  const toc = $('book-toc'); toc.innerHTML = '<option value="">Оглавление…</option>';
  $('book-body').querySelectorAll('h1,h2,h3').forEach(hh => { const o = document.createElement('option'); o.value = hh.id; o.textContent = (hh.tagName === 'H3' ? '   ' : '') + hh.textContent.slice(0, 60); toc.appendChild(o); });
}
$('book-doc').onchange = e => showDoc(e.target.value);
$('book-toc').onchange = e => { const t = document.getElementById(e.target.value); if (t) $('book-body').scrollTop = t.offsetTop - $('book-body').offsetTop - 6; e.target.value = ''; };

$('list').addEventListener('click', e => { const b = e.target.closest('.item'); if (b && !exam) open(b.dataset.id); });
$('btn-exam').onclick = () => { if (!exam && confirm('Начать экзамен: 5 случайных миссий, 30 минут, без подсказок?')) startExam(); };
$('btn-reset').onclick = () => { if (confirm('Сбросить весь прогресс?')) { prog = {}; save(); renderList(); } };
$('btn-restart').onclick = () => { if (cur && !exam) open(cur.id); };
$('btn-hint').onclick = () => { if (exam || hintN >= cur.hints.length) return; const d = document.createElement('div'); d.className = 'hint'; d.textContent = (hintN + 1) + '. ' + cur.hints[hintN]; $('m-hints').appendChild(d); hintN++; refresh(); };
$('cmd').addEventListener('keydown', e => {
  if (over) return;
  if (e.key === 'Enter') { const v = $('cmd').value; $('cmd').value = ''; histPos = 0; if (v.trim()) submit(v); else print(PX.prompt(w), 'c'); }
  else if (e.key === 'ArrowUp') { const h = w.history; if (histPos < h.length) { histPos++; $('cmd').value = h[h.length - histPos]; } e.preventDefault(); }
  else if (e.key === 'ArrowDown') { const h = w.history; if (histPos > 1) { histPos--; $('cmd').value = h[h.length - histPos]; } else { histPos = 0; $('cmd').value = ''; } e.preventDefault(); }
  else if (e.key === 'Tab') { e.preventDefault(); const v = $('cmd').value; if (v && !/\s/.test(v)) { const m = Object.keys(PX.cmds).filter(k => k.startsWith(v)); if (m.length === 1) $('cmd').value = m[0] + ' '; } }
  else if (e.key === 'l' && e.ctrlKey) { e.preventDefault(); $('term').innerHTML = ''; }
});
$('term').addEventListener('click', () => { if (!live) $('cmd').focus(); });
document.addEventListener('keydown', e => { if (live && (e.key === 'q' || (e.key === 'c' && e.ctrlKey))) { e.preventDefault(); stopLive(); } });
renderList();
window.__px = { open };
})();
