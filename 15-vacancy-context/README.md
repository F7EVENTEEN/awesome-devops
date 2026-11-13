# 15. Контекст вакансий

Что просят в типичных вакансиях и где смотреть в этой базе. Только публичные требования, без внутренних данных работодателей.

## Платёжная платформа (стек: Pangolin, SOWA, Kafka, Kubernetes)
| Что просят | Где |
|---|---|
| Kubernetes, Deployments, Helm | [03](../03-kubernetes/README.md), [05](../05-helm-werf/README.md) |
| Kafka (партиции, репликация, lag) | [08](../08-kafka/README.md) |
| PostgreSQL/Pangolin | [11](../11-databases/README.md) |
| Безопасность, SOWA, mTLS | [14](../14-security/README.md), [07](../07-tls-mtls/README.md) |
| Мониторинг | [09](../09-monitoring-logging/README.md) |

## Система управления серверами (стек: OpenShift/K8s, ELK, Kafka, Jenkins, Bitbucket, Nexus, GenAI)
| Что просят | Где |
|---|---|
| OpenShift, операторы, Route | [04](../04-openshift/README.md) |
| CI/CD: Jenkins, Bitbucket, Nexus | [06](../06-cicd/README.md) |
| ELK/OpenSearch, мониторинг | [09](../09-monitoring-logging/README.md) |
| mTLS и сертификаты | [07](../07-tls-mtls/README.md) |
| GenAI, GPU | [13](../13-genai/README.md) |
| Linux, сети, Ansible | [01](../01-linux/README.md), [02](../02-networks/README.md), [10](../10-ansible-bash/README.md) |

## Типы ролей
- **Сопровождение (L1/L2/L3):** поддержка работающих систем, инциденты, регламентные работы, мониторинг. Упор на Linux, сети, базовый Kubernetes, умение разбирать проблемы по шагам.
- **DevOps:** автоматизация, CI/CD, инфраструктура как код.
- **SRE:** надёжность, SLI/SLO, наблюдаемость, разбор инцидентов.

## Шаблон: что выписать из новой вакансии
1. Обязательные технологии → найти блок в базе.
2. Что незнакомо → добавить в [ROADMAP](../docs/ROADMAP.md).
3. Вопросы, которые задали → записать в соответствующий блок.
