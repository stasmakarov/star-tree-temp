# FishEye spike (`docs/spike`)

Технический спайк поверх ветки `modernize` (`d3-hypertree` @ `b0fd564`).

## Сборка и запуск

```bash
npm run build          # библиотека dist/
npm run spike:build    # TypeScript → docs/spike/dist/
npm run spike:serve    # http://localhost:4180
```

Демо: [http://localhost:4180/docs/spike/harness/index.html](http://localhost:4180/docs/spike/harness/index.html)

Параметры: `?mode=exp2|exp3|exp4|exp5|graph|all`

Тесты: `cd test && npm run test -- tests/spike.spec.mjs` (после `npm run spike:build`).

Отчёты: `docs/spike/reports/*.md`, замеры: `measurements.json`.