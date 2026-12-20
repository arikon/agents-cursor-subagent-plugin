## v1 Contract Baseline

**Goal.** Поддержать Grok Build в общем runtime ACP.

**Non-goals.** Смена провайдера по умолчанию и настройка учётных данных.

**Public-invariant index.** `GB-1` → «Подключение Grok Build», `GB-2` → «Каталог и профиль Grok Build».

**Owner map.** Контракт запуска и выбора модели принадлежит `cursor-acp-session-runtime`. Формат ACP определяет версионный адаптер. За состав пакета отвечает `cursor-plugin-distribution`.

**Implementation-ready exit.** Тест пакета проверяет установку, обновление и откат. Две реальные сессии подтверждают профиль и выполняют задания параллельно.

**Future-change candidates.** Поддержка дополнительных вызовов ACP от Grok Build.
