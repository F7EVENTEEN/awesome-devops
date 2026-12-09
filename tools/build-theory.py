#!/usr/bin/env python3
"""Собирает docs/practicum/theory.js из конспектов репозитория (чтобы учебник открывался прямо в практикуме, в том числе без сервера)."""
import json, os
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
docs = {
  'disk': ('Linux: диск, CPU, инциденты', '01-linux/disk-cpu-incidents.md'),
  'linux': ('Linux: основы', '01-linux/README.md'),
  'net': ('Сети', '02-networks/README.md'),
  'kube': ('Kubernetes: основы и ошибки', '03-kubernetes/README.md'),
  'traffic': ('Kubernetes: трафик в кластер', '03-kubernetes/traffic-into-cluster.md'),
  'pg': ('PostgreSQL для SRE', '11-databases/postgres-sre.md'),
  'docker': ('Docker', '17-docker/README.md'),
  'git': ('Git', '12-git/README.md'),
}
out = {k: {'title': t, 'md': open(os.path.join(root, p), encoding='utf-8').read(), 'src': p} for k, (t, p) in docs.items()}
with open(os.path.join(root, 'docs/practicum/theory.js'), 'w', encoding='utf-8') as f:
    f.write('window.PX_THEORY = ' + json.dumps(out, ensure_ascii=False) + ';\n')
print('ok', {k: len(v['md']) for k, v in out.items()})
