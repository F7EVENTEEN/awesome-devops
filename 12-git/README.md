# 12. Git

### Три области
Рабочая директория → индекс (staging, `git add`) → репозиторий (`git commit`) → удалённый (`git push`).

### merge и rebase
- **merge** — объединяет ветки, создаёт merge-коммит, история сохраняется как была.
- **rebase** — переносит ваши коммиты поверх другой ветки, история линейная, но коммиты пересоздаются (новые хеши).
Правило: **не делать rebase опубликованных общих веток**.
```bash
git switch feature && git rebase main
git switch main && git merge feature
```

### reset, revert, restore
- `git restore file` — отменить изменения в рабочей копии (`--staged` — убрать из индекса).
- `git revert <commit>` — создать **новый** коммит, отменяющий старый; безопасно для общих веток.
- `git reset` — двигает ветку назад: `--soft` (изменения остаются в индексе), `--mixed` (по умолчанию, в рабочей копии), `--hard` (удаляет изменения). Не использовать на уже опубликованной истории.

### reflog
Журнал перемещений `HEAD`: позволяет вернуть «потерянные» коммиты после неудачного reset/rebase.
```bash
git reflog
git reset --hard HEAD@{2}
```

### Прочее
```bash
git stash / git stash pop          # временно спрятать изменения
git cherry-pick <commit>           # перенести один коммит
git log --oneline --graph --all
git commit --amend                 # поправить последний коммит (до push)
git push --force-with-lease        # безопаснее, чем --force
```

### Конфликты
`<<<<<<<`, `=======`, `>>>>>>>` — выбрать нужное, убрать маркеры, `git add`, затем `git rebase --continue` или `git commit`.

### Рабочие модели
Feature-ветки и pull/merge request'ы, защита `main`, ревью. Trunk-based: короткие ветки, частые слияния.

### Как создать ветку и сразу переключиться на неё?
```bash
git checkout -b feature      # классический способ
git switch -c feature        # современный эквивалент
```
Просто создать, без переключения: `git branch feature`.
