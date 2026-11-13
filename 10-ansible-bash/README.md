# 10. Ansible и Bash

## Ansible

### Что такое Ansible?
Инструмент автоматизации настройки серверов. **Agentless**: работает по SSH, на серверах ничего ставить не нужно. Описываешь желаемое состояние в YAML, Ansible приводит к нему.

### Основные сущности
- **inventory** — список серверов и групп;
- **playbook** — YAML со списком задач для групп хостов;
- **task** — одно действие через **модуль** (`apt`, `copy`, `template`, `service`, `user`);
- **role** — переиспользуемый набор задач, шаблонов, переменных;
- **handler** — задача, которая срабатывает по `notify` только при изменении (например, перезапуск сервиса);
- **vars / group_vars / host_vars** — переменные; **Vault** — шифрование секретов.

### Что такое идемпотентность?
Повторный запуск не меняет результат, если система уже в нужном состоянии: модуль сначала проверяет, потом меняет. Поэтому `command`/`shell` используют осторожно (добавляют `creates`, `changed_when`).

### Пример
```ini
# inventory.ini
[web]
web1 ansible_host=10.0.0.11
web2 ansible_host=10.0.0.12
```
```yaml
# playbook.yml
- hosts: web
  become: true
  tasks:
    - name: Установить nginx
      apt: {name: nginx, state: present, update_cache: true}
    - name: Положить конфиг
      template: {src: nginx.conf.j2, dest: /etc/nginx/nginx.conf}
      notify: reload nginx
    - name: Запустить nginx
      service: {name: nginx, state: started, enabled: true}
  handlers:
    - name: reload nginx
      service: {name: nginx, state: reloaded}
```
```bash
ansible all -i inventory.ini -m ping
ansible-playbook -i inventory.ini playbook.yml --check --diff   # пробный запуск
ansible-playbook -i inventory.ini playbook.yml --limit web1
ansible-vault encrypt vars/secret.yml
```

### Ansible и Kubernetes/Terraform?
Ansible настраивает серверы и ПО, Terraform создаёт инфраструктуру (ВМ, сети), Kubernetes сам управляет приложениями. Ansible можно использовать для подготовки узлов кластера.

## Bash

### Основы скрипта
```bash
#!/usr/bin/env bash
set -euo pipefail          # выход при ошибке, неопределённых переменных, ошибке в пайпе

LOG=/var/log/app.log
if [[ ! -f "$LOG" ]]; then echo "нет файла" >&2; exit 1; fi

for host in web1 web2; do
  ssh "$host" 'systemctl is-active nginx' || echo "$host: nginx не работает"
done
```
Всегда кавычки вокруг переменных (`"$var"`), `$?` — код возврата последней команды (0 = успех).

### Полезные связки
```bash
grep -c ERROR app.log                                  # число ошибок
awk '{print $1}' access.log | sort | uniq -c | sort -rn | head   # топ IP
find /var/log -name '*.log' -mtime +14                 # старше 14 дней
du -sh /var/* | sort -h                                # что занимает место
```

### Cron
`*/5 * * * * /opt/check.sh` — каждые 5 минут. Формат: минута, час, день месяца, месяц, день недели. Результат смотреть в логах, у cron другое окружение (PATH), поэтому пути лучше писать полностью.

## Инфраструктура как код (IaC)

### Что значит «идемпотентная» операция?
Многократный запуск даёт **тот же результат**, что и однократный. Пример: «создать каталог, если нет» идемпотентно, а «дописать строку в конец файла» нет (при каждом запуске строка добавится снова). Для автоматизации идемпотентность главное свойство: можно безопасно перезапускать.

### Декларативный и императивный подход?
- **Декларативный:** описываешь **конечное состояние** («должно быть 3 сервера и такая сеть»), система сама решает, как к нему прийти. Примеры: Terraform, Kubernetes-манифесты, Ansible (в большей части), Helm.
- **Императивный:** описываешь **шаги** («создай сервер, потом настрой сеть»). Пример: Bash-скрипты, `kubectl run`/`create`.
Декларативный проще повторять и проверять (`terraform plan`, `kubectl diff`), а состояние хранится в Git.
