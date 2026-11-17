# 03. Kubernetes

## Архитектура

### Из каких компонентов состоит кластер?
**Control plane** (мастер-ноды): `kube-apiserver` (единая точка входа, всё общение идёт через него), `etcd` (база состояния кластера), `scheduler` (выбирает ноду для пода), `controller-manager` (контроллеры, приводящие состояние к желаемому).
**Worker-ноды:** `kubelet` (запускает поды на своей ноде), `kube-proxy` (правила для Service), container runtime (containerd, CRI-O).

### Что происходит при `kubectl apply -f deployment.yaml`?
1. apiserver: аутентификация → авторизация → валидация → запись в etcd.
2. Deployment-контроллер создаёт ReplicaSet.
3. ReplicaSet-контроллер создаёт объекты Pod (пока без ноды).
4. Scheduler выбирает ноду и записывает её в `spec.nodeName` пода.
5. kubelet этой ноды видит свой под (сам смотрит через apiserver, это pull, а не push) и через runtime запускает контейнеры.

**Ловушка:** scheduler не «отдаёт» под kubelet'у, он только записывает `nodeName`.

### Как поды на разных нодах достучатся друг до друга?
За это отвечает CNI-плагин (Calico, Flannel, Cilium). Каждой ноде выдаётся диапазон адресов для подов, а CNI настраивает доставку пакетов между нодами: через оверлей (инкапсуляция, например VXLAN) или обычной маршрутизацией (BGP). Service находится поверх этого и без такой сети не работает.

## Объекты

### Pod, ReplicaSet, Deployment, StatefulSet, DaemonSet, Job, CronJob?
- **Pod** — минимальная единица, один или несколько контейнеров с общей сетью.
- **ReplicaSet** — держит заданное число копий пода (обычно управляется Deployment'ом).
- **Deployment** — stateless-приложения: обновления, откаты.
- **StatefulSet** — stateful-приложения: стабильные имена (`db-0`, `db-1`), свой PVC на каждый под, упорядоченный запуск.
- **DaemonSet** — по одному поду на каждой ноде (экспортёры, сборщики логов).
- **Job** — разовая задача до успешного завершения. **CronJob** — Job по расписанию.

### Как обновляется Deployment? Что по умолчанию?
Стратегия `RollingUpdate` (по умолчанию): новые поды поднимаются, старые убираются постепенно. Альтернатива `Recreate`: все старые убиваются, потом поднимаются новые (с простоем).

Параметры считаются от желаемого числа реплик (по умолчанию оба 25%):
- `maxSurge`: сколько подов **сверх** нормы можно создать во время выката;
- `maxUnavailable`: сколько подов может быть **недоступно**.

Пример при 4 репликах и `maxSurge: 1, maxUnavailable: 0`: подов не больше 5, доступных всегда минимум 4. Создаётся 1 новый, ждём его readiness, удаляем 1 старый, повторяем (выкат без простоя).

**Если новая версия не проходит readiness:** выкат останавливается, новый под висит `0/1` и не получает трафик, старые продолжают работать. Сам Kubernetes **не откатывает**: через `progressDeadlineSeconds` (по умолчанию 600 с) Deployment получает `ProgressDeadlineExceeded`. Заметить: `kubectl rollout status deployment/X`, `get pods` (READY 0/1), `describe pod` (`Readiness probe failed`); в CI падает `helm --wait`/werf. Откат: `kubectl rollout undo deployment/X` или `helm rollback` (`helm --atomic` откатывает сам).

### Сколько старых ревизий хранится для отката?
`revisionHistoryLimit`, по умолчанию 10 (старые ReplicaSet'ы с нулём подов). Откат: `kubectl rollout undo deployment/x`.

### А у StatefulSet есть rolling update?
Да, `updateStrategy: RollingUpdate` по умолчанию: поды обновляются по одному в обратном порядке (с большего индекса к меньшему). Есть `partition` (обновить только поды с индексом ≥ N) и `OnDelete` (обновлять вручную, удаляя поды).

### Чем отличаются blue/green и canary?
**Blue/green** — две полные копии (старая и новая), трафик переключается разом. **Canary** — новая версия получает малую долю трафика, постепенно увеличивается. Rolling update — это третий вариант, замена подов по одному без явного разделения трафика.

## Labels и selectors

### Для чего нужны labels и selectors?
Labels — пары ключ-значение на объектах. Selector по ним связывает объекты: Service находит свои поды, Deployment — свои поды (через ReplicaSet).

### Что такое `matchLabels` и `matchExpressions`?
`matchLabels` — точное совпадение всех перечисленных меток (И). `matchExpressions` — условия: `In`, `NotIn`, `Exists`, `DoesNotExist` (в частности, можно выразить ИЛИ через `In` с несколькими значениями).

### Должен ли selector Deployment совпадать с labels шаблона пода?
Да: `spec.selector` должен выбирать поды из `spec.template.metadata.labels`, иначе Deployment не примет объект. Имя Deployment ни на что не влияет. `spec.selector` у Deployment после создания **изменить нельзя**.

### Периодические 503/404 при нескольких подах. Что проверить?
`kubectl get endpoints <svc>`: в списке могут быть поды, которых там быть не должно (например, фоновые консьюмеры с теми же лейблами). Исправление: добавить разделяющий лейбл (`component: api` / `component: consumer`) и включить его в selector Service и Deployment.
```bash
kubectl get pods --show-labels
kubectl get pods -l app=backend
kubectl get endpoints <svc>
```

## Service и сеть

### Зачем нужен Service?
IP подов эфемерны (пересоздаются). Service даёт стабильный виртуальный адрес и DNS-имя и балансирует трафик по подходящим подам (выбор по selector).

### Какие бывают типы Service?
- **ClusterIP** (по умолчанию) — виртуальный IP только внутри кластера.
- **NodePort** — ClusterIP + порт (30000–32767) на каждой ноде.
- **LoadBalancer** — NodePort + внешний балансировщик (создаёт облако через cloud-controller-manager; на bare metal нужен MetalLB или аналог).
- **Headless** (`clusterIP: None`) — без виртуального IP, DNS возвращает адреса подов (нужно StatefulSet'ам).
- **ExternalName** — DNS-псевдоним на внешнее имя.
Типы вложены: LoadBalancer включает NodePort, NodePort включает ClusterIP.

### Где «живёт» Service и кто пересылает трафик?
Service — объект API, а не процесс. Виртуальный IP не привязан к интерфейсу, поэтому `ping` на ClusterIP не отвечает. Контроллер (endpoint slice) ведёт список готовых подов (Endpoints/EndpointSlice), а `kube-proxy` на каждой ноде программирует правила ядра (iptables, IPVS, nftables), которые подменяют виртуальный адрес на адрес пода. Сам трафик ни через kube-proxy, ни через контроллеры не идёт, пакеты обрабатывает ядро ноды-отправителя.

### Что такое Ingress и Ingress controller?
**Ingress** — объект с правилами маршрутизации по домену и пути. **Ingress controller** (nginx, HAProxy) — поды, которые читают эти правила и реально проксируют трафик. Без контроллера Ingress ничего не делает. Контроллер шлёт трафик напрямую на адреса подов (из Endpoints), минуя ClusterIP. Обычно один контроллер на кластер обслуживает много приложений, стоит на отдельных нодах, а перед ним внешний балансировщик.

```yaml
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: app
spec:
  ingressClassName: nginx
  tls:
  - hosts: [app.example.com]
    secretName: app-tls
  rules:
  - host: app.example.com
    http:
      paths:
      - path: /
        pathType: Prefix
        backend:
          service:
            name: app
            port: {number: 80}
```

### Что такое Gateway API?
Более новая и выразительная замена Ingress: `GatewayClass` / `Gateway` / `HTTPRoute`, с разделением ролей (инфраструктура и приложения). Подробный разбор с манифестами по строкам, схемой входа трафика, HAProxy, VIP и NAT: [Как трафик попадает в кластер](traffic-into-cluster.md). Preview-окружения на vCluster: [vcluster-preview.md](vcluster-preview.md).

### Как вывести приложение наружу без Ingress?
NodePort, LoadBalancer, hostNetwork или внешний балансировщик напрямую на ноды. Ingress удобнее для множества HTTP-сервисов за одним входом.

### Как работает DNS внутри кластера?
`<service>.<namespace>.svc.cluster.local`. Внутри одного namespace достаточно короткого имени `<service>`.

## Пробы и ресурсы

### Чем отличаются liveness, readiness и startup пробы?
- **liveness** — «жив ли процесс». При провале kubelet перезапускает контейнер.
- **readiness** — «готов ли принимать трафик». При провале под убирается из Service, но не перезапускается.
- **startup** — даёт время на долгий старт, пока она не прошла, остальные пробы не работают.
Все работают постоянно по `periodSeconds`. Способы проверки: `httpGet`, `tcpSocket`, `exec`.

### Почему liveness не должна проверять базу данных?
Если БД притормозила, liveness упадёт у всех реплик сразу, kubelet перезапустит все поды приложения, а при старте они создадут всплеск подключений и добьют БД. Зависимости (БД, кэш, очереди) проверяются в readiness, тогда поды просто временно выводятся из балансировки.

### Что такое requests и limits?
`requests` — гарантированный минимум, по нему scheduler выбирает ноду. `limits` — потолок: CPU сверх лимита приводит к троттлингу, память сверх лимита — к `OOMKilled`.

### Какие бывают QoS-классы?
`Guaranteed` (requests = limits у всех контейнеров), `Burstable`, `BestEffort` (ничего не задано). При нехватке памяти на ноде первыми вытесняются `BestEffort`.

## Конфигурация

### ConfigMap и Secret: чем отличаются, как попадают в под?
ConfigMap — несекретная конфигурация, Secret — чувствительные данные (хранится в base64, это не шифрование: защита через RBAC и шифрование etcd). В под попадают: переменными окружения (`env`, `envFrom`; не обновляются без рестарта), томом (файлы, обновляются без рестарта с задержкой), аргументами команды.

## Диагностика

### Универсальный алгоритм для любой ошибки пода
1. `kubectl get pod X`: статус и число `RESTARTS`.
2. `kubectl describe pod X`: смотреть **Events** внизу (причина обычно написана прямо) и `Last State` (`Reason`, `Exit Code`).
3. Если контейнер падал: `kubectl logs X --previous` (логи упавшего запуска, `-c` для нужного контейнера).
4. `kubectl get events --sort-by=.lastTimestamp`.

### Таблица базовых ошибок
| Статус | Что значит | Как отличить (в `describe`) | Лечение |
|---|---|---|---|
| **CrashLoopBackOff** | контейнер стартует, падает, перезапускается с растущей паузой (до 5 мин). Симптом, не причина | `Exit Code`, `logs --previous` | по причине (ниже) |
| **Pending** | под принят, но **не назначен на ноду** (не стартовал) | Events: `FailedScheduling` и причина | см. ниже |
| **ImagePullBackOff / ErrImagePull** | не может скачать образ | Events: `403/401`, `not found`, `no such host` | исправить имя/тег образа, `imagePullSecrets` (креды реестра), сеть до реестра |
| **OOMKilled** | убит за превышение `limits.memory` | `Reason: OOMKilled`, `Exit Code: 137` | поднять лимит **через Helm values** (не `kubectl edit`), искать утечку, для Java учесть кучу и память вне кучи |
| **CreateContainerConfigError** | нет ConfigMap/Secret или ключа в нём | Events | создать объект/ключ |
| **Evicted** | нехватка памяти или диска на ноде | Events ноды | освободить ресурсы, проверить requests |
| **Running, но 0/1 Ready** | не проходит readiness | `Readiness probe failed` | чинить приложение/пробу |
| **Terminating (завис)** | finalizer, недоступная нода | `describe` | убрать finalizer, проверить ноду |

**Причины CrashLoopBackOff:** ошибка приложения при старте (`Exit Code 1`, нет env/конфига, не подключилось к БД), `OOMKilled` (137), **liveness-проба убивает** медленное приложение (в Events `Liveness probe failed`; лечится `startupProbe` или `initialDelaySeconds`), неверная команда запуска (127), нет прав на файлы (в OpenShift из-за случайного UID).

**Причины Pending (в Events `FailedScheduling`):** `Insufficient cpu/memory` (requests больше свободного, уменьшить или добавить ноды); `untolerated taint` / `didn't match node selector` (метки, taints, affinity: toleration или правка селектора); `unbound PersistentVolumeClaim` (нет тома или StorageClass). Если превышена `ResourceQuota` namespace, под не создаётся вовсе (ошибка в событиях ReplicaSet).

**Коды выхода:** `0` нормально, `1` ошибка приложения, `127` команда не найдена, `137` SIGKILL (обычно OOM), `143` SIGTERM (корректная остановка).

**OOMKilled и Java:** `OOMKilled` это убийство контейнера системой (cgroup), `OutOfMemoryError` это ошибка внутри JVM. Лимит контейнера должен быть больше кучи (`-Xmx`/`MaxRAMPercentage`) с запасом. Если память растёт до потолка, подъём лимита лишь отсрочит падение (утечка).

### Зависимости при диагностике
После пода проверять Service, Endpoints, ConfigMap, Secret, PVC.

### Рост RAM на master-ноде. Что может быть?
Например, apiserver накопил множество Event-объектов из-за дублирующихся ревизий CronJob. Проверка: `kubectl get events -A | wc -l`.

## Операторы

### Что такое оператор?
Программа в поде, которая выполняет работу администратора для конкретной системы. Состоит из **CRD** (определение нового типа объекта, «бланк») и контроллера, который смотрит на объекты этого типа (**CR**, «заполненный бланк») и приводит реальность к описанному: создаёт ресурсы, обновляет, чинит. Пример: Strimzi для Kafka.

## Прочее

### Taints, tolerations, affinity?
Taint на ноде отталкивает поды, toleration в поде разрешает на неё попасть. `nodeSelector` и affinity притягивают поды к нужным нодам.

### Что такое PV, PVC, StorageClass?
PV — том, PVC — запрос пода на хранилище, StorageClass — шаблон, по которому тома создаются динамически.

### Что такое HPA и PDB?
HPA (Horizontal Pod Autoscaler) меняет число реплик по метрикам. PDB (PodDisruptionBudget) ограничивает, сколько подов можно одновременно отключать при обслуживании нод.

### Контексты kubectl
```bash
kubectl config get-contexts
kubectl config use-context prod    # ВСЕГДА проверяй контекст перед apply (prod = production, боевая среда)
```

### Полезные команды
```bash
kubectl get pods -A -o wide
kubectl describe pod X
kubectl logs X -c container --previous
kubectl exec -it X -- sh
kubectl rollout status|undo deployment/X
kubectl top pod|node
kubectl get events --sort-by=.lastTimestamp
```
