# devops-eves

**▶ [Открыть практикум](https://f7eventeen.github.io/awesome-devops/practicum/)** · [База знаний по Git](https://f7eventeen.github.io/awesome-devops/) · [Практикум для миграции](https://f7eventeen.github.io/awesome-devops/devops-lab.html)

База знаний для подготовки к собеседованиям на DevOps / SRE / системного инженера: вопросы, короткие ответы, команды и примеры конфигов. Собрана по блокам, чтобы дополнять по мере изучения.

## Как пользоваться

1. Открой блок и читай вопросы по порядку.
2. Закрой ответ, ответь вслух своими словами, потом сверься.
3. Отмечай слабые места в `private/progress.md` (папка не попадает в git).
4. Периодически прогоняй mock-интервью по `16-interview/mock-bank.md`.

## Блоки

| № | Блок | Что внутри |
|---|------|------------|
| 01 | [Linux](01-linux/README.md) | права, процессы, память, диск, systemd, логи, загрузка, диагностика |
| 02 | [Сети](02-networks/README.md) | TCP/IP, DNS, DHCP, HTTP, SNI, HTTP-коды, прокси и балансировщики, DMZ, firewall/WAF, VPN |
| 03 | [Kubernetes](03-kubernetes/README.md) | архитектура, объекты, Service/Ingress, пробы, ресурсы, статусы ошибок, операторы |
| 04 | [OpenShift](04-openshift/README.md) | отличия от Kubernetes, Route, SCC, операторы, OVN |
| 05 | [Helm и werf](05-helm-werf/README.md) | чарты, релизы, откат, werf vs обычный CI |
| 06 | [CI/CD](06-cicd/README.md) | GitLab CI, Jenkins, Bitbucket, Nexus/Artifactory, стратегии выката |
| 07 | [TLS и mTLS](07-tls-mtls/README.md) | цепочка доверия, openssl, wildcard, срок сертификатов |
| 08 | [Kafka](08-kafka/README.md) | партиции, consumer group, репликация, lag |
| 09 | [Мониторинг и логи](09-monitoring-logging/README.md) | Zabbix, Prometheus, VictoriaMetrics, Grafana, Alertmanager, ELK/OpenSearch, Fluent Bit |
| 10 | [Ansible и Bash](10-ansible-bash/README.md) | playbook'и, идемпотентность, основы скриптов |
| 11 | [Базы данных](11-databases/README.md) | SQL, PostgreSQL, Pangolin, Oracle RMAN |
| 12 | [Git](12-git/README.md) | merge/rebase, reset/revert/restore, reflog |
| 13 | [GenAI и ИИ-ассистенты](13-genai/README.md) | LLM, RAG, MCP, GPU в Kubernetes, LLM-шлюз, безопасность |
| 14 | [Безопасность](14-security/README.md) | sudoers, SSH, секреты, RBAC, DevSecOps |
| 15 | [Контекст вакансий](15-vacancy-context/README.md) | что такое «сопровождение», типовая схема контуров, вопросы интервьюеру |
| 16 | [Интервью](16-interview/README.md) | формулы ответов, mock-банк вопросов |
| 17 | [Docker](17-docker/README.md) | образ и контейнер, слои, Dockerfile, команды, виртуализация vs контейнеры |

## Формат записи

Каждый вопрос оформлен как:

```
### Вопрос
Короткий ответ в 1–3 предложениях.
Команды или пример конфига, если нужно.
```

Шаблон: [docs/TEMPLATE.md](docs/TEMPLATE.md). План развития базы: [docs/ROADMAP.md](docs/ROADMAP.md).

## Правила репозитория

- Не добавлять внутренние данные работодателей: имена хостов, IP-адреса, схемы сетей, токены, пароли.
- Личные заметки (истории из опыта, тексты ответов, прогресс) хранятся в `private/`, эта папка в `.gitignore`.
- Ответы пишем простым языком, аббревиатуры расшифровываем при первом упоминании.

## Прогресс по блокам

Обновляй по мере готовности (✔ уверенно / ~ частично / ✘ слабо).

| Блок | Статус |
|------|--------|
| Linux | ~ |
| Сети | ~ |
| Kubernetes | ~ |
| OpenShift | ✘ |
| Helm и werf | ~ |
| CI/CD | ~ |
| TLS и mTLS | ✘ |
| Kafka | ✘ |
| Мониторинг и логи | ~ |
| Ansible и Bash | ~ |
| Базы данных | ✘ |
| Git | ~ |
| GenAI | ✘ |
| Docker | ✘ |
