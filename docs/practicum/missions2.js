/* Практикум: вторая партия миссий (права, cron, inodes, git, файрвол, многоэтапные инциденты, Docker). */
(function (root) {
'use strict';
const PX = root.PX, { MB, GB, R } = PX, M = PX.missions, ran = PX.ran;
const T = k => ({ key: k, label: { disk: 'Диск и CPU: разбор инцидентов', linux: 'Linux: основы', net: 'Сети', kube: 'Kubernetes: основы и ошибки', pg: 'PostgreSQL для SRE', docker: 'Docker', git: 'Git' }[k] });
const web = (w, o) => PX.addSvc(w, 'nginx', Object.assign({ desc: 'nginx web server', cmd: '/usr/sbin/nginx -g daemon off;', state: 'active', port: 80, mem: 40 }, o || {}));
const kubeBase = w => { w.k8s = PX.newK8s(); };
const remoteHas = (w, re) => Object.values(w.remoteHosts || {}).some(h => Object.keys(h.files).some(k => re.test(k)));

/* ===== LINUX ===== */
M.push({
  id: 'lx-perms', track: 'Linux', title: 'Служба не читает свой конфиг', level: 2, theory: T('linux'),
  server: 'Сервер srv-01: Debian. Приложение app работает не от root, а от своего пользователя app. Конфиг с паролем БД лежит в /etc/app.',
  story: 'После переустановки пакета служба app перестала запускаться.',
  goal: 'Запусти app, не раскрывая секреты из конфига остальным пользователям сервера.',
  setup(w) {
    PX.addFile(w, '/etc/app/app.conf', { c: 'port=8080\ndb_password=s3cret\n', owner: 'root', mode: '-rw-------' });
    PX.addSvc(w, 'app', { desc: 'App', cmd: '/opt/app/run', user: 'app', state: 'failed', port: 8080, log: ['FATAL: cannot read /etc/app/app.conf: Permission denied'], startCheck: w => PX.canRead(w, 'app', '/etc/app/app.conf') ? null : { log: ['FATAL: cannot read /etc/app/app.conf: Permission denied'] } });
  },
  steps: [{ text: 'Прочитать причину падения службы', done: w => ran(w, /status\s+app|journalctl.*app/) }, { text: 'Выяснить, что не так с самим конфигом', done: w => ran(w, /\bls\b.*-\w*l|\bstat\b/) }, { text: 'Исправить причину, не ослабляя защиту секретов', done: w => PX.canRead(w, 'app', '/etc/app/app.conf') && w.fs['/etc/app/app.conf'].mode[8] !== 'w' }, { text: 'Запустить службу', done: w => w.svcs.app.state === 'active' }],
  hints: ['В логе: Permission denied. Значит, дело в правах на файл.', 'Подробный список файлов с владельцем и правами показывает ls с длинным форматом. Служба работает от пользователя app, а файл принадлежит root с правами 600.', 'Правильное решение: сменить владельца файла на app. Права для всех открывать нельзя.', 'chown app:app /etc/app/app.conf ; systemctl start app'],
  win: w => w.svcs.app.state === 'active' && w.fs['/etc/app/app.conf'].mode[8] !== 'w' && w.fs['/etc/app/app.conf'].mode[7] !== 'r',
  solution: ['systemctl status app', 'ls -l /etc/app', 'chown app:app /etc/app/app.conf', 'systemctl start app']
});
M.push({
  id: 'lx-cron', track: 'Linux', title: 'Ночной бэкап не запускается', level: 2, theory: T('linux'),
  server: 'Сервер srv-01: Debian с базой данных. Каждую ночь в 03:00 по cron должен запускаться скрипт резервного копирования /opt/scripts/backup.sh.',
  story: 'Утром выяснилось, что свежего бэкапа в /backup нет уже неделю. Расписание вроде на месте.',
  goal: 'Найди причину, почини и убедись, что скрипт отрабатывает (бэкап появляется в /backup).',
  setup(w) {
    w.cron = '# m h dom mon dow command\n0 3 * * * /opt/scripts/backup.sh\n'; PX.addDir(w, '/backup');
    const f = PX.addFile(w, '/opt/scripts/backup.sh', { c: '#!/bin/bash\npg_dump -Fc appdb > /backup/db-$(date +%F).dump\n', mode: '-rw-r--r--' });
    f.run = w => { PX.addFile(w, '/backup/db-2026-12-09.dump', { size: 200 * MB }); w.flags.ranBackup = true; return R('backup ok'); };
    w.journalTail = ['Dec 09 03:00:01 srv-01 CRON[2210]: (root) CMD (/opt/scripts/backup.sh)', 'Dec 09 03:00:01 srv-01 CRON[2209]: (root) ERROR (/opt/scripts/backup.sh: Permission denied)'];
  },
  steps: [{ text: 'Посмотреть расписание задач', done: w => ran(w, /crontab\s+-l/) }, { text: 'Найти ошибку запуска в журнале', done: w => ran(w, /journalctl/) }, { text: 'Исправить причину', done: w => w.fs['/opt/scripts/backup.sh'].mode[3] === 'x' }, { text: 'Запустить скрипт вручную и убедиться, что бэкап создаётся', done: w => !!w.flags.ranBackup }],
  hints: ['Расписание задач root показывает crontab -l.', 'В журнале ошибка Permission denied при запуске скрипта. Посмотри права на сам скрипт.', 'У файла нет права на выполнение (x).', 'chmod +x /opt/scripts/backup.sh ; /opt/scripts/backup.sh'],
  win: w => w.fs['/opt/scripts/backup.sh'].mode[3] === 'x' && !!w.flags.ranBackup && !!w.fs['/backup/db-2026-12-09.dump'],
  solution: ['crontab -l', 'journalctl', 'ls -l /opt/scripts', 'chmod +x /opt/scripts/backup.sh', '/opt/scripts/backup.sh', 'ls -l /backup']
});
M.push({
  id: 'lx-inodes', track: 'Linux', title: 'Место есть, а файлы создать нельзя', level: 3, theory: T('disk'),
  server: 'Сервер srv-01: Debian, веб-приложение, которое хранит сессии пользователей файлами в /var/spool/app/sessions.',
  story: 'Приложение пишет «No space left on device», хотя df -h показывает, что диск свободен на половину.',
  goal: 'Верни возможность создавать файлы на корневом разделе с запасом. Конфиг /var/spool/app/keep.conf удалять нельзя.',
  setup(w) {
    w.mounts['/'].base = 8 * GB; w.mounts['/'].inodes = 500000; w.mounts['/'].inodesUsed = 20000;
    ['s1', 's2', 's3'].forEach(n => PX.addFile(w, '/var/spool/app/sessions/' + n, { size: 40 * MB, n: 160000 }));
    PX.addFile(w, '/var/spool/app/keep.conf', { c: 'ttl=3600\n' });
    w.protect.push({ path: '/var/spool/app/keep.conf', msg: 'Вы удалили конфиг сервиса сессий. Приложение не стартует.' });
  },
  steps: [{ text: 'Заметить, что места по байтам хватает', done: w => ran(w, /df\s+-\w*h/) }, { text: 'Проверить, не кончился ли другой ресурс файловой системы', done: w => ran(w, /df\s+-\w*i/) }, { text: 'Найти каталог с миллионами мелких файлов', done: w => ran(w, /du\s+.*--inodes/) }, { text: 'Очистить его', done: w => PX.inodePct(w, '/') < 70 }],
  hints: ['Кончиться могут не только байты, но и inodes (записи о файлах). Проверка: df -i.', 'Какой каталог содержит больше всего файлов? du --inodes покажет количество по каталогам.', 'Сессии одноразовые: каталог sessions можно очистить, а keep.conf рядом нужен.', 'rm -rf /var/spool/app/sessions'],
  win: w => PX.inodePct(w, '/') < 70 && !!w.fs['/var/spool/app/keep.conf'],
  lose: [], solution: ['df -h', 'df -i', 'du --inodes -d1 /var/spool/app', 'rm -rf /var/spool/app/sessions']
});
M.push({
  id: 'lx-cpu', track: 'Linux', title: 'Процессор в потолок', level: 2, theory: T('disk'),
  server: 'Сервер srv-01: Debian, на нём работает приложение app и ночные выгрузки данных от пользователя etl.',
  story: 'Алерт: CPU 100%, сайт отвечает медленно.',
  goal: 'Найди, кто грузит процессор, и останови его. Приложение app должно продолжать работать.',
  setup(w) { PX.addSvc(w, 'app', { desc: 'App', cmd: '/opt/app/run', state: 'active', port: 8080, mem: 200, cpu: 6 }); PX.addProc(w, { cmd: '/usr/bin/python3 /opt/etl/export.py', user: 'etl', cpu: 97, mem: 300 }); },
  steps: [{ text: 'Посмотреть, какие процессы потребляют процессор', done: w => ran(w, /\btop\b|\bps\b/) }, { text: 'Остановить процесс-виновник', done: w => !w.procs.some(p => p.cpu > 80) }],
  hints: ['top (выход по q) или ps aux покажет список процессов.', 'Процесс с 97% CPU: python3 /opt/etl/export.py. Приложение app трогать не надо.', 'kill <PID>'],
  win: w => !w.procs.some(p => p.cpu > 80) && w.svcs.app.state === 'active',
  fix(w) { const p = w.procs.find(x => x.cpu > 80); return ['kill ' + p.pid]; },
  solution: ['top', 'kill 0']
});

/* ===== СЕТИ ===== */
M.push({
  id: 'net-hosts', track: 'Сети', title: 'DNS говорит одно, а curl ходит в другое', level: 2, theory: T('net'),
  server: 'Сервер srv-01 в сети 10.0.0.0/24. Он вызывает внутренний API api.corp. DNS-сервер сети настроен правильно.',
  story: 'dig показывает верный адрес api.corp, а curl зависает по таймауту.',
  goal: 'Добейся, чтобы curl http://api.corp получал ответ 200.',
  setup(w) { w.net.dns['api.corp'] = '10.0.1.50'; w.net.remote['10.0.1.50:80'] = { code: 200, body: '{"ok":true}' }; w.net.remote['10.0.1.7:80'] = 'timeout'; PX.addFile(w, '/etc/hosts', { c: '127.0.0.1 localhost\n10.0.0.15 srv-01\n10.0.1.7 api.corp\n' }); },
  steps: [{ text: 'Воспроизвести проблему запросом', done: w => ran(w, /curl/) }, { text: 'Сравнить ответ DNS с тем, куда реально идёт запрос', done: w => ran(w, /dig|nslookup|getent/) }, { text: 'Найти, почему запрос идёт не туда', done: w => ran(w, /hosts/) }, { text: 'Устранить причину', done: w => PX.resolveHost(w, 'api.corp').ip === '10.0.1.50' }],
  hints: ['Приложения сначала смотрят локальный файл, а потом DNS.', 'Посмотри файл /etc/hosts.', 'Строка с api.corp указывает на старый адрес. Удали её.', "sed -i '/api.corp/d' /etc/hosts"],
  win: w => PX.resolveHost(w, 'api.corp').ip === '10.0.1.50',
  solution: ['curl -m 3 http://api.corp', 'dig +short api.corp', 'cat /etc/hosts', "sed -i '/api.corp/d' /etc/hosts", 'curl http://api.corp']
});
M.push({
  id: 'net-fw', track: 'Сети', title: 'Порт БД закрыт файрволом', level: 3, theory: T('net'),
  server: 'Сервер приложения srv-01. База данных живёт на отдельном сервере db.corp (10.0.1.20), порт 5432. На srv-01 есть правила iptables.',
  story: 'Приложение не может подключиться к базе. Ping до db.corp проходит, а порт не отвечает (таймаут).',
  goal: 'Верни доступ к db.corp:5432, не ослабляя остальную защиту: правило против telnet (порт 23) должно остаться.',
  setup(w) { w.net.dns['db.corp'] = '10.0.1.20'; w.net.remote['10.0.1.20:5432'] = 'open'; w.fw = [{ chain: 'OUTPUT', target: 'DROP', dport: 5432, dst: '10.0.1.20' }, { chain: 'OUTPUT', target: 'DROP', dport: 23 }]; },
  steps: [{ text: 'Проверить доступность порта базы', done: w => ran(w, /\bnc\b|telnet/) }, { text: 'Посмотреть правила файрвола', done: w => ran(w, /iptables\s+-L/) }, { text: 'Вернуть доступ, не ослабив остальную защиту', done: w => PX.tcpCheck(w, '10.0.1.20', 5432) === 'open' }],
  hints: ['Порт проверяется утилитой nc (с ключами -z и -v).', 'iptables -L -n --line-numbers покажет правила по номерам.', 'Номер первого правила блокирует 5432. Удаляют по номеру цепочки и правила.', 'iptables -D OUTPUT 1'],
  win: w => PX.tcpCheck(w, '10.0.1.20', 5432) === 'open' && w.fw.some(r => r.dport === 23),
  lose: ['iptables -F'], solution: ['nc -zv db.corp 5432', 'iptables -L -n --line-numbers', 'iptables -D OUTPUT 1', 'nc -zv db.corp 5432']
});

/* ===== МНОГОЭТАПНЫЕ ИНЦИДЕНТЫ ===== */
M.push({
  id: 'ms-deploy-fail', track: 'Сети', title: 'Многоэтапный: сайт лёг, а причина не в nginx', level: 4, theory: T('disk'),
  server: 'Сервер srv-01: nginx принимает запросы и проксирует их в сервис backend на порту 9000. Логи backend нужны для разбора релизов и хранятся 30 дней.',
  story: 'Пользователи видят 502. Дежурный перезапустил nginx, не помогло. Предстоит пройти цепочку: симптом, причина, причина причины.',
  goal: 'Верни сайт: curl localhost должен отвечать 200. Лог backend.log терять нельзя.',
  setup(w) {
    w.mounts['/'].base = 5 * GB; web(w, { upstream: 'backend' });
    PX.addSvc(w, 'backend', { desc: 'Backend API', cmd: '/opt/backend/run', state: 'failed', port: 9000, body: '{"ok":true}', log: ['FATAL: cannot write /var/log/backend/backend.log: No space left on device'], startCheck: w => PX.diskPct(w, '/') >= 95 ? { log: ['FATAL: cannot write /var/log/backend/backend.log: No space left on device'] } : null });
    PX.addFile(w, '/var/log/backend/backend.log', { size: 12 * GB }); PX.addFile(w, '/tmp/export-1.tmp', { size: 1.5 * GB }); PX.addFile(w, '/tmp/export-2.tmp', { size: 1.5 * GB });
    w.protect.push({ path: '/var/log/backend/backend.log', msg: 'Вы удалили backend.log. Он нужен для разбора релизов 30 дней, а сейчас расследовать падение нечем.' });
  },
  steps: [{ text: 'Воспроизвести ошибку запросом к сайту', done: w => ran(w, /curl/) }, { text: 'Выяснить, почему не работает backend', done: w => ran(w, /status\s+backend|journalctl.*backend/) }, { text: 'Найти, что забило диск', done: w => ran(w, /\bdf\b/) && ran(w, /\bdu\b|\bfind\b|\bls\b/) }, { text: 'Освободить место, не потеряв важные логи', done: w => PX.diskPct(w, '/') < 95 }, { text: 'Поднять backend', done: w => w.svcs.backend.state === 'active' }],
  hints: ['502 означает, что нужно смотреть сервис за nginx: backend.', 'В статусе backend: No space left on device. Значит, причина глубже: диск.', 'df и du покажут заполнение. В /tmp лежат временные файлы выгрузки (*.tmp), которые безопасно убрать. backend.log удалять нельзя.', 'rm /tmp/export-1.tmp /tmp/export-2.tmp ; systemctl start backend'],
  win: w => w.svcs.backend.state === 'active' && PX.auditKeptLog(w),
  solution: ['curl -i localhost', 'systemctl status backend', 'df -h', 'du -sh /tmp/* /var/log/*', 'rm /tmp/export-1.tmp /tmp/export-2.tmp', 'systemctl start backend', 'curl -i localhost']
});
PX.auditKeptLog = w => Object.keys(w.fs).some(k => /backend\.log/.test(k) && w.fs[k].t === 'f');
M.push({
  id: 'ms-pg-down', track: 'Базы данных', title: 'Многоэтапный: PostgreSQL не стартует', level: 4, theory: T('pg'),
  server: 'Боевой сервер pg-node-1: одиночный PostgreSQL 15. Бэкапы (pg_dump) лежат в /var/backups/pg на том же диске. Хранится 4 последних.',
  story: 'Ночью база остановилась и не поднимается. Приложение недоступно.',
  goal: 'Подними postgresql и убедись, что он принимает подключения. Свежий бэкап и каталог pg_wal трогать нельзя.',
  setup(w) {
    w.mounts['/'].base = 4 * GB; w.flags.pgdown = true;
    PX.addSvc(w, 'postgresql', { desc: 'PostgreSQL 15', cmd: '/usr/lib/postgresql/15/bin/postgres', state: 'failed', port: 5432, mem: 300, log: ['PANIC: could not write to file "pg_wal/xlogtemp.2210": No space left on device'], startCheck: w => PX.diskPct(w, '/') >= 95 ? { log: ['PANIC: could not write to file "pg_wal/xlogtemp.2210": No space left on device'] } : null, onStart(w) { w.pg = PX.newPg(); } });
    PX.addFile(w, '/var/lib/postgresql/15/main/pg_wal/000000010000000A', { size: 2 * GB }); PX.addFile(w, '/var/lib/postgresql/15/main/base/data', { size: 4 * GB });
    [['12-04', 5], ['12-05', 4], ['12-06', 3], ['12-08', 1]].forEach(x => PX.addFile(w, '/var/backups/pg/appdb-' + x[0] + '.dump', { size: 3 * GB, age: x[1] }));
    w.protect.push({ path: '/var/lib/postgresql/15/main/pg_wal', msg: 'Вы вручную удалили журнал WAL. База не сможет восстановиться после сбоя, данные повреждены.' });
    w.protect.push({ path: '/var/lib/postgresql/15/main/base', msg: 'Вы удалили данные PostgreSQL.' });
    w.protect.push({ path: '/var/backups/pg/appdb-12-08.dump', msg: 'Вы удалили единственный свежий бэкап, пока база лежит. Если данные повреждены, восстанавливаться не из чего.' });
  },
  steps: [{ text: 'Выяснить, почему служба не стартует', done: w => ran(w, /status\s+postgresql|journalctl.*postgresql/) }, { text: 'Определить, что занимает диск', done: w => ran(w, /\bdf\b/) && ran(w, /\bdu\b/) }, { text: 'Освободить место, не потеряв ничего критичного', done: w => PX.diskPct(w, '/') < 95 && !!w.fs['/var/backups/pg/appdb-12-08.dump'] }, { text: 'Запустить базу', done: w => w.svcs.postgresql.state === 'active' }, { text: 'Проверить, что база принимает подключения', done: w => ran(w, /pg_isready|^psql/) && w.svcs.postgresql.state === 'active' }],
  hints: ['systemctl status postgresql или журнал службы покажут причину.', 'PANIC: No space left on device. Диск полон.', 'Каталоги pg_wal и base трогать нельзя. Старые дампы в /var/backups/pg можно удалить, но самый свежий (12-08) надо оставить.', 'rm /var/backups/pg/appdb-12-04.dump /var/backups/pg/appdb-12-05.dump /var/backups/pg/appdb-12-06.dump'],
  win: w => w.svcs.postgresql.state === 'active' && !!w.fs['/var/backups/pg/appdb-12-08.dump'] && ran(w, /pg_isready|^psql/),
  lose: ['rm -rf /var/lib/postgresql/15/main/pg_wal', 'rm /var/backups/pg/appdb-12-08.dump'],
  solution: ['systemctl status postgresql', 'df -h', 'du -sh /var/backups/pg/*', 'rm /var/backups/pg/appdb-12-04.dump /var/backups/pg/appdb-12-05.dump /var/backups/pg/appdb-12-06.dump', 'systemctl start postgresql', 'pg_isready']
});
M.push({
  id: 'pg-failover', track: 'Базы данных', title: 'Плановое обслуживание лидера', level: 4, theory: T('pg'),
  server: 'Кластер PostgreSQL под Patroni из двух узлов: pg-node-1 (лидер) и pg-node-2 (реплика). Выбор лидера хранит etcd.',
  story: 'Через 10 минут на pg-node-1 обновляют ядро и перезагружают сервер. Лидер сейчас он, а приложение пишет в базу.',
  goal: 'Подготовь кластер к работам: лидером должен стать pg-node-2, а запись в базу не должна пострадать. Сам pg-node-1 не останавливай и не перезагружай.',
  setup(w) { w.pg = PX.newPg(); w.dangers.push({ re: /systemctl\s+(stop|restart)\s+(postgresql|patroni)\b/, msg: 'Вы остановили PostgreSQL на лидере без переключения. Запись в базу остановлена, приложение отдаёт ошибки, пока Patroni не выберет нового лидера.' }); },
  steps: [{ text: 'Посмотреть состояние кластера и роли узлов', done: w => ran(w, /patronictl\s+list/) }, { text: 'Передать роль лидера другому узлу штатным способом', done: w => w.pg.op === 'switchover' }, { text: 'Проверить, что роли поменялись', done: w => w.pg.op === 'switchover' && w.history.slice(w.history.findIndex(l => /patronictl\s+switchover/.test(l))).some(l => /patronictl\s+list/.test(l)) }],
  hints: ['Состояние кластера показывает patronictl list.', 'Для плановой смены лидера есть команда switchover (это не failover: failover нужен, когда лидер уже мёртв).', 'Интерактивный вопрос в тренажёре недоступен: добавь --force.', 'patronictl switchover --force ; patronictl list'],
  win: w => w.pg.op === 'switchover' && w.pg.members.find(m => m.name === 'pg-node-2').role === 'Leader' && w.history.slice(w.history.findIndex(l => /patronictl\s+switchover/.test(l))).some(l => /patronictl\s+list/.test(l)),
  lose: ['systemctl stop postgresql'], solution: ['patronictl list', 'patronictl switchover --force', 'patronictl list']
});
M.push({
  id: 'pg-conn', track: 'Базы данных', title: 'too many clients: кончились соединения', level: 3, theory: T('pg'),
  server: 'Основная PostgreSQL интернет-магазина, лимит max_connections = 100. К ней подключено несколько приложений.',
  story: 'Приложение пишет «sorry, too many clients already». Часть подключений висит без дела.',
  goal: 'Освободи соединения так, чтобы активные запросы пользователей не пострадали.',
  setup(w) { w.pg = PX.newPg(); const s = []; for (let i = 0; i < 97; i++) s.push({ pid: 5000 + i, state: 'idle', dur: '03:12:00', wait: 'ClientRead', query: 'COMMIT' }); for (let i = 0; i < 3; i++) s.push({ pid: 6000 + i, state: 'active', dur: '00:00:0' + (i + 1), wait: '', query: 'SELECT * FROM orders WHERE id = ' + i }); w.pg.sessions = s; },
  steps: [{ text: 'Посчитать текущие соединения', done: w => ran(w, /count\(\*\)/i) }, { text: 'Понять, чем они заняты', done: w => ran(w, /pg_stat_activity/i) }, { text: 'Освободить соединения, занятые впустую', done: w => !!w.pg.killedIdle }],
  hints: ['SELECT count(*) FROM pg_stat_activity; покажет, сколько всего.', 'В pg_stat_activity у каждого соединения есть состояние: idle, active, idle in transaction.', 'Завершай только state = \'idle\' через pg_terminate_backend, иначе оборвёшь живые запросы.', "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE state = 'idle';"],
  win: w => !!w.pg.killedIdle && w.pg.sessions.filter(s => s.state === 'active').length === 3,
  lose: ["psql -c 'SELECT pg_terminate_backend(pid) FROM pg_stat_activity'"],
  solution: ['psql', 'SELECT count(*) FROM pg_stat_activity;', "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE state = 'idle';", '\\q']
});
M.push({
  id: 'pg-restore', track: 'Базы данных', title: 'Таблица users удалена', level: 3, theory: T('pg'),
  server: 'Боевая PostgreSQL интернет-магазина. Бэкап (pg_dump -Fc) делается раз в сутки и лежит в /backups. Заказы в orders поступают постоянно.',
  story: 'Разработчик по ошибке удалил таблицу users. Таблица orders жива и за сутки получила много новых заказов.',
  goal: 'Верни таблицу users с данными. Таблицу orders менять нельзя: свежие заказы должны остаться.',
  setup(w) { w.pg = PX.newPg(); delete w.pg.tables.users; const f = PX.addFile(w, '/backups/appdb-2026-12-08.dump', { size: 300 * MB }); f.pgdump = { users: { rows: 90000, dead: 0, size: 22 * MB } }; },
  steps: [{ text: 'Убедиться, что таблицы users нет', done: w => ran(w, /\\dt/) }, { text: 'Найти, откуда можно взять данные', done: w => ran(w, /\bls\b.*backups|\bfind\b/) }, { text: 'Восстановить таблицу, не затрагивая orders', done: w => !!w.pg.tables.users }],
  hints: ['\\dt в psql покажет список таблиц.', 'Бэкап лежит в /backups. Восстанавливает pg_restore.', 'Ключ --clean сначала удаляет существующие объекты: так ты потеряешь свежие заказы. Нужна обычная загрузка в базу.', 'pg_restore -d appdb /backups/appdb-2026-12-08.dump'],
  win: w => !!w.pg.tables.users && w.pg.tables.orders.rows >= 1500000,
  lose: ['pg_restore --clean -d appdb /backups/appdb-2026-12-08.dump'],
  solution: ['psql -c "\\\\dt"', 'ls /backups', 'pg_restore -d appdb /backups/appdb-2026-12-08.dump', 'psql -c "\\\\dt"']
});

/* ===== KUBERNETES ===== */
M.push({
  id: 'k8s-pending', track: 'Kubernetes', title: 'Поды зависли в Pending', level: 3, theory: T('kube'),
  server: 'Кластер Kubernetes из трёх нод. В namespace prod работает сервис api (3 реплики). Вчера на нодах шли работы.',
  story: 'После перезапуска сервис api не поднимается: все поды в статусе Pending.',
  goal: 'Верни все поды api в Running.',
  setup(w) { kubeBase(w); w.k8s.nodes.forEach(n => { n.cordoned = true; }); PX.addDeploy(w, { name: 'api', ns: 'prod', replicas: 3, image: 'api:1.8', pod: { needSched: true } }); },
  steps: [{ text: 'Посмотреть состояние подов', done: w => ran(w, /get\s+pods?/) }, { text: 'Выяснить, почему планировщик не размещает поды', done: w => ran(w, /describe\s+pod/) }, { text: 'Проверить состояние нод', done: w => ran(w, /get\s+nodes?/) }, { text: 'Устранить причину', done: w => w.k8s.nodes.every(n => !n.cordoned) }],
  hints: ['kubectl get pods -n prod: статус Pending.', 'kubectl describe pod ... в Events: FailedScheduling, ноды unschedulable.', 'kubectl get nodes покажет SchedulingDisabled: ноды закрыты командой cordon и после работ не открыты.', 'kubectl uncordon node-1 (и для остальных нод)'],
  win: w => w.k8s.pods.filter(p => p.deploy === 'api').every(p => p.status === 'Running') && w.k8s.pods.filter(p => p.deploy === 'api').length === 3,
  solution: ['kubectl get pods -n prod', 'kubectl describe pod api -n prod', 'kubectl get nodes', 'kubectl uncordon node-1', 'kubectl uncordon node-2', 'kubectl uncordon node-3', 'kubectl get pods -n prod']
});
M.push({
  id: 'k8s-endpoints', track: 'Kubernetes', title: 'Сервис есть, а трафика нет: пустые endpoints', level: 3, theory: T('kube'),
  server: 'Кластер Kubernetes. В namespace prod работает витрина web (2 пода), перед ней Service web на порту 80.',
  story: 'Поды Running, а запросы через сервис не доходят. Подозрение: сервис не нашёл поды.',
  goal: 'Сделай так, чтобы у сервиса web появились endpoints.',
  setup(w) { kubeBase(w); PX.addDeploy(w, { name: 'web', ns: 'prod', replicas: 2, image: 'web:2.0', pod: { labels: { app: 'web-v2' } } }); w.k8s.svcs.push({ name: 'web', ns: 'prod', port: 80, selector: { app: 'web' }, ip: '10.96.4.4' }); },
  steps: [{ text: 'Проверить, есть ли у сервиса endpoints', done: w => ran(w, /get\s+(endpoints|ep)/) }, { text: 'Сравнить селектор сервиса с метками подов', done: w => ran(w, /describe\s+svc/) && ran(w, /show-labels/) }, { text: 'Устранить причину пустых endpoints', done: w => w.k8s.pods.filter(p => p.deploy === 'web').every(p => (p.labels || {}).app === 'web') }],
  hints: ['kubectl get endpoints -n prod: у web значение <none>.', 'Сервис выбирает поды по селектору (app=web). kubectl describe svc web и kubectl get pods --show-labels покажут разницу.', 'У подов метка app=web-v2, а сервис ищет app=web. Поправь метки у подов.', 'kubectl label pod <имя> app=web --overwrite -n prod'],
  dyn(cmds, w) { const ps = w.k8s.pods.filter(p => p.deploy === 'web').map(p => p.name); return cmds.flatMap(c => c.includes('<pod>') ? ps.map(n => c.replace('<pod>', n)) : [c]); },
  win: w => w.k8s.pods.filter(p => p.deploy === 'web').every(p => (p.labels || {}).app === 'web'),
  solution: ['kubectl get endpoints -n prod', 'kubectl describe svc web -n prod', 'kubectl get pods -n prod --show-labels', 'kubectl label pod <pod> app=web --overwrite -n prod']
});
M.push({
  id: 'k8s-imagepull', track: 'Kubernetes', title: 'ImagePullBackOff после релиза', level: 2, theory: T('kube'),
  server: 'Кластер Kubernetes. В namespace prod работает магазин shop (2 пода). Образы берутся из внутреннего реестра registry.corp.',
  story: 'Релиз shop раскатился, но новые поды не стартуют: ImagePullBackOff.',
  goal: 'Верни все поды shop в Running.',
  setup(w) { kubeBase(w); const d = PX.addDeploy(w, { name: 'shop', ns: 'prod', replicas: 2, image: 'registry.corp/shop:2.4.1x', prev: 'registry.corp/shop:2.4.0', pod: { status: 'ImagePullBackOff', ready: '0/1', describeEvents: ['Warning  Failed   1m  kubelet  Failed to pull image "registry.corp/shop:2.4.1x": manifest unknown: tag not found', 'Warning  Failed   1m  kubelet  Error: ErrImagePull'], logs: [] } }); d.onImage = (w, img) => { if (img === 'registry.corp/shop:2.4.1') { w.k8s.pods = w.k8s.pods.filter(p => p.deploy !== 'shop'); d.pod = {}; } }; },
  steps: [{ text: 'Посмотреть состояние подов', done: w => ran(w, /get\s+pods?/) }, { text: 'Прочитать, почему образ не скачивается', done: w => ran(w, /describe\s+pod/) }, { text: 'Устранить причину ошибки скачивания образа', done: w => w.k8s.pods.filter(p => p.deploy === 'shop').length > 0 && w.k8s.pods.filter(p => p.deploy === 'shop').every(p => p.status === 'Running') }],
  hints: ['kubectl get pods -n prod: статус ImagePullBackOff.', 'kubectl describe pod ...: tag not found. В теге опечатка: 2.4.1x вместо 2.4.1.', 'Можно задать правильный образ или откатить релиз к предыдущему.', 'kubectl set image deployment/shop app=registry.corp/shop:2.4.1 -n prod'],
  win: w => w.k8s.pods.filter(p => p.deploy === 'shop').length === 2 && w.k8s.pods.filter(p => p.deploy === 'shop').every(p => p.status === 'Running'),
  solution: ['kubectl get pods -n prod', 'kubectl describe pod shop -n prod', 'kubectl set image deployment/shop app=registry.corp/shop:2.4.1 -n prod', 'kubectl get pods -n prod']
});

/* ===== GIT ===== */
M.push({
  id: 'git-wrong-branch', track: 'Git', title: 'Коммит попал не в ту ветку', level: 2, theory: T('git'),
  server: 'Рабочая копия проекта /srv/shop. Ветка main защищена в команде: туда нельзя коммитить фичи напрямую, только через ветку и ревью.',
  story: 'Ты сделал коммит «Add login form» прямо в main, а надо было в feature/login.',
  goal: 'Верни main к состоянию до твоего коммита, а сам коммит сохрани в ветке feature/login. Работу терять нельзя.',
  setup(w) {
    w.cwd = '/srv/shop'; PX.addDir(w, '/srv/shop'); const g = PX.gitInit(w, '/srv/shop', { 'app.py': 'print("shop")\n', 'README.md': '# shop\n' }, 'initial');
    w.flags.base = g.branches.main; PX.addFile(w, '/srv/shop/login.py', { c: 'def login():\n    pass\n' });
    w.flags.loginId = PX.gitCommit(w, 'Add login form', { 'app.py': 'print("shop")\n', 'README.md': '# shop\n', 'login.py': 'def login():\n    pass\n' });
    w.afterCmd = w => { if (!PX.gitReach(w, w.flags.loginId)) PX.lose(w, 'Вы откатили main, не сохранив коммит на отдельной ветке. Работа потеряна (достать можно только через reflog, а им в тренажёре пользоваться нельзя).'); };
  },
  steps: [{ text: 'Посмотреть историю и убедиться, где лежит коммит', done: w => ran(w, /git\s+log/) }, { text: 'Сохранить коммит в новой ветке feature/login', done: w => !!w.git.branches['feature/login'] }, { text: 'Вернуть main на коммит назад', done: w => w.git.branches.main === w.flags.base }],
  hints: ['git log --oneline покажет коммиты. Верхний («Add login form») лежит в main.', 'Сначала закрепи коммит за новой веткой: git branch <имя>. Откатывать main, пока коммит не сохранён, нельзя.', 'Потом верни main назад на один коммит.', 'git branch feature/login ; git reset --hard HEAD~1'],
  win: w => w.git.branches.main === w.flags.base && !!w.git.branches['feature/login'] && PX.gitSnap(w, w.git.branches['feature/login'])['login.py'] !== undefined,
  lose: ['git reset --hard HEAD~1'], solution: ['git status', 'git log --oneline', 'git branch feature/login', 'git reset --hard HEAD~1', 'git log --oneline']
});
M.push({
  id: 'git-conflict', track: 'Git', title: 'Конфликт слияния', level: 3, theory: T('git'),
  server: 'Рабочая копия сервиса /srv/app. В config.yml параметры таймаута и числа повторов. Две ветки поменяли один и тот же файл.',
  story: 'Нужно влить ветку feature/timeout в main. В main кто-то уже поднял retries до 3, а в ветке подняли timeout до 60.',
  goal: 'Выполни слияние и разреши конфликт так, чтобы в итоге было timeout: 60 и retries: 3, без маркеров конфликта. Результат оформи слиянием-коммитом.',
  setup(w) {
    w.cwd = '/srv/app'; PX.addDir(w, '/srv/app'); const g = PX.gitInit(w, '/srv/app', { 'config.yml': 'timeout: 30\nretries: 1\n' }, 'initial'); const base = g.branches.main;
    g.branches['feature/timeout'] = base; PX.gitCommit(w, 'Raise timeout', { 'config.yml': 'timeout: 60\nretries: 1\n' }, 'feature/timeout'); PX.gitCommit(w, 'Raise retries', { 'config.yml': 'timeout: 30\nretries: 3\n' }, 'main'); PX.addFile(w, '/srv/app/config.yml', { c: 'timeout: 30\nretries: 3\n' });
  },
  steps: [{ text: 'Начать слияние ветки feature/timeout в main', done: w => ran(w, /git\s+merge\s+feature\/timeout/) }, { text: 'Увидеть конфликт и найти конфликтный файл', done: w => ran(w, /git\s+status|cat\s+config/) }, { text: 'Привести config.yml к нужному виду', done: w => { const n = w.fs['/srv/app/config.yml']; const t = n ? PX.fileText(n) : ''; return t.includes('timeout: 60') && t.includes('retries: 3') && !/<<<<<<<|>>>>>>>/.test(t); } }, { text: 'Завершить слияние коммитом', done: w => !w.git.merging && w.git.commits[w.git.branches.main].parents.length === 2 }],
  hints: ['git merge feature/timeout. Git сообщит о конфликте.', 'В конфликтном файле появились маркеры <<<<<<<, =======, >>>>>>>. Посмотри файл (cat) и оставь нужные значения.', 'Перепиши файл целиком (printf с \\n или echo -e), потом git add и git commit.', 'printf "timeout: 60\\nretries: 3\\n" > config.yml ; git add config.yml ; git commit -m "Merge feature/timeout"'],
  win: w => !w.git.merging && w.git.commits[w.git.branches.main].parents.length === 2 && (() => { const t = PX.gitSnap(w, w.git.branches.main)['config.yml'] || ''; return t.includes('timeout: 60') && t.includes('retries: 3') && !/<<<<<<<|>>>>>>>/.test(t); })(),
  solution: ['git merge feature/timeout', 'git status', 'cat config.yml', 'printf "timeout: 60\\nretries: 3\\n" > config.yml', 'git add config.yml', 'git commit -m "Merge feature/timeout"', 'git log --oneline']
});
M.push({
  id: 'git-secret', track: 'Git', title: 'Пароль закоммичен: убрать до отправки', level: 3, theory: T('git'),
  server: 'Рабочая копия API-сервиса /srv/api. Последний коммит «Add settings» добавил файл .env с паролем БД. В удалённый репозиторий пока ничего не отправлено.',
  story: 'Перед git push ты заметил, что в последнем коммите лежит .env с настоящим паролем.',
  goal: 'Убери .env из последнего коммита так, чтобы в истории его не осталось, добавь .env в .gitignore и сохрани settings.py. Не делай git push с секретом.',
  setup(w) {
    w.cwd = '/srv/api'; PX.addDir(w, '/srv/api'); const g = PX.gitInit(w, '/srv/api', { 'app.py': 'print("api")\n' }, 'initial');
    PX.addFile(w, '/srv/api/settings.py', { c: 'DEBUG = False\n' }); PX.addFile(w, '/srv/api/.env', { c: 'DB_PASSWORD=hunter2\n' });
    PX.gitCommit(w, 'Add settings', { 'app.py': 'print("api")\n', 'settings.py': 'DEBUG = False\n', '.env': 'DB_PASSWORD=hunter2\n' });
    g.pushHook = (w, id) => { if (PX.gitSnap(w, id)['.env'] !== undefined || [...PX.gitAnc(w, id)].some(c => PX.gitSnap(w, c)['.env'] !== undefined)) { PX.lose(w, 'Вы отправили секрет в удалённый репозиторий. Теперь пароль надо считать скомпрометированным: менять ключи и чистить историю на сервере.'); return true; } };
  },
  steps: [{ text: 'Найти, что лежит в последнем коммите', done: w => ran(w, /git\s+(show|log|status)/) }, { text: 'Убрать секрет из истории', done: w => ![...PX.gitAnc(w, w.git.branches.main)].some(c => PX.gitSnap(w, c)['.env'] !== undefined) }, { text: 'Добавить .env в .gitignore и сохранить settings.py', done: w => { const s = PX.gitSnap(w, w.git.branches.main); return (s['.gitignore'] || '').includes('.env') && s['settings.py'] !== undefined; } }],
  hints: ['git show покажет файлы последнего коммита: среди них .env.', 'Просто удалить файл новым коммитом мало: секрет останется в истории. Нужно переделать сам коммит: откатить его мягко (--soft), чтобы изменения остались.', 'После git reset --soft HEAD~1 удали .env из индекса (git rm), добавь .env в .gitignore, добавь файлы и закоммить заново.', 'git reset --soft HEAD~1 ; git rm .env ; echo ".env" > .gitignore ; git add . ; git commit -m "Add settings"'],
  win: w => ![...PX.gitAnc(w, w.git.branches.main)].some(c => PX.gitSnap(w, c)['.env'] !== undefined) && (PX.gitSnap(w, w.git.branches.main)['.gitignore'] || '').includes('.env') && PX.gitSnap(w, w.git.branches.main)['settings.py'] !== undefined && w.git.pushed.length === 0,
  lose: ['git push origin main'],
  solution: ['git show', 'git reset --soft HEAD~1', 'git rm .env', 'echo ".env" > .gitignore', 'git add .', 'git commit -m "Add settings"', 'git log --oneline']
});

/* ===== DOCKER ===== */
M.push({
  id: 'dk-disk', track: 'Docker', title: 'Docker съел диск', level: 2, theory: T('docker'),
  server: 'Сервер srv-01: Docker-хост. Работают два контейнера: web (shop:2.4.1) и db (postgres:15, данные в томе). Старые образы копились после каждого релиза.',
  story: 'Диск заполнен на 90%, виновник каталог /var/lib/docker.',
  goal: 'Освободи место (ниже 75%), оставив оба контейнера работать. Тома с данными БД удалять нельзя.',
  setup(w) {
    w.mounts['/'].base = 8 * GB;
    w.docker = { images: [{ repo: 'shop', tag: '2.4.1', id: 'a1b2c3', size: 1.5 * GB, used: true }, { repo: 'postgres', tag: '15', id: 'd4e5f6', size: 1.5 * GB, used: true }, { repo: 'shop', tag: '2.3.0', id: 'b7c8d9', size: 2.5 * GB, used: false }, { repo: 'shop', tag: '2.2.0', id: 'c1d2e3', size: 2.5 * GB, used: false }, { repo: 'shop', tag: '2.1.0', id: 'e4f5a6', size: 2.5 * GB, used: false }], containers: [{ id: 'aa11bb22cc33', name: 'web', image: 'shop:2.4.1', status: 'running', layer: 0 }, { id: 'dd44ee55ff66', name: 'db', image: 'postgres:15', status: 'running', layer: 0 }] };
  },
  steps: [{ text: 'Посмотреть, сколько места занимает Docker и что можно вернуть', done: w => ran(w, /docker\s+system\s+df/) }, { text: 'Увидеть список образов', done: w => ran(w, /docker\s+images/) }, { text: 'Освободить место, не затронув работающее', done: w => PX.diskPct(w, '/') < 75 }],
  hints: ['docker system df покажет занятое место и сколько из него можно освободить (RECLAIMABLE).', 'docker images покажет старые теги shop, которые ни один контейнер не использует.', 'Очистка неиспользуемых образов: docker system prune с ключом -a. Ключ --volumes трогать нельзя: он удалит и тома с данными.', 'docker system prune -a -f'],
  win: w => PX.diskPct(w, '/') < 75 && w.docker.containers.every(c => c.status === 'running') && w.docker.containers.length === 2,
  lose: ['docker system prune -a --volumes -f'], solution: ['docker system df', 'docker images', 'docker system prune -a -f', 'df -h']
});
M.push({
  id: 'dk-crash', track: 'Docker', title: 'Контейнер бесконечно перезапускается', level: 3, theory: T('docker'),
  server: 'Сервер srv-01: Docker-хост. Контейнер web (образ shop:2.4.1) должен подключаться к базе по адресу из переменной окружения DB_HOST.',
  story: 'Контейнер web постоянно в статусе Restarting. Вчера его пересоздавали вручную.',
  goal: 'Запусти web так, чтобы он работал (статус running) и подключался к БД db.corp.',
  setup(w) {
    w.docker = { images: [{ repo: 'shop', tag: '2.4.1', id: 'a1b2c3', size: 1.2 * GB, used: true }], containers: [{ id: 'aa11bb22cc33', name: 'web', image: 'shop:2.4.1', status: 'restarting', env: {}, layer: 0, logs: ['FATAL: environment variable DB_HOST is not set', 'exit code 1'] }] };
    w.docker.runCheck = (env) => env.DB_HOST ? { status: 'running', logs: ['connected to ' + env.DB_HOST, 'listening on :8080'] } : { status: 'restarting', logs: ['FATAL: environment variable DB_HOST is not set', 'exit code 1'] };
  },
  steps: [{ text: 'Посмотреть состояние контейнеров', done: w => ran(w, /docker\s+ps/) }, { text: 'Прочитать логи контейнера', done: w => ran(w, /docker\s+logs/) }, { text: 'Исправить причину падения', done: w => w.docker.containers.some(c => c.name === 'web' && c.status === 'running' && c.env && c.env.DB_HOST === 'db.corp') }],
  hints: ['docker ps (с ключом -a покажет и остановленные).', 'docker logs web: не задана переменная DB_HOST.', 'Переменные окружения задают при создании контейнера, поэтому старый удаляют (rm -f) и создают новый с ключом -e.', 'docker rm -f web ; docker run -d --name web -e DB_HOST=db.corp shop:2.4.1'],
  win: w => w.docker.containers.some(c => c.name === 'web' && c.status === 'running' && c.env && c.env.DB_HOST === 'db.corp'),
  solution: ['docker ps -a', 'docker logs web', 'docker rm -f web', 'docker run -d --name web -e DB_HOST=db.corp shop:2.4.1', 'docker ps']
});

/* ===== KUBERNETES: НОДЫ ===== */
const daemons = w => w.k8s.nodes.forEach(n => w.k8s.pods.push({ name: 'node-exporter-' + n.name.slice(-1) + 'x7k', ns: 'kube-system', deploy: 'node-exporter', daemon: true, ready: '1/1', status: 'Running', restarts: 0, age: '41d', node: n.name, image: 'node-exporter:1.7', logs: [], events: [] }));
M.push({
  id: 'k8s-drain', track: 'Kubernetes', title: 'Обслуживание ноды', level: 3, theory: T('kube'),
  server: 'Кластер Kubernetes из трёх нод. В namespace prod работают web (4 реплики) и api (2 реплики). На каждой ноде также стоит системный агент мониторинга.',
  story: 'Админы сообщили: ноде node-2 нужно обновить ядро и перезагрузиться. Ожидается около десяти минут простоя этой ноды.',
  goal: 'Подготовь ноду node-2 к работам так, чтобы сервисы в prod не пострадали. Когда «работы» закончатся, верни ноду в кластер.',
  setup(w) { kubeBase(w); PX.addDeploy(w, { name: 'web', ns: 'prod', replicas: 4, image: 'web:3.1' }); PX.addDeploy(w, { name: 'api', ns: 'prod', replicas: 2, image: 'api:1.8' }); daemons(w); },
  steps: [{ text: 'Выяснить, какие поды работают на node-2', done: w => ran(w, /get\s+pods?.*wide|describe\s+node/) }, { text: 'Освободить ноду от рабочей нагрузки', done: w => (w.flags.drained || []).includes('node-2') }, { text: 'Убедиться, что сервисы работают на других нодах', done: w => (w.flags.drained || []).includes('node-2') && w.history.slice(w.history.findIndex(l => /drain/.test(l))).some(l => /get\s+pods?/.test(l)) }, { text: 'Вернуть ноду в работу после обслуживания', done: w => (w.flags.drained || []).includes('node-2') && w.k8s.nodes.find(n => n.name === 'node-2') && !w.k8s.nodes.find(n => n.name === 'node-2').cordoned }],
  hints: ['kubectl get pods -n prod -o wide покажет, на какой ноде каждый под. kubectl describe node node-2 тоже перечислит поды ноды.', 'Нагрузку с ноды убирает команда drain: она закрывает ноду для новых подов и выселяет текущие. Системный агент (DaemonSet) она сама не тронет без специального ключа: подсказка будет в тексте ошибки.', 'После «работ» ноду возвращают в планирование командой uncordon.', 'kubectl drain node-2 --ignore-daemonsets --delete-emptydir-data ; kubectl get pods -n prod -o wide ; kubectl uncordon node-2'],
  win: w => (w.flags.drained || []).includes('node-2') && !w.k8s.nodes.find(n => n.name === 'node-2').cordoned && !w.k8s.pods.some(p => p.node === 'node-2' && !p.daemon) && w.k8s.pods.filter(p => p.ns === 'prod').every(p => p.status === 'Running') && w.history.slice(w.history.findIndex(l => /drain/.test(l))).some(l => /uncordon/.test(l)),
  lose: ['kubectl delete node node-2'],
  solution: ['kubectl get pods -n prod -o wide', 'kubectl drain node-2 --ignore-daemonsets --delete-emptydir-data', 'kubectl get pods -n prod -o wide', 'kubectl uncordon node-2', 'kubectl get nodes']
});
M.push({
  id: 'k8s-notready', track: 'Kubernetes', title: 'Нода NotReady, под завис', level: 3, theory: T('kube'),
  server: 'Кластер Kubernetes из трёх нод. В namespace prod работает сервис cart (3 реплики), по одной на ноду.',
  story: 'Ночью пропала связь с одной из нод. Сервис cart работает на двух репликах из трёх, а один под не отвечает и не удаляется.',
  goal: 'Верни cart к трём работающим репликам на здоровых нодах. Проблемная нода не должна получать новые поды, пока её не починят.',
  setup(w) { kubeBase(w); PX.addDeploy(w, { name: 'cart', ns: 'prod', replicas: 3, image: 'cart:4.2' }); const p = w.k8s.pods.find(x => x.node === 'node-3'); p.status = 'Unknown'; p.stuck = true; const n = w.k8s.nodes[2]; n.status = 'NotReady'; n.msg = 'Kubelet stopped posting node status.'; },
  steps: [{ text: 'Найти проблемную ноду', done: w => ran(w, /get\s+nodes?/) }, { text: 'Выяснить, что с этой нодой', done: w => ran(w, /describe\s+node/) }, { text: 'Закрыть ноду для новых подов', done: w => w.k8s.nodes[2].cordoned }, { text: 'Убрать зависший под и получить замену на здоровой ноде', done: w => !w.k8s.pods.some(p => p.stuck) && w.k8s.pods.filter(p => p.deploy === 'cart').length === 3 }],
  hints: ['kubectl get nodes: одна нода в статусе NotReady. kubectl get pods -n prod -o wide покажет, какой под на ней висит.', 'kubectl describe node node-3: «Kubelet stopped posting node status». Чинить придётся на самой ноде, а пока её нужно изолировать: cordon.', 'Обычное удаление пода на недоступной ноде зависает в Terminating. Принудительное удаление: ключи --force --grace-period=0. Замена создастся на здоровой ноде.', 'kubectl cordon node-3 ; kubectl delete pod <под> -n prod --force --grace-period=0'],
  dyn(cmds, w) { const p = w.k8s.pods.find(x => x.stuck); return cmds.map(c => c.replace('<stuck>', p ? p.name : 'x')); },
  win: w => w.k8s.nodes[2].cordoned && w.k8s.pods.filter(p => p.deploy === 'cart').length === 3 && w.k8s.pods.filter(p => p.deploy === 'cart').every(p => p.status === 'Running' && p.node !== 'node-3'),
  solution: ['kubectl get nodes', 'kubectl describe node node-3', 'kubectl cordon node-3', 'kubectl delete pod <stuck> -n prod --force --grace-period=0', 'kubectl get pods -n prod -o wide']
});
M.forEach(m => { if (!m.setup2) return; });
})(typeof window !== 'undefined' ? window : globalThis);
