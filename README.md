# 📚 Uroki Prime — домашка через Claude Code

Без API. Задание решает **Claude Code** по вашей подписке Claude (Pro/Max) прямо в GitHub Actions.

**Как пользоваться:** открываете сайт `https://<логин>.github.io/urokiprime/`, прикрепляете файл
(PDF, Word, PowerPoint, Excel, фото страниц) и/или пишете задание → «Решить» → через несколько минут
появляется кнопка **«Скачать»** с готовым файлом:

- **Word (.docx)** — решения задач, ответы, сочинения, рефераты (Times New Roman 14, интервал 1,5,
  поля по ГОСТ, номера страниц, титульный лист по желанию);
- **PowerPoint (.pptx)** — оформленная презентация, текст выступления в заметках;
- **Excel (.xlsx)** — таблицы с формулами.

Надо поправить — пишете в поле «Что-то поправить?», приходит новая версия. Все задания сохраняются
в «Мои задания».

Под капотом сайт кладёт файлы в ветку `inbox` и создаёт issue; его решает Claude Code в GitHub Actions,
готовый файл попадает в ветку `results`. Задания можно отправлять и напрямую через Issues → New issue.

## Настройка (один раз)

1. **Токен подписки Claude.** На своём компьютере с установленным Claude Code выполните:
   ```bash
   claude setup-token
   ```
   Войдите своим аккаунтом Claude — команда выдаст длинный токен.
2. В репозитории: **Settings → Secrets and variables → Actions → New repository secret**,
   имя `CLAUDE_CODE_OAUTH_TOKEN`, значение — токен из шага 1.
3. Слейте ветку в `main` (workflow должен лежать в ветке по умолчанию).
4. **Settings → Actions → General → Workflow permissions** → «Read and write permissions».
5. Сайт: **Settings → Pages → Source: GitHub Actions**, затем **Actions → «Сайт на GitHub Pages» → Run workflow**.
   Сайт появится по адресу `https://<логин>.github.io/urokiprime/`.
6. На сайте нажмите ⚙️ и вставьте GitHub-токен (на сайте есть инструкция): fine-grained token
   на [github.com/settings/personal-access-tokens/new](https://github.com/settings/personal-access-tokens/new),
   доступ только к этому репозиторию, права **Contents** и **Issues** — Read and write.
   Токен хранится только в вашем браузере.

Запускать решение могут только владелец репозитория и добавленные соавторы — посторонние не потратят
вашу подписку.

## Важно

- **Публичный репозиторий = всё видно всем:** задания, файлы и ответы. Если не хотите — сделайте
  репозиторий приватным (Settings → General → Danger Zone). Решение в приватном репозитории работает так же;
  сайт на GitHub Pages для приватного репозитория требует платный план GitHub; без него задания
  можно отправлять через вкладку Issues.
- Решения расходуют лимиты вашей подписки Claude, как обычная работа в Claude Code. Минуты GitHub Actions
  в публичных репозиториях бесплатны, в приватных — 2000 минут в месяц бесплатно.
- Старые форматы `.doc` / `.ppt` не читаются — пересохраните в `.docx` / `.pptx` или PDF.
- Проверяйте ответы перед сдачей: ИИ тоже ошибается.

## Устройство

- `.github/ISSUE_TEMPLATE/task.yml` — форма задания;
- `.github/workflows/solve.yml` — скачивает вложения, запускает Claude Code
  ([claude-code-action](https://github.com/anthropics/claude-code-action)), выкладывает файл в ветку `results`
  и отвечает в issue;
- `tools/INSTRUCTIONS.md` — инструкция для Claude Code: как решать и в каком виде отдавать результат;
- `tools/read.mjs` — чтение Word/PowerPoint/Excel; `tools/make-file.mjs` — сборка .docx/.pptx/.xlsx;
- `site/` — сайт для GitHub Pages (отправка заданий, ожидание, скачивание).
