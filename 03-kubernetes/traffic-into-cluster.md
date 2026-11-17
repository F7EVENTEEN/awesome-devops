# Как трафик попадает в Kubernetes (мини-статья)

Путь запроса от браузера до пода на своих серверах (bare metal), с Gateway API. Схема нарисована руками по итогам разбора.

![Схема входа трафика](img/traffic-scheme.png)

## 1. Путь запроса одной картинкой

```mermaid
flowchart TD
  C[Клиент из интернета] -->|DNS: A-запись на белый IP| FW[Файрвол/роутер: NAT 193.10.10.10:443 → 10.1.1.10:443]
  O[Сотрудник в офисе] -->|внутренний DNS отдаёт VIP| LB
  FW --> LB[HAProxy + Keepalived, VIP 10.1.1.10]
  LB -->|:443 → NodePort 30050| NE[NodePort внешнего Gateway, открыт на всех нодах]
  LB -->|:8443 → NodePort 30043| NI[NodePort внутреннего Gateway]
  NE --> PE[прокси-под Traefik external]
  NI --> PI[прокси-под Traefik internal]
  PE -->|правила из HTTPRoute: домен и путь| A1[поды приложения]
  PI --> A2[поды внутреннего приложения]
```

Ключевые идеи:
- Внешний клиент идёт на **белый IP**, на файрволе стоит **NAT** (подмена адреса назначения на внутренний VIP). Клиент про внутренние адреса ничего не знает.
- Сотрудники из офиса получают от **внутреннего DNS** сразу внутренний адрес (split DNS), белый IP им не нужен.
- **VIP** (виртуальный IP) принадлежит паре балансировщиков HAProxy и «плавает» между ними (Keepalived, протокол VRRP). У каждого балансировщика свой реальный IP, VIP висит на активном. При отказе второй забирает VIP и рассылает ARP «адрес теперь у меня».
- **NodePort** открыт на **всех** нодах, трафик может прийти на любую, даже где нет прокси-пода.
- Дальше прокси-под (Traefik) выбирает приложение по **домену и пути** из HTTPRoute и шлёт запрос **напрямую в под**. Service приложения даёт ему только список адресов подов (Endpoints).

## 2. Кто за что отвечает

| Объект | Кто делает | Что это |
|---|---|---|
| **GatewayClass** | инфраструктура | какой контроллер обслуживает (`controllerName`) |
| **Gateway** | DevOps | конфигурация входа: порты, протокол, TLS, кому можно подключать маршруты. Сам по себе только объект-конфиг |
| **Прокси-под** (Traefik, Envoy) | создаётся контроллером | реальная программа, которая принимает трафик. Имеет **свой Service** (NodePort/LoadBalancer): это «дверь» |
| **HTTPRoute** | команда приложения | правила: домен, путь, имя Service и порт, веса |
| **Service приложения** | команда приложения | список подов по меткам (selector). Прокси читает из него адреса |

HTTPRoute сам ничего не делает, это текст-правило. Работает прокси-под, который его читает. Цепочка поиска у контроллера: `HTTPRoute.parentRefs → Gateway.gatewayClassName → GatewayClass.controllerName`.

```mermaid
flowchart LR
  HR[HTTPRoute: домен, путь, Service] -->|parentRefs| G[Gateway: порты, TLS]
  G -->|gatewayClassName| GC[GatewayClass: контроллер]
  GC -.controllerName.-> CT[Контроллер и прокси-поды]
```

## 3. Манифесты Gateway API с пояснениями

```yaml
apiVersion: gateway.networking.k8s.io/v1
kind: GatewayClass
metadata: {name: traefik}
spec: {controllerName: traefik.io/gateway-controller}   # какой контроллер обслуживает
---
kind: Gateway
metadata: {name: external, namespace: infra}            # имя и «папка»: на них ссылаются маршруты
spec:
  gatewayClassName: traefik                             # связь с GatewayClass
  listeners:                                            # «двери» прокси
  - name: http                                          # метка двери (на неё ссылается sectionName)
    port: 80
    protocol: HTTP
    allowedRoutes: {namespaces: {from: All}}            # кто может подключать маршруты (All/Same/Selector)
  - name: https
    port: 443
    protocol: HTTPS
    hostname: "*.example.com"                           # только запросы к этим доменам
    tls:
      mode: Terminate                                   # прокси сам расшифровывает HTTPS
      certificateRefs: [{name: wildcard-tls}]           # Secret с сертификатом и ключом (tls.crt, tls.key)
    allowedRoutes: {namespaces: {from: All}}
---
kind: HTTPRoute
metadata: {name: trade, namespace: trade}               # имя и namespace самого маршрута (не про трафик)
spec:
  parentRefs:                                           # «к какому Gateway подключиться»: без него маршрут игнорируется
  - {name: external, namespace: infra, sectionName: https}   # sectionName = имя двери
  hostnames: [trade.example.com]                        # совпадение по Host
  rules:
  - matches: [{path: {type: PathPrefix, value: /api}}]  # совпадение по пути
    backendRefs:                                        # куда: Service и порт, не метки
    - {name: api, port: 80, weight: 90}                 # canary: 90%
    - {name: api-canary, port: 80, weight: 10}          # и 10%
---
kind: HTTPRoute
metadata: {name: trade-redirect, namespace: trade}
spec:
  parentRefs: [{name: external, namespace: infra, sectionName: http}]   # только к двери 80
  hostnames: [trade.example.com]
  rules:
  - filters:
    - type: RequestRedirect                             # ответ 301 на https, приложение этого не видит
      requestRedirect: {scheme: https, statusCode: 301}
```

- `mode: Terminate` — прокси расшифровывает TLS сам. `Passthrough` — пробрасывает шифрованный трафик как есть по SNI (нужен TLSRoute).
- Если убрать `sectionName`, маршрут подключится ко **всем** дверям, и `/api` станет доступен по обычному HTTP, без редиректа на HTTPS (более конкретный путь побеждает). Поэтому его указывают явно.
- Проверка: `kubectl describe httproute trade`, блок `Status → Parents`: `Accepted: True`, подключён только нужный `sectionName`. `ResolvedRefs: False` значит, что Service из `backendRefs` не найден.

### Ingress и Gateway API рядом
| | Ingress | Gateway API |
|---|---|---|
| Сертификат | в Ingress каждого приложения | в Gateway (у DevOps) |
| Canary по весам | второй Ingress и аннотации | `weight` в HTTPRoute |
| Редирект на HTTPS | аннотация контроллера | стандартный фильтр |
| Смена контроллера | переписывать аннотации | почти без правок |
| Роли | всё в одном объекте | инфраструктура, DevOps, разработчики раздельно |

`ingress-nginx` закрыт (март 2026, без обновлений безопасности), для новой платформы берут Gateway API и контроллер вроде Traefik, Envoy Gateway, Cilium. Не путать **Gateway API** (стандарт Kubernetes) и **API Gateway** (класс продуктов: Kong, Apigee).

## 4. Балансировщик HAProxy

Балансировщик **не знает про приложения**: он знает только ноды и порт Gateway. Новое приложение его не затрагивает (его правят при добавлении ноды или смене порта). Нужные NodePort фиксируют в Service прокси (`nodePort: 30050`), иначе будет случайный из 30000-32767.

```
frontend external_in
    bind 10.1.1.10:443            # VIP и порт входа
    mode tcp                      # L4: HTTPS не расшифровываем, TLS закрывает прокси-под
    default_backend k8s_external

frontend internal_in
    bind 10.1.1.10:8443
    mode tcp
    default_backend k8s_internal

backend k8s_external
    mode tcp
    balance roundrobin
    server node1 10.1.2.11:30050 check     # check = проверка, жива ли нода
    server node2 10.1.2.12:30050 check

backend k8s_internal
    mode tcp
    balance roundrobin
    server node1 10.1.2.11:30043 check
    server node2 10.1.2.12:30043 check
```

Наружу на файрволе пробрасывают **только 443**, порт 8443 доступен лишь из офиса. Неудобство: сотрудникам нужно набирать порт. Поэтому для внутреннего входа часто берут **второй VIP** (например, 10.1.1.20:443).

## 5. Отдельный Gateway для внешнего и внутреннего

Технически один Gateway и один порт обслуживают все приложения (прокси различает их по домену). Раздельные Gateway нужны для **изоляции**: у каждого свои прокси-поды, свой Service и порт, внутренний вход не выставлен наружу, и ошибка в маршруте не откроет внутреннее приложение в интернет. Приложение выбирает вход через `parentRefs` (`internal`, `external` или оба). Для небольшой команды нормально начать с одного Gateway и разделить по доменам, второй добавить, когда появятся приложения не для интернета.

## 6. Частые вопросы
- **Прокси-под обязан стоять на одной ноде с подом приложения?** Нет. Он ходит к подам по сети кластера (CNI), на любой ноде.
- **Прокси ходит через Service приложения?** Нет, напрямую на адреса подов. Service нужен только как список адресов (Endpoints) по селектору.
- **Один Service = одно приложение.** Выбор между приложениями делает HTTPRoute (домен, путь), внутри Service запросы балансируются между одинаковыми репликами.
- **Dev и prod в одном кластере?** Бывает (namespace), но prod обычно в отдельном кластере; dev и test часто вместе.
- **Ingress на каждое приложение или один?** На каждое свой (в его Helm-чарте), контроллер один на кластер. С Gateway API: Gateway один, HTTPRoute у каждого приложения.
- **TLS где закрывается?** Если HAProxy в режиме tcp, то в прокси-поде (сертификат из Gateway). Если HAProxy в режиме http, то на нём.
