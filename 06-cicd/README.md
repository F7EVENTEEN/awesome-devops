# 06. CI/CD

## GitLab CI

### Иерархия: pipeline, stage, job?
`pipeline` → `stages` → `jobs`. **Job** — реальная работа (набор команд `script`), её выполняет runner. **Stage** — группа jobs, задаёт порядок. Jobs внутри одного stage идут **параллельно**, следующий stage стартует после успеха **всех** jobs предыдущего. Stage сам ничего не выполняет.

### Что такое runner?
Агент, который выполняет jobs. Executors: shell, Docker, Kubernetes (под на каждый job). Runner может быть общим или привязанным к проекту.

### Как хранить секреты в GitLab CI?
CI/CD variables в настройках проекта: **masked** (маскируются в логах), **protected** (доступны только в защищённых ветках и тегах, например для prod). Не хранить секреты в репозитории.

### Как ограничить запуск job?
`rules` (современный способ) или `only/except`: по ветке, тегу, изменённым файлам, ручной запуск (`when: manual`).

## Jenkins

### Что такое Jenkins и чем отличается от GitLab CI?
Jenkins — сервер CI/CD, который не хранит код (работает в паре с Git-сервером: Bitbucket, GitLab, GitHub). GitLab объединяет хранение кода и CI/CD в одном продукте. Конфиг пайплайна в Jenkins — `Jenkinsfile` (Groovy), в GitLab — `.gitlab-ci.yml`.

### Как устроен Jenkins?
**Controller** (главный сервер: очередь, интерфейс, плагины) и **агенты** (на них бегут сборки). Аналогия: controller ≈ GitLab-сервер, агент ≈ runner. Controller можно держать на ВМ или в Kubernetes. Плагин Kubernetes создаёт под-агент на каждую сборку и удаляет после (аналог Kubernetes executor у GitLab Runner).

### Что такое плагины Jenkins?
Ядро минимальное, остальное — плагины: Git/Bitbucket, Pipeline, Kubernetes, Credentials (хранение секретов), Docker, SonarQube, Nexus, Slack, авторизация (LDAP/OIDC). В закрытых контурах их ставят из внутреннего Nexus или файлом. Минус: версии плагинов конфликтуют и бывают уязвимости, обновлять нужно осторожно.

### Как выглядит Jenkinsfile?
```groovy
pipeline {
  agent { label 'docker' }                  // где запускать
  environment { REGISTRY = 'nexus.example' }
  stages {
    stage('Build') { steps { sh 'mvn -B package' } }
    stage('Test') {
      steps { sh 'mvn test' }
      post { always { junit 'target/surefire-reports/*.xml' } }
    }
    stage('Deploy') {
      when { branch 'main' }                // только для main
      steps {
        withCredentials([string(credentialsId: 'kube-token', variable: 'TOKEN')]) {
          sh 'helm upgrade --install app ./chart'
        }
      }
    }
  }
  post { failure { echo 'Сборка упала' } }
}
```

### Зачем тогда используют Jenkins?
Исторически: много накопленных пайплайнов, не привязан к Git-серверу, очень гибкий (Groovy), бесплатный, ставится на своих серверах (важно для закрытых контуров), часто это принятый в компании стек (Bitbucket + Jira + Jenkins + Nexus). Минусы: сложнее в поддержке, плагины.

## Bitbucket

### Что такое Bitbucket?
Git-сервер от Atlassian (как GitLab/GitHub): репозитории, pull request'ы, права. Своё CI есть (Bitbucket Pipelines), но в корпоративной среде чаще подключают Jenkins.

### Как Bitbucket интегрируется с Jira?
Связь через Application Link (на своих серверах) или настройками в облаке. Работает по ключу задачи (`PAY-123`) в названии ветки, коммите или PR: они автоматически привязываются к задаче в Jira, видны ветки, коммиты, PR и статус сборки, статус задачи может меняться автоматически.

### Что умеет Bitbucket в процессе ревью?
Merge checks (нельзя влить без N approve, успешной сборки, привязанной задачи), защита веток (`main` только через PR), default reviewers, статус сборки из Jenkins прямо в PR, Code Insights (отчёты внешних инструментов).

## Хранилище артефактов

### Nexus и Artifactory: что это и чем отличаются?
Хранилища артефактов (Docker-образы, Maven, npm, PyPI, Helm-чарты, пакеты ОС). Nexus делает Sonatype, Artifactory — JFrog. Репозитории трёх типов: **hosted** (свои артефакты), **proxy** (кэш внешних, например Maven Central), **group** (один адрес для нескольких). У Artifactory богаче возможности (репликация, поиск, связка с сканером Xray), у Nexus проще развернуть самому.
Роль в пайплайне: CI собирает артефакт и кладёт в хранилище, деплой берёт оттуда; proxy-репозиторий позволяет работать без прямого доступа в интернет.

## Стратегии выката

### Как откатить неудачный деплой?
Helm: `helm rollback` на предыдущую ревизию. Kubernetes: `kubectl rollout undo`. Либо перезапуск пайплайна на предыдущем коммите. Откат должен быть быстрым и проверенным заранее.

### Что значит «деплой в три окружения»?
Один и тот же артефакт проходит dev → test → prod. Различия только в конфигурации (values, секреты, домены). В prod обычно ручное подтверждение.

### Пример пайплайна без werf
```yaml
stages: [build, deploy]
build:
  stage: build
  script:
    - docker build -t $REGISTRY/app:$CI_COMMIT_SHORT_SHA .
    - docker push $REGISTRY/app:$CI_COMMIT_SHORT_SHA
deploy-dev:
  stage: deploy
  when: manual
  script:
    - helm upgrade --install app ./helm -f helm/values-dev.yaml
        --set image.tag=$CI_COMMIT_SHORT_SHA --wait --atomic --timeout 5m
```
В Kubernetes-раннерах вместо docker используют kaniko или buildah (нет демона). `--wait` ждёт готовности подов, `--atomic` откатывает релиз при неудаче. Для одного сервиса так проще; werf удобен кэшем сборки в registry, понятными ошибками выката и чисткой реестра.

### Типичный пайплайн в организации
`build` (образ в Artifactory dev) → ручной запуск → `deploy dev` → security-стадии (SonarQube, сканы) → **перенос того же образа** (promote) в Artifactory test/prod → `deploy test` → `deploy prod` (ручной). Принцип **build once, promote**: собираем один раз, в prod едет ровно то, что проверили. Values по средам лежат в репозитории (`values-dev/test/prod.yaml`). Откат: `helm rollback <релиз> <ревизия>` (`helm history`), или повторный деплой джобой предыдущего успешного пайплайна. Откат не отменяет миграции БД.
