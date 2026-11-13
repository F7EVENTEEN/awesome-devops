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
Стратегия `RollingUpdate` (по умолчанию): новые поды поднимаются, старые убираются постепенно. Параметры `maxSurge` и `maxUnavailable` по умолчанию 25%. Альтернатива — `Recreate` (все старые убиваются, потом поднимаются новые, с простоем).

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
Более новая и выразительная замена Ingress: `GatewayClass` / `Gateway` / `HTTPRoute`, с разделением ролей (инфраструктура и приложения).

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

### CrashLoopBackOff: что это и что проверять?
Контейнер запускается, падает, Kubernetes его перезапускает с растущей паузой (до 5 минут). Это симптом, а не причина.
```bash
kubectl describe pod X        # Events, Last State, Exit Code
kubectl logs X --previous     # логи ПРЕДЫДУЩЕГО запуска
```
Причины: ошибка приложения при старте, нет env/Secret/ConfigMap, неверная команда, нет подключения к зависимости на старте, `OOMKilled` (код 137), слишком строгая liveness-проба, нет прав на файлы (в OpenShift из-за случайного UID).

### Другие статусы и их причины
| Статус | Причины |
|---|---|
| Pending | не хватает ресурсов, taints/nodeSelector/affinity, PVC не создан |
| ImagePullBackOff | опечатка в образе/теге, нет доступа к registry (`imagePullSecrets`) |
| CreateContainerConfigError | нет нужного ConfigMap/Secret или ключа в нём |
| OOMKilled | превышен `limits.memory` |
| Evicted | нехватка памяти или диска на ноде |
| Running, но 0/1 Ready | не проходит readiness-проба |
| Terminating (завис) | finalizer, недоступная нода |

### Универсальный порядок диагностики
`get pod` (статус) → `describe pod` (Events) → `logs` (и `--previous`) → зависимости (Service, Endpoints, ConfigMap, Secret, PVC).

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
