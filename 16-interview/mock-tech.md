# Мок-интервью: техническое (конспект)

Краткие образцовые ответы по итогам тренировочного интервью. Подробности в блоках, на которые есть ссылки. Отвечать своими словами и честно про свою роль.

## Опыт
1. **Периодические 503/404 при нескольких подах.** Service выбирает поды по меткам `selector`; если у части подов метки не совпали (например, после правки шаблона), в Endpoints попадают не все, и часть запросов уходит не туда. Проверка: `get pods --show-labels`, `describe svc`, `get endpoints`. См. [Labels и selectors](../03-kubernetes/README.md).
2. **Логи Siebel и сервисов в OpenSearch.** Файловые логи: агент (Fluent Bit/Filebeat) на сервере → OpenSearch; БД (Postgres, Oracle): Logstash с JDBC-плагином; поды: DaemonSet Fluent Bit с kubernetes-фильтром. Потеря на пиках: агент не успевал, переполнялся буфер. Исправление: больше буфер, буферизация на диск, лимиты памяти, алерты на «тишину» и на сбои агента. См. [09](../09-monitoring-logging/README.md).
3. **Preview-окружения на vCluster.** Зачем: изолированная проверка фич. Как: пуш ветки создаёт vCluster, merge удаляет. Почему vCluster, а не namespace: изоляция объектов кластерного уровня (CRD, ClusterRole, webhook) и права разработчика; для простых приложений хватило бы namespace. См. [vcluster-preview.md](../03-kubernetes/vcluster-preview.md).
4. **Пайплайн GitLab CI + werf + Helm.** build → push → security → deploy dev → promote образа → test → prod; werf собирает и деплоит с отслеживанием выката; откат `helm rollback`. См. [06](../06-cicd/README.md), [05](../05-helm-werf/README.md).
5. **sudoers.** Задача: служебной учётке выкатки дать только перезапуск сервиса и запись в каталог, без полного root. Конкретные команды, не редакторы (выход в shell). Проверка `visudo -c`, `sudo -l`. Честно про роль: формулировал требования (ЗНИ для ИБ). См. [14](../14-security/README.md).
6. **Oracle RMAN.** Диск забивался бэкапами: очистка шла после бэкапа и не выполнялась, когда бэкап падал. Политика хранения (`RECOVERY WINDOW`), `DELETE OBSOLETE`, `CONTROL_FILE_RECORD_KEEP_TIME`, `CROSSCHECK`, мониторинг места. См. [11](../11-databases/README.md).
7. **MCP-сервер и Skill для OpenSearch.** Форк готового сервера, только чтение, развёрнут на dev за VPN, skill с описанием индексов. Риски: права, аутентификация, чувствительные данные, prompt injection, нагрузка. См. [13](../13-genai/README.md).
8. **502 и 504 за nginx.** 502 — нет корректного ответа от бэкенда, 504 — не ответил вовремя. Идти по цепочке: error.log nginx → access-лог (`$upstream_addr`) → бэкенд → БД. См. [02](../02-networks/README.md).

## Kubernetes
9. **CrashLoopBackOff.** Контейнер падает и перезапускается с растущей паузой. `describe` (Last State, Exit Code, Events), `logs --previous`. Причины: ошибка приложения (1), OOMKilled (137), liveness убивает медленный старт (нужен startupProbe).
10. **Rolling update.** `maxSurge` — запас подов сверху, `maxUnavailable` — сколько может быть недоступно. Не прошёл readiness: выкат встаёт, старые поды работают, автоотката нет (`ProgressDeadlineExceeded`), откат `rollout undo`/`helm rollback`.
11. **Pending.** Под не назначен на ноду. В Events `FailedScheduling`: не хватает ресурсов, taints/селектор, не привязан PVC.
12. **ImagePullBackOff.** Не скачивается образ. Events: `401/403` (креды реестра, `imagePullSecrets`), `not found` (имя или тег), `no such host` (сеть, DNS).

Таблица ошибок и алгоритм диагностики: [03-kubernetes, Диагностика](../03-kubernetes/README.md). Вход трафика: [traffic-into-cluster.md](../03-kubernetes/traffic-into-cluster.md).
