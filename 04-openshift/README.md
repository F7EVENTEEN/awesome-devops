# 04. OpenShift

### Чем OpenShift отличается от Kubernetes?
Kubernetes «на максималках»: дистрибутив от Red Hat с готовой платформой вокруг. Ключевое:
- **Операторы:** сама платформа управляется операторами (сеть, ingress, мониторинг, обновления).
- **Route** вместо Ingress (есть и Ingress, но Route родной).
- **SCC** (Security Context Constraints): по умолчанию контейнер запускается под **случайным непривилегированным UID**, не root.
- Встроенный registry, мониторинг (Prometheus/Alertmanager/Grafana-стек) и веб-консоль.
- Своя CLI `oc` (надмножество `kubectl`), понятие `Project` (namespace с дополнительными настройками).
- Неизменяемая ОС нод (RHCOS), обновляется вместе с кластером.

### Что такое SCC и почему образы падают в OpenShift?
SCC запрещает root и многие привилегии. Образ, который в Kubernetes работал от root, в OpenShift запускается под случайным UID и не может писать в системные каталоги. Решение: готовить образы без root, делать каталоги доступными для группы root (`chgrp -R 0` и `chmod -R g=u`), а не выдавать привилегии.

### Что такое Route?
Объект, который выставляет Service наружу по домену. Типы TLS: **edge** (TLS заканчивается на роутере), **passthrough** (роутер пропускает шифрованный трафик до пода), **re-encrypt** (расшифровка на роутере и новое шифрование до пода). Роутер — это ingress-контроллер на базе HAProxy.

### Что значит домен `*.apps.<кластер>`?
Wildcard-DNS на балансировщик перед роутерами: любое `<что-то>.apps.cluster.example` ведёт в кластер, и каждому Route назначается свой адрес автоматически. Wildcard-DNS — это запись, wildcard-сертификат — отдельная вещь (один сертификат на `*.apps...`).

### Что за операторы в OpenShift?
- **Cluster Version Operator (CVO)** управляет обновлением кластера целиком.
- **Cluster Operators** (`oc get co`): каждый компонент платформы (ingress, authentication, monitoring, network) — это оператор со статусами Available / Progressing / Degraded.
- **Machine Config Operator** управляет настройкой нод.
- **OLM (Operator Lifecycle Manager)** и **OperatorHub** — установка операторов приложений: `Subscription` → `InstallPlan` → `ClusterServiceVersion`.
```bash
oc get co                      # состояние компонентов платформы
oc get clusterversion
oc get csv -A                  # установленные операторы
```

### Зачем обновлять операторы?
Они содержат логику управления: новые версии исправляют ошибки и уязвимости, поддерживают новые версии управляемой системы. Платформа обновляется через оператор, который перекатывает компоненты в правильном порядке.

### Какая сеть в OpenShift?
Сейчас по умолчанию **OVN-Kubernetes**: на нодах работает Open vSwitch, оверлей на Geneve, логикой управляет OVN. Из возможностей: NetworkPolicy, **EgressIP** (фиксированный исходящий адрес для namespace), **EgressFirewall** (ограничение исходящего трафика).

### Что такое ImageStream, BuildConfig, S2I?
ImageStream — ссылка на образы внутри registry, отслеживает изменения. BuildConfig описывает сборку, S2I (Source-to-Image) собирает образ из исходников без Dockerfile.

### Как поставить GPU-ноды в OpenShift?
Через OperatorHub: сначала **Node Feature Discovery (NFD) Operator** (определяет железо), затем **NVIDIA GPU Operator**. Драйвер ставится контейнером, а не на хост (RHCOS неизменяемая). Подробнее в [13-genai](../13-genai/README.md).

### Полезные команды
```bash
oc login ...
oc project <name>
oc get pods,svc,route
oc describe pod X
oc logs X
oc adm top nodes
oc debug node/<name>
```
