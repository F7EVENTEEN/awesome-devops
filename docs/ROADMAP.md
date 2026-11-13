# План развития базы

Темы, которые стоит добавить (отмечай выполненное).

## Уже есть в первом наборе
- [x] Linux, сети, Kubernetes, OpenShift, Helm/werf, CI/CD
- [x] TLS/mTLS, Kafka, мониторинг и логи, Ansible/Bash
- [x] SQL и базы, Git, GenAI, безопасность

## Добавить в первую очередь
- [ ] Docker: слои образа, multi-stage, ENTRYPOINT/CMD, сети и тома, как устроен контейнер
- [ ] Kubernetes: Network Policy, RBAC подробнее, HPA / VPA / Cluster Autoscaler, PV/PVC и StorageClass, DaemonSet/Job на практике
- [ ] SRE: SLI / SLO / SLA, error budget, postmortem, golden signals, on-call
- [ ] Облака: Yandex Cloud (основные сервисы), виртуальные сети, балансировщики, автоскейлинг
- [ ] Terraform / IaC: state, модули, plan/apply, drift
- [ ] Vault и управление секретами
- [ ] Istio / service mesh: sidecar, mTLS, трафик-политики

## Углубить
- [ ] Linux: производительность (perf, strace, iostat), LVM и RAID, SELinux
- [ ] Сети: BGP / OSPF на уровне идеи, MTU, conntrack
- [ ] Kafka: exactly-once, компактизация топиков, MirrorMaker
- [ ] Базы: оконные функции, индексы и планы, Patroni, репликация
- [ ] Prometheus: PromQL-запросы для типовых алертов, recording rules

## Практика
- [ ] Каждую неделю: 1 mock-интервью по `16-interview/mock-bank.md`
- [ ] Вести `private/progress.md`: что забыл, что перепутал
- [ ] Собрать 3 истории из опыта в формате STAR (в `private/`)
