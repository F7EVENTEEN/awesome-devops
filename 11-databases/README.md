# 11. Базы данных

## SQL

### JOIN
```sql
SELECT o.id, c.name FROM orders o
JOIN customers c ON c.id = o.customer_id;         -- INNER: только совпадения
-- LEFT JOIN: все строки слева + совпадения справа (иначе NULL)
```

### WHERE и HAVING, GROUP BY
`WHERE` фильтрует строки **до** группировки, `HAVING` фильтрует группы **после**.
```sql
SELECT status, COUNT(*) AS n FROM orders
WHERE created_at > now() - interval '7 days'
GROUP BY status
HAVING COUNT(*) > 10;
```

### NULL
`NULL` — «неизвестно», не равно ничему, даже другому NULL. Проверка: `IS NULL` / `IS NOT NULL`, а не `= NULL`. `COUNT(*)` считает строки, `COUNT(col)` — только не-NULL.

### Индекс
Структура для быстрого поиска (обычно B-tree). Ускоряет чтение по условию, замедляет запись и занимает место. Смотреть план: `EXPLAIN ANALYZE`.

### Транзакции и ACID
Транзакция — набор операций «всё или ничего» (`BEGIN`, `COMMIT`, `ROLLBACK`). ACID: атомарность, согласованность, изоляция, долговечность.

## PostgreSQL / Pangolin

### Что такое Pangolin?
Корпоративная СУБД Сбера, основана на PostgreSQL (форк с дополнительными функциями безопасности и эксплуатации). Базовые знания PostgreSQL применимы.

### Базовые команды
```bash
psql -h host -U user -d db
```
```
\l        список БД
\dt       таблицы
\d table  описание таблицы
\du       роли
```
```sql
SELECT * FROM pg_stat_activity;                -- активные соединения и запросы
SELECT pg_size_pretty(pg_database_size('db'));
```

### Как устроена репликация?
Потоковая (streaming): primary пишет WAL (журнал изменений), standby его получает и применяет. Standby можно использовать для чтения и как резерв при отказе (failover, в продакшене автоматизируется, например Patroni).

### Бэкапы PostgreSQL
Логические: `pg_dump` / `pg_dumpall`. Физические: `pg_basebackup` + архив WAL (позволяет восстановить на момент времени, PITR).

### VACUUM
Из-за MVCC старые версии строк не удаляются сразу. `VACUUM` / autovacuum чистит их. Без этого таблицы раздуваются.

## Oracle и RMAN

### Что такое RMAN?
Recovery Manager — штатный инструмент резервного копирования Oracle.

### Политика хранения и очистка
```
CONFIGURE RETENTION POLICY TO RECOVERY WINDOW OF 7 DAYS;   -- хранить бэкапы, достаточные для восстановления за 7 дней
CROSSCHECK BACKUP;           -- сверить каталог с реальными файлами
DELETE OBSOLETE;             -- удалить устаревшее по политике
DELETE EXPIRED BACKUP;       -- убрать записи о пропавших файлах
```
Архивные журналы (archivelog): политика удаления (`ARCHIVELOG DELETION POLICY`) не должна давать удалить то, что ещё не применено на standby.

### Ловушка «+N» в `find -mtime`
`-mtime +7` означает «старше 7 полных суток», то есть фактически от 8 суток и больше (дробные части отбрасываются). Так же возникает путаница с «хранить N+1» копий: уточняй, что именно считается.
