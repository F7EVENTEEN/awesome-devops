# 07. TLS и mTLS

### Как работает TLS?
Клиент говорит `ClientHello` → сервер отдаёт сертификат → клиент проверяет подпись и цепочку → стороны договариваются о ключе → дальше трафик шифруется быстрым симметричным шифром.

### Что такое цепочка доверия?
`сертификат сервера → промежуточный CA → корневой CA`. Клиент доверяет корневому CA из своего trust store (хранилища доверенных сертификатов). Сервер должен отдавать цепочку (включая промежуточные).

### Что такое mTLS и зачем он нужен?
Mutual TLS: сервер тоже требует сертификат у клиента и проверяет его. Сервисы доказывают друг другу личность без паролей. Применяют для сервис-сервисного общения (zero trust), в service mesh (Istio) включается автоматически.

### Что такое SAN?
Subject Alternative Name — список имён (DNS, IP), для которых действителен сертификат. Современные клиенты проверяют именно SAN, а не поле CN.

### Как создать и подписать сертификат (учебный пример)?
```bash
openssl genrsa -out srv.key 2048
openssl req -new -key srv.key -subj "/CN=svc.local" -addext "subjectAltName=DNS:svc.local" -out srv.csr
openssl x509 -req -in srv.csr -CA ca.crt -CAkey ca.key -CAcreateserial -days 365 -copy_extensions copy -out srv.crt
```
CSR (Certificate Signing Request) — запрос на подпись; подписывает CA.

### Как настроить mTLS в nginx?
```nginx
ssl_certificate         srv.crt;
ssl_certificate_key     srv.key;
ssl_client_certificate  ca.crt;      # CA, которым подписаны клиентские сертификаты
ssl_verify_client       on;          # требовать сертификат клиента
```

### Как проверить сертификат?
```bash
openssl x509 -in cert.pem -noout -subject -issuer -dates -ext subjectAltName   # срок и имена
openssl s_client -connect host:443 -servername host -showcerts                  # что отдаёт сервер
openssl verify -CAfile ca.pem cert.pem                                          # проверка цепочки
curl --cert client.crt --key client.key --cacert ca.crt https://host            # запрос с mTLS
```

### Типичные поломки с сертификатами?
- Сертификат истёк (самая частая причина аварий).
- Имя не совпадает с SAN.
- Не отдана промежуточная часть цепочки.
- Клиент не доверяет CA.
- Расхождение времени на серверах.

### Как не допустить истечения сертификатов?
Мониторинг срока (blackbox exporter, скрипты, алерты за 30/14/7 дней) и автоматическое обновление: **cert-manager** в Kubernetes (Issuer/Certificate), Vault PKI.

### Где закрывать TLS: на балансировщике, ingress или в поде?
Зависит от требований. Чаще TLS терминируется на балансировщике или ingress (сертификаты в одном месте), а при высоких требованиях безопасности шифрование идёт дальше до пода (re-encrypt) или mTLS внутри кластера.

### Wildcard-сертификат и wildcard-DNS?
Разные вещи. Wildcard-DNS — запись `*.example.com`, которая ведёт на один адрес. Wildcard-сертификат — сертификат, действующий для `*.example.com`. Часто используются вместе, но независимы.

### Как создать TLS-секрет в Kubernetes?
```bash
kubectl create secret tls app-tls --cert=tls.crt --key=tls.key
```
На него ссылается Ingress в `spec.tls[].secretName`.
