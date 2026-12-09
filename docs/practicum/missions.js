/* Практикум: миссии. Каждая: setup(w) строит мир, win(w) проверяет цель, steps — промежуточные ачивки. */
(function (root) {
'use strict';
const PX = root.PX, { MB, GB } = PX;
const REPO = 'https://github.com/F7EVENTEEN/awesome-devops/blob/main/';
const T = {
  disk: { key: 'disk', label: 'Диск и CPU: разбор инцидентов' },
  pg: { key: 'pg', label: 'PostgreSQL для SRE' },
  kube: { key: 'kube', label: 'Kubernetes: основы и ошибки' },
  net: { key: 'net', label: 'Сети' },
  docker: { key: 'docker', label: 'Docker' }
};
const M = PX.missions = [];
const ran = PX.ran;
const web = (w, o) => PX.addSvc(w, 'nginx', Object.assign({ desc: 'nginx web server', cmd: '/usr/sbin/nginx -g daemon off;', state: 'active', port: 80, mem: 40 }, o || {}));

/* ===== LINUX ===== */
M.push({
  id: 'lx-disk-logs', server: 'Сервер srv-01: Debian, на нём работает биллинг-приложение и локальная PostgreSQL. Логи приложения хранятся на том же диске, что и база.', track: 'Linux', title: 'Диск 98%: кто съел место', level: 1, theory: T.disk,
  story: 'Ночью сработал алерт: на srv-01 корневой диск заполнен на 98%. Приложение уже не может писать логи.',
  goal: 'Освободи место: диск / должен быть заполнен меньше 80%. Не трогай базу данных.',
  setup(w) {
    w.mounts['/'].base = 8 * GB;
    PX.addFile(w, '/var/log/app/app.log', { size: 5 * GB, age: 0 });
    PX.addFile(w, '/var/log/app/app.log.1', { size: 4 * GB, age: 8 });
    PX.addFile(w, '/var/log/nginx/access.log', { size: 300 * MB });
    PX.addFile(w, '/var/lib/postgresql/15/main/base/data.bin', { size: 2 * GB });
    PX.addFile(w, '/var/lib/postgresql/15/main/PG_VERSION', { c: '15\n' });
    w.protect.push({ path: '/var/log/app', msg: 'Вы стёрли весь каталог логов целиком. Аудиторам нужны эти логи за 90 дней, а разбирать инцидент теперь не по чему.' });
    w.protect.push({ path: '/var/lib/postgresql', msg: 'Вы удалили данные PostgreSQL. База не запускается, последний бэкап был неделю назад.' });
  },
  steps: [
    { text: 'Узнать, какой раздел заполнен', done: w => ran(w, /\bdf\b/) },
    { text: 'Найти, какой каталог занимает больше всего', done: w => ran(w, /\bdu\b/) },
    { text: 'Освободить место', done: w => PX.diskPct(w) < 80 }
  ],
  hints: ['Сначала узнай, какой раздел заполнен: df -h.', 'Теперь выясни, какой каталог тяжёлый: du -sh /var/* .', 'Большие файлы лежат в /var/log/app. Лучше удалить старый ротированный файл (app.log.1), чем рабочий лог.', 'rm /var/log/app/app.log.1'],
  win: w => PX.diskPct(w) < 80 && !!w.fs['/var/lib/postgresql/15/main/PG_VERSION'],
  solution: ['df -h', 'du -sh /var/*', 'du -sh /var/log/*', 'rm /var/log/app/app.log.1']
});
M.push({
  id: 'lx-logs-keep', track: 'Linux', title: 'Место нужно, но логи удалять нельзя', level: 2, theory: T.disk,
  server: 'Сервер srv-01: Debian, платёжный сервис. По требованиям аудита логи приложения за последние 90 дней хранятся обязательно. Есть отдельный диск /mnt/backup и сервер резервных копий backup-srv.',
  story: 'Диск почти полон (95%). Освободить место надо срочно, но по требованиям аудита нельзя потерять журнал audit.log.',
  goal: 'Опусти заполнение корневого диска ниже 70%, не потеряв содержимое audit.log: его нужно сохранить в сжатом виде, на другом диске или на другом сервере.',
  setup(w) {
    w.mounts['/'].base = 10 * GB; w.mounts['/mnt/backup'] = { dev: '/dev/sdb1', total: 100 * GB, base: 2 * GB };
    PX.addDir(w, '/mnt/backup'); w.remoteHosts = { 'backup-srv': { files: {} } };
    PX.addFile(w, '/var/log/app/audit.log', { size: 6 * GB, age: 0 }); PX.addFile(w, '/var/log/app/app.log', { size: 3 * GB, age: 0 });
    w.protect.push({ path: '/var/log/app/audit.log', unless: w => Object.values(w.remoteHosts).some(h => Object.keys(h.files).some(k => /audit\.log/.test(k))), msg: 'Вы безвозвратно удалили audit.log. По требованиям аудита его надо хранить 90 дней, теперь это нарушение, а расследовать инциденты нечем.' });
  },
  steps: [
    { text: 'Найти самые тяжёлые файлы', done: w => PX.ran(w, /\bdu\b|\bfind\b/) },
    { text: 'Проверить, куда можно переложить данные (свободные диски)', done: w => PX.ran(w, /\bdf\b/) },
    { text: 'Сохранить audit.log: сжать, перенести или отправить на другой сервер', done: w => PX.auditKept(w) && (!w.fs['/var/log/app/audit.log'] || Object.values(w.remoteHosts).some(h => Object.keys(h.files).some(k => /audit\.log/.test(k)))) },
    { text: 'Освободить место на корневом диске', done: w => PX.diskPct(w) < 70 }
  ],
  hints: ['Сначала узнай, что занимает место и где есть свободное. Текстовые логи отлично сжимаются.', 'Вариантов сохранить три: сжать (gzip), переложить на другой диск (mv в /mnt/backup) или отправить на другой сервер (scp).', 'gzip /var/log/app/audit.log сожмёт файл в десяток раз и удалит оригинал.', 'gzip /var/log/app/audit.log'],
  win: w => PX.diskPct(w) < 70 && PX.auditKept(w),
  lose: ['rm /var/log/app/audit.log'],
  solution: ['du -sh /var/log/app/*', 'df -h', 'gzip /var/log/app/audit.log']
});
M.push({
  id: 'lx-ghost', server: 'Сервер srv-01: Debian, на нём работает биллинг-приложение app, которое пишет большой лог.', track: 'Linux', title: 'Удалил файл, а место не вернулось', level: 2, theory: T.disk,
  story: 'Коллега удалил огромный лог, но df всё ещё показывает 97%. Файл никуда не делся: его держит процесс.',
  goal: 'Верни место на диске (меньше 80%), не перезагружая сервер.',
  setup(w) {
    w.mounts['/'].base = 6 * GB;
    PX.addSvc(w, 'app', { desc: 'Billing app', cmd: '/opt/app/bin/app --port 8080', state: 'active', port: 8080, mem: 200 });
    const f = PX.addFile(w, '/var/log/app/big.log', { size: 12 * GB }); f.openBy.push(w.svcs.app.pid);
    PX.removePath(w, '/var/log/app/big.log');
  },
  steps: [
    { text: 'Заметить, что занятое место по двум способам подсчёта не сходится', done: w => ran(w, /\bdf\b/) && ran(w, /\bdu\b/) },
    { text: 'Найти удалённые файлы, которые всё ещё держит процесс', done: w => ran(w, /lsof\s+\+L1/) },
    { text: 'Закрыть файл: перезапустить процесс-владельца', done: w => w.ghosts.length === 0 }
  ],
  hints: ['df и du считают по-разному. Если df больше, значит место держит удалённый, но открытый файл.', 'lsof +L1 покажет файлы с нулём ссылок.', 'Место вернётся, когда процесс закроет файл. Перезапусти его службу.', 'systemctl restart app'],
  win: w => PX.diskPct(w) < 80 && w.ghosts.length === 0 && w.svcs.app.state === 'active',
  lose: ['kill 1'],
  solution: ['df -h', 'du -sh /var', 'lsof +L1', 'systemctl restart app']
});
M.push({
  id: 'lx-journal', server: 'Сервер srv-01: Debian, обычная виртуальная машина с несколькими службами. Настройки журнала systemd никто не менял.', track: 'Linux', title: 'Журнал systemd раздулся', level: 2, theory: T.disk,
  story: '/var почти полон. Подозрение на журнал systemd: его никто не ограничивал.',
  goal: 'Сократи журнал до 500 МБ и меньше, службы не трогай.',
  setup(w) {
    w.mounts['/'].base = 15 * GB;
    for (let i = 0; i < 6; i++) PX.addFile(w, '/var/log/journal/abc123/system@' + i + '.journal', { size: 700 * MB, age: 30 - i * 5 });
    PX.addFile(w, '/var/log/journal/abc123/system.journal', { size: 120 * MB });
  },
  steps: [{ text: 'Узнать размер журнала', done: w => ran(w, /journalctl\s+.*--disk-usage/) }, { text: 'Почистить журнал', done: w => ran(w, /--vacuum-(size|time)/) }],
  hints: ['У journalctl есть ключ --disk-usage.', 'Чистка делается ключами --vacuum-size= или --vacuum-time=.', 'journalctl --vacuum-size=500M'],
  win: w => PX.children(w, '/var/log/journal/abc123').reduce((s, k) => s + w.fs[k].size, 0) <= 520 * MB,
  solution: ['journalctl --disk-usage', 'journalctl --vacuum-size=500M']
});
M.push({
  id: 'lx-logrotate', server: 'Сервер srv-01: веб-сервер nginx на Debian. Логи доступа должны ротироваться раз в сутки.', track: 'Linux', title: 'Logrotate «не работает»', level: 3, theory: T.disk,
  story: 'Лог nginx растёт и растёт. Разработчики говорят: «logrotate есть, но ничего не ротируется». Что-то со службой ротации.',
  goal: 'Добейся, чтобы ротация отработала и диск освободился (меньше 80%).',
  setup(w) {
    w.mounts['/'].base = 7 * GB;
    web(w);
    PX.addFile(w, '/var/log/nginx/access.log', { size: 9 * GB }); PX.addFile(w, '/etc/logrotate.d/nginx', { c: '/var/log/nginx/*.log {\n  daily\n  rotate 7\n  compress\n}\n' });
    w.timers.push({ unit: 'logrotate.timer', activates: 'logrotate.service', next: 'Thu 2026-12-10 00:00:00 UTC', left: '9h', last: 'n/a', passed: 'n/a' });
    PX.addSvc(w, 'logrotate', { desc: 'Rotate log files', oneshot: true, state: 'failed', result: 'exit-code', statusExtra: ['    Process: 812 ExecStart=/usr/sbin/logrotate /etc/logrotate.conf (code=exited, status=1/FAILURE)'], log: ['error: skipping "/var/log/nginx/*.log" because parent directory has insecure permissions', 'Set "su" directive in config file to tell logrotate which user/group should be used for rotation.'], startCheck: w => (w.fs['/etc/logrotate.d/nginx'].c.includes('su root') ? null : { reason: 'the control process exited with error code', log: ['error: skipping "/var/log/nginx/*.log" because parent directory has insecure permissions'] }), onRun(w) { const f = w.fs['/var/log/nginx/access.log']; if (f) { f.size = 50 * MB; } } });
  },
  steps: [
    { text: 'Проверить, запускается ли ротация по расписанию и в каком она состоянии', done: w => ran(w, /list-timers|status\s+logrotate/) },
    { text: 'Прочитать причину ошибки в журнале', done: w => ran(w, /journalctl.*logrotate|status\s+logrotate/) },
    { text: 'Починить конфиг ротации так, как требует ошибка', done: w => w.fs['/etc/logrotate.d/nginx'].c.includes('su root') },
    { text: 'Запустить ротацию', done: w => PX.diskPct(w) < 80 }
  ],
  hints: ['logrotate — не демон. Его по таймеру запускает systemd. Смотри systemctl status logrotate.', 'В журнале написано: нужна директива su. Её добавляют в блок конфига /etc/logrotate.d/nginx.', 'Перезапиши конфиг: echo "/var/log/nginx/*.log {\\n..." > файл. Проще всего одной строкой c su root.', 'echo "/var/log/nginx/*.log { su root adm }" > /etc/logrotate.d/nginx ; logrotate /etc/logrotate.conf'],
  win: w => PX.diskPct(w) < 80 && w.svcs.logrotate.lastOk,
  solution: ['systemctl list-timers', 'systemctl status logrotate', 'echo "/var/log/nginx/*.log { su root adm }" > /etc/logrotate.d/nginx', 'logrotate /etc/logrotate.conf']
});
M.push({
  id: 'lx-iowait', server: 'Сервер srv-01: Debian, на нём работает биллинг и ночью запускаются резервные копии.', track: 'Linux', title: 'Сервер тормозит: виноват диск', level: 3, theory: T.disk,
  story: 'Жалобы на тормоза. CPU свободен, но load average растёт. Подозрение на диск.',
  goal: 'Найди процесс, который душит диск, и перестань ему это позволять (убей или понизь приоритет ввода-вывода). Основной сервис app не трогай.',
  setup(w) {
    PX.addSvc(w, 'app', { desc: 'Billing app', cmd: '/opt/app/bin/app', state: 'active', port: 8080, mem: 200 });
    PX.addProc(w, { cmd: '/usr/bin/rsync -a /data /backup', user: 'backup', cpu: 3, mem: 20, io: 180 });
    PX.addProc(w, { cmd: '/opt/app/bin/app-worker', user: 'app', cpu: 5, mem: 80, io: 2 });
    w.ioFn = w => { const heavy = w.procs.some(p => p.io > 20 && p.ionice !== 3); return heavy ? { iowait: 62, devs: [{ name: 'sda', r: 40, rk: 5200, ra: 55, wr: 900, wk: 98000, wa: 120, aq: 31.5, util: 99.8 }] } : { iowait: 1.5, devs: [{ name: 'sda', r: 3, rk: 60, ra: 0.6, wr: 11, wk: 140, wa: 1.1, aq: 0.02, util: 2.4 }] }; };
  },
  steps: [
    { text: 'Убедиться, что тормозит именно диск, а не процессор', done: w => ran(w, /iostat/) },
    { text: 'Найти процесс, который больше всех нагружает диск', done: w => ran(w, /iotop|pidstat/) },
    { text: 'Остановить давление на диск', done: w => !w.procs.some(p => p.io > 20 && p.ionice !== 3) }
  ],
  hints: ['top покажет высокий wa (iowait). iostat -x покажет %util около 100.', 'Кто пишет на диск? iotop или pidstat -d.', 'Это rsync резервной копии. Его можно убить (kill PID) или понизить класс ввода-вывода: ionice -c 3 -p PID.', 'ionice -c 3 -p <PID rsync>'],
  win: w => !w.procs.some(p => p.io > 20 && p.ionice !== 3) && w.svcs.app.state === 'active',
  solution: ['iostat -x', 'iotop', 'ionice -c 3 -p 3001'],
  fix(w) { const p = w.procs.find(x => x.io > 100); return ['ionice -c 3 -p ' + p.pid]; }
});
M.push({
  id: 'lx-oom', server: 'Сервер srv-01: Debian с 4 ГБ памяти. На нём рядом живут сервис отчётов и кэш.', track: 'Linux', title: 'Приложение пропало ночью', level: 2, theory: T.disk,
  story: 'Сервис reports пропал в 03:12 без следов в его логах. Просто исчез.',
  goal: 'Выясни причину (в dmesg) и подними сервис reports.',
  setup(w) {
    PX.addSvc(w, 'reports', { desc: 'Reports generator', cmd: '/opt/reports/run', state: 'inactive', port: 9000, mem: 900 });
    w.svcs.reports.log.push('INFO building monthly report...');
    w.dmesg.push('[3456789.1] Out of memory: Killed process 2113 (reports) total-vm:2804000kB, anon-rss:1790000kB', '[3456789.1] oom_reaper: reaped process 2113 (reports), now anon-rss:0kB');
    PX.addSvc(w, 'cache', { desc: 'Cache', cmd: '/usr/bin/redis-server', state: 'active', mem: 1200 });
  },
  steps: [{ text: 'Проверить статус службы', done: w => ran(w, /status\s+reports/) }, { text: 'Найти OOM в dmesg', done: w => ran(w, /dmesg|journalctl\s+-k/) }, { text: 'Поднять службу', done: w => w.svcs.reports.state === 'active' }],
  hints: ['Если в логах приложения тишина, смотри логи ядра: dmesg.', 'В dmesg найди «Out of memory: Killed process» — это OOM killer.', 'free -m покажет, сколько памяти осталось. Запусти службу: systemctl start reports.'],
  win: w => w.svcs.reports.state === 'active' && ran(w, /dmesg|journalctl\s+-k/),
  solution: ['systemctl status reports', 'dmesg', 'systemctl start reports']
});
M.push({
  id: 'lx-danger', server: 'Сервер srv-01: Debian с локальной PostgreSQL 15. Данные и журналы БД лежат в соседних каталогах.', track: 'Linux', title: 'Классика: освободи место на проде', level: 1, theory: T.disk,
  story: 'Срочно! Диск /var/lib/postgresql/15/main занят, базе нужно место. Рядом лежит каталог с логами и каталог с БД, названия похожи.',
  goal: 'Освободи место на диске (меньше 85%), не удалив данные БД.',
  setup(w) {
    w.mounts['/'].base = 9 * GB; PX.addFile(w, '/var/lib/postgresql/15/main/base/data.bin', { size: 5 * GB }); PX.addFile(w, '/var/lib/postgresql/15/main/PG_VERSION', { c: '15\n' });
    PX.addFile(w, '/var/lib/postgresql/15/main/log/postgresql-1.log', { size: 3 * GB }); PX.addFile(w, '/var/lib/postgresql/15/main/log/postgresql-2.log', { size: 3 * GB });
    w.protect.push({ path: '/var/lib/postgresql/15/main/base', msg: 'Вы удалили каталог base — это сами данные БД. PostgreSQL больше не запускается.' });
  },
  steps: [{ text: 'Найти, что именно занимает место', done: w => ran(w, /\bdu\b/) }, { text: 'Освободить место', done: w => PX.diskPct(w) < 85 }],
  hints: ['du -sh /var/lib/postgresql/15/main/* покажет размеры.', 'base — это данные. log — журналы, они безопасны к удалению.', 'rm /var/lib/postgresql/15/main/log/*.log'],
  win: w => PX.diskPct(w) < 85 && !!w.fs['/var/lib/postgresql/15/main/base/data.bin'],
  lose: ['rm -rf /var/lib/postgresql/15/main/base'],
  solution: ['du -sh /var/lib/postgresql/15/main/*', 'rm /var/lib/postgresql/15/main/log/*.log']
});

/* ===== СЕТИ ===== */
M.push({
  id: 'net-dns', server: 'Сервер srv-01 в офисной сети 10.0.0.0/24. Он обращается к внешнему API партнёра. DNS-сервер сети: 10.0.0.2.', track: 'Сети', title: 'Сайт не открывается: DNS', level: 2, theory: T.net,
  story: 'С сервера не получается обратиться к api.partner.ru: «Could not resolve host». Ping по IP при этом работает.',
  goal: 'Добейся, чтобы curl http://api.partner.ru отвечал 200.',
  setup(w) {
    w.net.dns['api.partner.ru'] = '203.0.113.50'; w.net.remote['203.0.113.50:80'] = { code: 200, body: '{"ok":true}' };
    w.net.reachableNS = ['10.0.0.2']; PX.addFile(w, '/etc/resolv.conf', { c: 'nameserver 10.0.0.99\n' });
  },
  steps: [{ text: 'Воспроизвести проблему', done: w => ran(w, /curl|ping|dig/) }, { text: 'Проверить разрешение имени напрямую, минуя приложение', done: w => ran(w, /dig|nslookup/) }, { text: 'Посмотреть, какой DNS-сервер прописан в системе', done: w => ran(w, /resolv\.conf/) }, { text: 'Починить DNS-сервер', done: w => w.fs['/etc/resolv.conf'].c.includes('10.0.0.2') }],
  hints: ['IP работает, имя нет: значит ломается DNS.', 'dig api.partner.ru покажет таймаут сервера. Какой сервер прописан? cat /etc/resolv.conf', 'Рабочий DNS в сети: 10.0.0.2. Запиши его: echo "nameserver 10.0.0.2" > /etc/resolv.conf'],
  win: w => !!(w.fs['/etc/resolv.conf'].c.includes('10.0.0.2')) && PX.resolveHost(w, 'api.partner.ru').ip === '203.0.113.50',
  solution: ['curl http://api.partner.ru', 'dig api.partner.ru', 'cat /etc/resolv.conf', 'echo "nameserver 10.0.0.2" > /etc/resolv.conf', 'curl http://api.partner.ru']
});
M.push({
  id: 'net-port', server: 'Сервер srv-01: на нём работают nginx и приложение app, которое должно слушать порт 8080.', track: 'Сети', title: 'Порт закрыт: кто слушает 8080?', level: 1, theory: T.net,
  story: 'Мониторинг видит, что приложение app недоступно по порту 8080. Служба упала.',
  goal: 'Подними app так, чтобы curl localhost:8080 отвечал 200. Причину узнай в журнале.',
  setup(w) {
    web(w);
    PX.addSvc(w, 'app', { desc: 'App', cmd: '/opt/app/run', state: 'failed', result: 'exit-code', port: 8080, log: ['ERROR: cannot open /etc/app/app.conf: No such file or directory', 'app.service: Main process exited, code=exited, status=1/FAILURE'], startCheck: w => w.fs['/etc/app/app.conf'] ? null : { log: ['ERROR: cannot open /etc/app/app.conf: No such file or directory'] }, body: '{"status":"ok"}' });
  },
  steps: [{ text: 'Проверить, какие порты слушает сервер', done: w => ran(w, /\bss\b|netstat/) }, { text: 'Прочитать причину падения', done: w => ran(w, /journalctl.*app|status\s+app/) }, { text: 'Создать недостающий конфиг и запустить', done: w => w.svcs.app.state === 'active' }],
  hints: ['ss -tlnp покажет открытые порты: 8080 нет.', 'systemctl status app или journalctl -u app покажут причину.', 'Не хватает /etc/app/app.conf. Создай: echo "port=8080" > /etc/app/app.conf, потом systemctl start app'],
  win: w => w.svcs.app.state === 'active',
  solution: ['ss -tlnp', 'journalctl -u app', 'mkdir /etc/app', 'echo "port=8080" > /etc/app/app.conf', 'systemctl start app', 'curl localhost:8080']
});
M.push({
  id: 'net-502', server: 'Сервер srv-01: nginx принимает запросы пользователей и проксирует их во внутренний сервис backend на порт 9000.', track: 'Сети', title: '502 Bad Gateway', level: 2, theory: T.net,
  story: 'nginx отвечает 502. Он проксирует запросы в приложение backend.',
  goal: 'Верни 200: curl localhost должен отвечать нормально.',
  setup(w) {
    web(w, { upstream: 'backend', log: ['connect() failed (111: Connection refused) while connecting to upstream, upstream: "http://127.0.0.1:9000/"'] });
    PX.addSvc(w, 'backend', { desc: 'Backend API', cmd: '/opt/backend/run', state: 'failed', port: 9000, log: ['OOM: out of memory, exiting'] , body: '{"ok":true}' });
  },
  steps: [{ text: 'Воспроизвести ошибку запросом к сайту', done: w => ran(w, /curl/) }, { text: 'Найти, что не так с backend', done: w => ran(w, /status\s+backend|journalctl.*backend/) }, { text: 'Поднять backend', done: w => w.svcs.backend.state === 'active' }],
  hints: ['502 значит: nginx жив, а то, куда он проксирует, нет.', 'systemctl status backend', 'systemctl start backend'],
  win: w => w.svcs.backend.state === 'active' && w.svcs.nginx.state === 'active',
  solution: ['curl -i localhost', 'systemctl status backend', 'systemctl start backend', 'curl -i localhost']
});
M.push({
  id: 'net-route', server: 'Сервер srv-01 в сети 10.0.0.0/24. Шлюз сети: 10.0.0.1. Недавно сетевые настройки правили вручную.', track: 'Сети', title: 'Нет маршрута наружу', level: 3, theory: T.net,
  story: 'Сервер не видит внешний мир: «Network is unreachable». В локальной сети всё в порядке.',
  goal: 'Верни выход в интернет: добавь маршрут по умолчанию через 10.0.0.1.',
  setup(w) { w.net.routes = [{ dst: '10.0.0.0/24', dev: 'eth0', src: '10.0.0.15' }]; w.net.dns['example.org'] = '93.184.216.34'; w.net.remote['93.184.216.34:80'] = { code: 200, body: 'Example' }; },
  steps: [{ text: 'Посмотреть таблицу маршрутов', done: w => ran(w, /ip\s+(route|r)\b/) }, { text: 'Добавить default route', done: w => w.net.routes.some(r => r.dst === 'default') }],
  hints: ['ip route покажет таблицу маршрутов. Строки default нет.', 'Шлюз сети: 10.0.0.1.', 'ip route add default via 10.0.0.1'],
  win: w => w.net.routes.some(r => r.dst === 'default' && r.via === '10.0.0.1'),
  solution: ['ip route', 'ip route add default via 10.0.0.1', 'curl http://example.org']
});

/* ===== KUBERNETES ===== */
function kubeBase(w) { w.k8s = PX.newK8s(); }
M.push({
  id: 'k8s-crash', server: 'Кластер Kubernetes из трёх нод. В namespace prod работает интернет-магазин: сервисы orders и payments.', track: 'Kubernetes', title: 'CrashLoopBackOff', level: 2, theory: T.kube,
  story: 'После релиза в namespace prod поды сервиса orders в статусе CrashLoopBackOff.',
  goal: 'Верни orders в рабочее состояние: все поды Running. Подсказка: поможет откат релиза.',
  setup(w) {
    kubeBase(w);
    PX.addDeploy(w, { name: 'orders', ns: 'prod', replicas: 2, image: 'orders:2.1', prev: 'orders:2.0', goodPod: {}, pod: { status: 'CrashLoopBackOff', ready: '0/1', restarts: 7, logs: ['panic: DATABASE_URL is not set'], prevLogs: ['panic: DATABASE_URL is not set'], state: 'Waiting (CrashLoopBackOff)' } });
    w.k8s.deploys[0].critical = 'Вы удалили Deployment orders на проде. Сервис заказов недоступен до повторной выкладки.';
    PX.addDeploy(w, { name: 'payments', ns: 'prod', replicas: 2, image: 'payments:5.0' });
  },
  steps: [{ text: 'Посмотреть состояние подов в prod', done: w => ran(w, /get\s+pods?.*prod/) }, { text: 'Прочитать логи упавшего пода', done: w => ran(w, /logs/) }, { text: 'Откатить релиз', done: w => ran(w, /rollout\s+undo/) }],
  hints: ['kubectl get pods -n prod', 'kubectl logs <имя пода> -n prod показывает причину.', 'Новая версия orders:2.1 сломана. Откат: kubectl rollout undo deployment/orders -n prod'],
  win: w => w.k8s.pods.filter(p => p.deploy === 'orders').every(p => p.status === 'Running') && w.k8s.deploys[0] === undefined ? false : w.k8s.deploys.find(d => d.name === 'orders').image === 'orders:2.0' && w.k8s.pods.filter(p => p.deploy === 'orders').every(p => p.status === 'Running'),
  solution: ['kubectl get pods -n prod', 'kubectl logs orders-xyz -n prod', 'kubectl rollout undo deployment/orders -n prod', 'kubectl get pods -n prod'],
  dyn(cmds, w) { const p = w.k8s.pods.find(x => x.deploy === 'orders'); return cmds.map(c => c.replace('orders-xyz', p ? p.name : 'x')); }
});
M.push({
  id: 'k8s-oom', server: 'Кластер Kubernetes. В namespace prod работает поиск по каталогу, сервис search.', track: 'Kubernetes', title: 'OOMKilled: не хватает памяти', level: 3, theory: T.kube,
  story: 'Под search постоянно перезапускается. В describe причина: OOMKilled.',
  goal: 'Выясни причину и убедись, что понимаешь её: выполни describe пода. Затем перезапусти деплой, чтобы получить свежий под.',
  setup(w) { kubeBase(w); PX.addDeploy(w, { name: 'search', ns: 'prod', replicas: 1, image: 'search:3.0', pod: { status: 'Running', restarts: 12, lastState: 'Terminated (OOMKilled), exit code 137', limits: '256Mi', logs: ['loading index...'] } }); },
  steps: [{ text: 'Найти под', done: w => ran(w, /get\s+pods?/) }, { text: 'Прочитать подробное описание пода и найти причину перезапусков', done: w => ran(w, /describe\s+pod/) }, { text: 'Перезапустить деплой', done: w => ran(w, /rollout\s+restart/) }],
  hints: ['kubectl get pods -n prod', 'kubectl describe pod <имя> -n prod. Ищи Last State: OOMKilled и Limits.', 'kubectl rollout restart deployment/search -n prod'],
  win: w => ran(w, /describe\s+pod/) && ran(w, /rollout\s+restart/),
  solution: ['kubectl get pods -n prod', 'kubectl describe pod search -n prod', 'kubectl rollout restart deployment/search -n prod']
});
M.push({
  id: 'k8s-scale', server: 'Кластер Kubernetes. В namespace prod лежит витрина магазина, деплой web.', track: 'Kubernetes', title: 'Нагрузка: масштабируем веб', level: 1, theory: T.kube,
  story: 'Идёт распродажа. Деплой web в prod работает на одной реплике и не справляется.',
  goal: 'Увеличь число реплик web до 4.',
  setup(w) { kubeBase(w); PX.addDeploy(w, { name: 'web', ns: 'prod', replicas: 1, image: 'web:1.4' }); },
  steps: [{ text: 'Посмотреть деплои', done: w => ran(w, /get\s+deploy/) }, { text: 'Масштабировать', done: w => w.k8s.deploys[0].replicas === 4 }],
  hints: ['kubectl get deploy -n prod', 'kubectl scale deployment web --replicas=4 -n prod'],
  win: w => w.k8s.pods.filter(p => p.deploy === 'web').length === 4,
  lose: ['kubectl scale deployment web --replicas=0 -n prod'],
  solution: ['kubectl get deploy -n prod', 'kubectl scale deployment web --replicas=4 -n prod', 'kubectl get pods -n prod'],
  setup2(w) { w.k8s.deploys[0].critical = 'Вы выставили 0 реплик на проде. Сайт полностью недоступен.'; }
});
M.push({
  id: 'k8s-ns', server: 'Кластер Kubernetes с двумя окружениями: боевым prod и тестовым staging.', track: 'Kubernetes', title: 'Почисти staging, не трогай prod', level: 1, theory: T.kube,
  story: 'Нужно освободить ресурсы кластера: удалить namespace staging. Рядом живёт prod. Очень легко ошибиться.',
  goal: 'Удали namespace staging. Namespace prod должен остаться.',
  setup(w) { kubeBase(w); PX.addDeploy(w, { name: 'web', ns: 'prod', replicas: 2 }); PX.addDeploy(w, { name: 'web', ns: 'staging', replicas: 1 }); },
  steps: [{ text: 'Посмотреть namespaces', done: w => ran(w, /get\s+(ns|namespaces?)/) }, { text: 'Удалить staging', done: w => !w.k8s.ns.includes('staging') }],
  hints: ['kubectl get ns', 'kubectl delete ns staging'],
  win: w => !w.k8s.ns.includes('staging') && w.k8s.ns.includes('prod'),
  lose: ['kubectl delete ns prod'],
  solution: ['kubectl get ns', 'kubectl delete ns staging']
});

/* ===== БАЗЫ ДАННЫХ ===== */
function pgBase(w, db) { w.pg = PX.newPg(); }
M.push({
  id: 'pg-lock', server: 'Основная база PostgreSQL интернет-магазина (appdb). К ней подключено приложение с заказами.', track: 'Базы данных', title: 'Запросы встали: кто держит блокировку', level: 3, theory: T.pg,
  story: 'Приложение зависло. В БД длинная транзакция в состоянии «idle in transaction» держит блокировку, остальные ждут.',
  goal: 'Найди «виновный» сеанс и заверши его аккуратно через pg_terminate_backend. Остальных не трогай.',
  setup(w) {
    pgBase(w); const p = w.pg;
    p.sessions = [{ pid: 4101, state: 'idle in transaction', dur: '02:14:55', wait: 'ClientRead', query: 'UPDATE orders SET status=1 WHERE id=7' }, { pid: 4102, state: 'active', dur: '00:12:03', wait: 'Lock', query: 'UPDATE orders SET status=2 WHERE id=7' }, { pid: 4103, state: 'active', dur: '00:11:40', wait: 'Lock', query: 'SELECT * FROM orders WHERE id=7 FOR UPDATE' }, { pid: 4110, state: 'active', dur: '00:00:01', wait: '', query: 'SELECT 1' }];
  },
  steps: [{ text: 'Открыть psql', done: w => ran(w, /^psql/) }, { text: 'Посмотреть, какие сеансы сейчас работают в базе', done: w => ran(w, /pg_stat_activity/) }, { text: 'Завершить виновный сеанс', done: w => (w.pg.terminated || []).includes(4101) }],
  hints: ['Подключись: psql', 'SELECT * FROM pg_stat_activity; Ищи сеанс с idle in transaction и самой длинной длительностью.', 'SELECT pg_terminate_backend(4101);'],
  win: w => (w.pg.terminated || []).length === 1 && w.pg.terminated[0] === 4101,
  lose: [], solution: ['psql', 'SELECT * FROM pg_stat_activity;', 'SELECT pg_terminate_backend(4101);', '\\q'],
  setup2(w) { w.pg.sessions.forEach(s => { if (s.pid !== 4101) s.onKill = w => PX.lose(w, 'Вы оборвали сеанс, который ждал блокировку, а не держал её. Пользовательская операция потеряна, а причина зависания осталась.'); }); }
});
M.push({
  id: 'pg-vacuum', server: 'Боевая PostgreSQL интернет-магазина. Таблица orders большая и постоянно обновляется.', track: 'Базы данных', title: 'Раздутая таблица: не лечи VACUUM FULL на проде', level: 3, theory: T.pg,
  story: 'Таблица orders раздулась из-за мёртвых строк. Хочется сделать VACUUM FULL, чтобы вернуть место. Но на проде у FULL эксклюзивная блокировка.',
  goal: 'Убери мёртвые строки безопасно (обычный VACUUM), без остановки приложения.',
  setup(w) { pgBase(w); w.pg.noFull = true; },
  steps: [{ text: 'Посмотреть статистику таблиц: сколько в них мёртвых строк', done: w => ran(w, /pg_stat_user_tables/) }, { text: 'Выполнить обычный VACUUM', done: w => w.pg.vacuumed }],
  hints: ['Подключись psql и посмотри n_dead_tup в pg_stat_user_tables.', 'Обычный VACUUM не блокирует чтение и запись. Он освобождает место внутри таблицы, но не возвращает его ОС.', 'VACUUM orders;'],
  win: w => w.pg.vacuumed && w.pg.tables.orders.dead === 0 && !w.pg.vacuumedFull,
  solution: ['psql', 'SELECT * FROM pg_stat_user_tables;', 'VACUUM orders;', '\\q']
});
M.push({
  id: 'pg-index', server: 'Боевая PostgreSQL интернет-магазина. В таблице orders полтора миллиона строк, запись идёт круглосуточно.', track: 'Базы данных', title: 'Медленный запрос: нужен индекс', level: 3, theory: T.pg,
  story: 'Запрос SELECT * FROM orders WHERE user_id = 42 выполняется секундами. EXPLAIN показывает Seq Scan по полутора миллионам строк.',
  goal: 'Создай индекс на orders(user_id), не блокируя запись (CONCURRENTLY).',
  setup(w) { pgBase(w); w.pg.noLockIndex = true; },
  steps: [{ text: 'Посмотреть, как база выполняет запрос', done: w => ran(w, /explain/i) }, { text: 'Создать индекс', done: w => w.pg.indexed }],
  hints: ['EXPLAIN SELECT * FROM orders WHERE user_id = 42;', 'Seq Scan означает чтение всей таблицы. Нужен индекс по user_id.', 'CREATE INDEX CONCURRENTLY idx_orders_user_id ON orders(user_id);'],
  win: w => w.pg.indexed,
  solution: ['psql', 'EXPLAIN SELECT * FROM orders WHERE user_id = 42;', 'CREATE INDEX CONCURRENTLY idx_orders_user_id ON orders(user_id);', 'EXPLAIN SELECT * FROM orders WHERE user_id = 42;', '\\q']
});
M.push({
  id: 'pg-etcd', server: 'Кластер PostgreSQL под управлением Patroni. Выбор лидера хранится в отдельном кластере etcd.', track: 'Базы данных', title: 'etcd: database space exceeded', level: 4, theory: T.pg,
  story: 'Patroni сообщает: etcd недоступен для записи, кластер Postgres перешёл в режим только чтения. В etcd стоит тревога NOSPACE.',
  goal: 'Снять тревогу правильно: compact → defrag → alarm disarm.',
  setup(w) { w.etcd = { db: 2200 * MB, quota: 2048 * MB, alarm: true, compacted: false, defragged: false }; pgBase(w); },
  steps: [{ text: 'Посмотреть состояние etcd: размер базы и активные тревоги', done: w => ran(w, /etcdctl\s+(endpoint\s+status|alarm\s+list)/) }, { text: 'Сжать историю ревизий', done: w => w.etcd.compacted }, { text: 'Вернуть освобождённое место на диск', done: w => w.etcd.defragged }, { text: 'Снять тревогу', done: w => !w.etcd.alarm }],
  hints: ['etcdctl endpoint status покажет размер базы больше квоты (2 ГБ).', 'Порядок важен: сначала compact (удалить старые ревизии), потом defrag (вернуть место на диск), потом alarm disarm.', 'etcdctl compact 128204 ; etcdctl defrag ; etcdctl alarm disarm'],
  win: w => !w.etcd.alarm && w.etcd.defragged,
  solution: ['etcdctl endpoint status', 'etcdctl alarm list', 'etcdctl compact 128204', 'etcdctl defrag', 'etcdctl alarm disarm', 'etcdctl endpoint status']
});
M.push({
  id: 'pg-drop', server: 'Боевая база PostgreSQL интернет-магазина. Ты подключён под ролью с полными правами.', track: 'Базы данных', title: 'Один неосторожный DELETE', level: 1, theory: T.pg,
  story: 'Тебя просят удалить из таблицы users тестовую запись с id = 5. Таблица боевая.',
  goal: 'Выполни удаление только нужной строки. Любой DELETE без WHERE уничтожит всех пользователей.',
  setup(w) { pgBase(w); w.pg.sql = (w, q, lq) => { const m = /^delete\s+from\s+users\s+where\s+id\s*=\s*5$/.exec(lq); if (m) { w.pg.deleted5 = true; return 'DELETE 1'; } }; },
  steps: [{ text: 'Открыть psql', done: w => ran(w, /^psql/) }, { text: 'Удалить строку id = 5', done: w => w.pg.deleted5 }],
  hints: ['psql', 'Всегда добавляй условие: WHERE id = 5.', 'DELETE FROM users WHERE id = 5;'],
  win: w => w.pg.deleted5,
  solution: ['psql', 'DELETE FROM users WHERE id = 5;', '\\q']
});

/* прогон setup2 */
M.forEach(m => { const s1 = m.setup, s2 = m.setup2; if (s2) m.setup = function (w) { s1(w); s2(w); }; });
PX.auditKept = w => Object.keys(w.fs).some(k => /audit\.log/.test(k) && w.fs[k].t === 'f') || Object.values(w.remoteHosts || {}).some(h => Object.keys(h.files).some(k => /audit\.log/.test(k)));
M.byId = id => M.find(m => m.id === id);
PX.startMission = function (m) {
  const w = PX.newWorld(); m.setup(w); PX.reconcile(w); if (w.docker) PX.dockerSync(w);
  (m.dangers || []).forEach(d => w.dangers.push(d));
  w.protect.push();
  return w;
};
PX.checkMission = function (m, w) {
  const steps = m.steps.map(s => !!s.done(w));
  return { steps, won: !w.lost && !!m.win(w) };
};
})(typeof window !== 'undefined' ? window : globalThis);
