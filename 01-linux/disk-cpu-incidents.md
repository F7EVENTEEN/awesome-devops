# Linux: диск, CPU, логи (разбор инцидентов)

## Диск занят
1. `df -h` (какая файловая система), `df -i` (inodes).
2. `du -h -d 1 /var | sort -h` и дальше вглубь.
3. Чистить, понимая, чьё это.

| Что | Как |
| --- | --- |
| Логи `/var/log` | старые удалить, `logrotate`; активный лог обнулять `: > файл` |
| Журнал systemd | `journalctl --disk-usage`; `--vacuum-size=500M` / `--vacuum-time=7d`; лимит в `/etc/systemd/journald.conf`: `SystemMaxUse` |
| Docker | `docker system df`, `docker system prune` (осторожно с `-a` и `--volumes`) |
| Кэш пакетов | `apt clean`, `yum clean all` |
| `/tmp` | старые файлы: `find /tmp -mtime +7` |
| Core-дампы | `coredumpctl list`; лимиты в `coredump.conf` |

**Нельзя:** вручную чистить `pg_wal` и каталоги данных БД, тома Docker.
**Место не вернулось:** файл удалён, но открыт процессом: `lsof +L1`, перезапустить процесс.

## Диск тормозит
`iostat -x 1`: `await` (ожидание, мс) и `%util` около 100% значат упор в диск. Кто: `iotop`, `pidstat -d 1`.

## CPU throttling (в контейнере)
Контейнер упёрся в `limits.cpu`, ядро его притормаживает. Метрики `container_cpu_cfs_throttled_periods_total` к `container_cpu_cfs_periods_total`. Для агентов логов: слишком много логов, тяжёлые парсеры, 429 от приёмника. Решение: упростить обработку, убрать шум, поднять лимит через Helm values.

## lsof
- `lsof +L1` — удалённые, но открытые файлы.
- `lsof -i :5432` — кто слушает порт.
- `lsof -p <pid>` — что открыл процесс.

## Служба не работает: logrotate
`logrotate` запускается таймером. Проверка: `systemctl list-timers`, `systemctl status logrotate.service`, `journalctl -u logrotate`, `dmesg -T | grep -i oom` (OOM killer), `logrotate -d /etc/logrotate.conf` (проверка конфига).

## OOM killer
Ядро убивает процесс при нехватке памяти. Следы: `dmesg -T | grep -i "out of memory"`, `journalctl -k`. В Kubernetes: `OOMKilled`, код выхода 137.
