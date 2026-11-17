# 09. Мониторинг и логи

## Мониторинг

### Метрики, логи и трейсы: в чём разница?
Метрики — числа во времени («сколько», «как быстро»). Логи — события («что произошло»). Трейсы — путь одного запроса через сервисы (Jaeger). Вместе — наблюдаемость (observability).

### Что такое четыре золотых сигнала?
Latency (задержка), traffic (нагрузка), errors (ошибки), saturation (насыщение ресурсов). Базовый набор метрик для любого сервиса.

### Как работает Prometheus?
Pull-модель: Prometheus **сам ходит** по расписанию на эндпоинты `/metrics` и забирает метрики (не сервисы отправляют ему). Данные хранит в своей базе временных рядов, запросы пишутся на PromQL, алерты отправляет Alertmanager.
```promql
100 - avg by(instance)(rate(node_cpu_seconds_total{mode="idle"}[5m])) * 100   # загрузка CPU
```

### Что такое exporter?
Небольшая программа, которая собирает метрики у того, что само не умеет отдавать их в формате Prometheus, и выставляет на `/metrics`. Примеры: `node_exporter` (на каждом Linux-сервере: CPU, память, диск, сеть, порт 9100), `kube-state-metrics` (состояние объектов Kubernetes), cAdvisor (контейнеры, встроен в kubelet), `blackbox_exporter` (проверка URL, портов, срока TLS), postgres_exporter, kafka_exporter.

### Что делать с короткоживущими задачами (cron-job)?
Prometheus может не успеть опросить такую задачу. Для этого есть **Pushgateway**: задача один раз отправляет в него результат, а Prometheus опрашивает Pushgateway.

### Как собирать метрики в Kubernetes?
Обычно чарт `kube-prometheus-stack` (Prometheus Operator, Grafana, Alertmanager, экспортёры). `node_exporter` работает как DaemonSet. Что собирать, описывается объектом оператора:
```yaml
apiVersion: monitoring.coreos.com/v1
kind: ServiceMonitor
metadata: {name: myapp}
spec:
  selector: {matchLabels: {app: myapp}}   # какие Service мониторить
  endpoints:
  - port: metrics
    interval: 30s
```
Для обычных серверов:
```yaml
scrape_configs:
  - job_name: node
    static_configs:
      - targets: ['host1:9100', 'host2:9100']
```

### Что такое Alertmanager и что за «null receiver» и Watchdog?
Alertmanager принимает алерты от Prometheus, группирует, подавляет, маршрутизирует (в чат, почту). В `kube-prometheus-stack` по умолчанию есть получатель `null`, который выбрасывает служебные алерты: **Watchdog** (горит всегда, проверка, что цепочка алертинга жива) и **InfoInhibitor**. Если сделать реальный канал основным и убрать маршрут в `null`, они сыплются в чат (спам). Решение: оставить Watchdog/InfoInhibitor в `null`, в реальный канал слать `severity=~"warning|critical"`, настроить `group_by`, `group_wait`, `repeat_interval`.

### Что такое VictoriaMetrics?
База временных рядов, совместимая с Prometheus: компактнее хранит, быстрее, подходит для долгого хранения и больших объёмов. Компоненты: `vmagent` (сбор и отправка), `vmalert` (алерты), кластерная версия делится на `vminsert` / `vmselect` / `vmstorage`. Схема: экспортёры → Prometheus или vmagent → `remote_write` → VictoriaMetrics → Grafana.
```yaml
remote_write:
  - url: http://vm:8428/api/v1/write
```

### Что такое Zabbix и чем отличается от Prometheus?
Zabbix — классический мониторинг хостов: сервер, БД, агенты (`zabbix-agent`), прокси. Агент **пассивный** (сервер опрашивает, порт 10050) или **активный** (агент сам отправляет, порт 10051). Сущности: host, item (метрика), trigger (условие проблемы), template (набор для типа хоста). Сильнее в классической инфраструктуре и сети (SNMP), Prometheus — в динамике и Kubernetes. Zabbix предназначен для метрик, а не для центрального хранения логов.
```ini
# zabbix_agentd.conf
Server=10.0.0.5
ServerActive=10.0.0.5
Hostname=app-01
```

### Зачем столько систем?
Они решают разные задачи и появились исторически: Zabbix для серверов и сети, Prometheus для приложений и Kubernetes, VictoriaMetrics как долгое хранилище, Grafana для графиков.

## Логи

### Как устроен ELK / OpenSearch?
**E**lasticsearch (хранение и поиск), **L**ogstash (обработка потока), **K**ibana (интерфейс); OpenSearch — форк Elasticsearch с Dashboards вместо Kibana. Сборщики на хостах: Beats или Fluent Bit. Поток:
`логи приложения → Fluent Bit/Filebeat → (Kafka) → Logstash → Elasticsearch/OpenSearch → Kibana/Dashboards`

### Как выглядит конвейер Logstash?
```ruby
input  { beats { port => 5044 } }
filter {
  grok { match => { "message" => "%{TIMESTAMP_ISO8601:ts} %{LOGLEVEL:level} %{GREEDYDATA:msg}" } }
  date { match => ["ts", "ISO8601"] }
}
output { elasticsearch { hosts => ["http://es:9200"] index => "app-%{+YYYY.MM.dd}" } }
```
`grok` разбирает строку на поля по шаблону.

### Как собирают логи в Kubernetes?
Fluent Bit как DaemonSet читает `/var/log/containers/*.log`, добавляет метаданные (под, namespace, лейблы) и отправляет дальше.
```ini
[INPUT]
    Name   tail
    Path   /var/log/containers/*.log
    multiline.parser docker, cri
    Tag    kube.*
    storage.type filesystem      # дисковая буферизация
[FILTER]
    Name   kubernetes
    Match  kube.*
[OUTPUT]
    Name   opensearch
    Match  *
    Host   opensearch
    Port   9200
    Index  app-logs
```

### Зачем multiline и дисковая буферизация?
Стектрейс занимает много строк, а парсер считает каждую отдельной записью: multiline-правило (новая запись начинается со строки с датой) склеивает их. Дисковая буфер нужен, чтобы при недоступном приёмнике логи копились на диске, а не терялись из памяти.

### Как могут теряться логи «тихо»?
Переполнение буфера в памяти, ротация файла во время чтения, ошибка парсера на нестандартной строке, отказ приёма (HTTP 429 при перегрузке, конфликт типов поля — документ отклоняется). Как проверять: сравнить число строк в файле и в индексе, посмотреть метрики сборщика (повторы, отброшенное), логи Logstash и ответы OpenSearch, поставить алерт на «тишину» от источника.

### Что значит 429 и зачем буфер и лимиты памяти агента?
`429` — OpenSearch не успевает принимать (очередь записи `thread_pool.write` переполнена, в логах `bulk rejected`). При заполнении диска (~95%) индексы переходят в read-only и запись отклоняется (`403 cluster_block_exception`). Агент (Fluent Bit/Filebeat) повторяет отправку; если повторы кончились или буфер переполнился, логи теряются. **Буфер** — зал ожидания, который сглаживает пики (в памяти или на диске; на диске надёжнее). **Лимит памяти пода агента** (`resources.limits.memory`) нужен, чтобы агента не убили за превышение (OOMKilled) вместе с буфером в памяти; в Fluent Bit буфер ограничивают `Mem_Buf_Limit` и включают `storage.type filesystem`. Лимиты OpenSearch (heap Java, диск) это отдельная настройка принимающей стороны.

**Логи подов:** контейнер пишет в stdout, рантайм складывает файлы в `/var/log/containers/` на ноде, **DaemonSet** с Fluent Bit читает их (`tail`), добавляет метаданные (namespace, pod, labels) через kubernetes-фильтр и шлёт в OpenSearch. Логи из БД забирает Logstash с JDBC-плагином (поллинг по ключу).

**Алерты на «тишину» и сбои сборки:** (1) OpenSearch Alerting: монитор считает записи сервиса за последние N минут, ноль — уведомление; (2) Prometheus + Alertmanager по метрикам агента (повторы, отброшенные записи, размер очереди) и по перезапускам/OOMKilled подов. Лучше оба.

### Основы Elasticsearch/OpenSearch?
Индекс делится на **шарды**, у каждого есть **реплики**. **ILM/ISM** (Index Lifecycle / State Management) задаёт ротацию и срок хранения. Статус кластера: green (всё в порядке), yellow (нет реплик), red (потеряны основные шарды).
```
GET _cluster/health
GET _cat/indices?v
GET _cat/shards?v
```
Типичные проблемы: кончилось место (при watermark индексы переходят в read-only), unassigned shards, многострочные стектрейсы разрезаются.
