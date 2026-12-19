# Spike 2 tools

## extract-java-graph.mjs

Строит `../data/java-graph.json` и `../data/java-graph.meta.json` из клона [apache/commons-lang](https://github.com/apache/commons-lang).

```bash
git clone --depth 1 --branch rel/commons-lang-3.17.0 https://github.com/apache/commons-lang.git /tmp/commons-lang
COMMONS_LANG_ROOT=/tmp/commons-lang node docs/spike2/tools/extract-java-graph.mjs
```

Метод — эвристика по импортам и идентификаторам с заглавной буквы внутри выбранных пакетов; это **не** полный Java type analysis. Перед коммитом выборочно сверяйте рёбра с исходниками.