# Desktop catalog translation

Use the English and Simplified Chinese sources together. The context path links to the English dictionary when the key has a static declaration. Next Up entries use paths in the registry tables. If the key is ambiguous, look up its use in the renderer before choosing a translation.

```sh
node scripts/desktop-locale.mjs export de-DE de-settings.json --priority
node scripts/desktop-locale.mjs export fr-FR fr-tools.json conversation.tools nextUp
node scripts/desktop-locale.mjs import de-settings.json
node scripts/desktop-locale.mjs release missing-locales.json
```

Fill `translation` for each entry you complete. Leave the other fields and unfinished entries intact. The import checks source changes, template variables, term placeholders, literal braces and width budgets for short UI labels. `maxWidth` is an approximate column limit, counting full-width characters as two columns and each placeholder as eight. In the mock preview, verify fixed-width controls with representative labels and counts, including a two-digit runtime upgrade count. Review an existing translation by editing the catalog where it is defined.

For a reviewed spelling that the target language shares with English, add the exact key and spelling under that locale in `apps/desktop/test/localeSameWords.json`. The exception stops applying if the English source changes. After a translation pass, run the coverage test with `UPDATE_LOCALE_COVERAGE_BASELINE=1` to protect the updated catalog.

Use `{{agent}}`, `{{director}}`, `{{owner}}` and other `{{term}}` forms where the source uses them. The existing `lib/terms.ts` defaults define those words and users can customize them. Preserve `{host}`, `{path}` and other variables exactly. Retain product names, technical identifiers, codes, units and links.

| English | de-DE | fr-FR | es-ES | ja-JP |
| --- | --- | --- | --- | --- |
| Profile | Profil | profil | perfil | プロファイル |
| turn | Durchlauf | tour | turno | ターン |
| session | Sitzung | session | sesión | セッション |
| queue | Warteschlange | file d’attente | cola | キュー |
| delegation | Delegierung | délégation | delegación | 委任 |
| approval | Freigabe | approbation | aprobación | 承認 |
| runtime | Runtime | environnement d’exécution | entorno de ejecución | ランタイム |
| host | Host | hôte | host | ホスト |
| storage | Speicher | stockage | almacenamiento | ストレージ |
| archive (noun) | Archiv | archive | archivo | アーカイブ |
| cleanup | Bereinigung | nettoyage | limpieza | クリーンアップ |
| worktree | Worktree | arbre de travail | árbol de trabajo | 作業ツリー |
| Next Up | Als Nächstes | À suivre | A continuación | 次に届くもの |

Use the existing locale’s wording where the same control or concept already appears. German labels use short UI wording and the existing familiar register. French and Spanish action labels use infinitives where appropriate. Japanese labels use concise nouns or verbs and longer guidance uses the polite form.

## Release checklist for changed translations

- [ ] Update the existing `storage.cleanup.nativeHint` in de-DE, es-ES, fr-FR, it-IT, ja-JP, ko-KR, pt-BR and ru-RU. Native cache cleanup now covers **offline or archived** `{{agents}}`. Keep the rebuild notice and the list of preserved data. Check this key manually because the missing-key export skips existing translations.
