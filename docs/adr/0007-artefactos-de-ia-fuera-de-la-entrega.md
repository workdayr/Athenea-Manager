# ADR 0007 — Artefactos de herramientas de IA fuera de la entrega

- **Estado:** aceptado
- **Fecha:** 2026-12-01
- **Rama:** `fix/soa`
- **Contexto:** decisión 6 del ADR 0001 y Brecha 7 del informe

## Contexto

El repositorio versionaba archivos de herramientas de IA que no forman parte
del producto: `frontend/CLAUDE.md`, `frontend/AGENTS.md` y los skills de
`backend/.agents/`, `.claude/`, `.cursor/` y `.devin/`. Algunos se regeneran
solos (por ejemplo, `next dev` reescribe `frontend/AGENTS.md`) y otros son
preferencias locales del editor.

## Decisión

- Dejar de versionarlos con `git rm --cached`, conservando las copias locales.
- Añadir patrones a `.gitignore` para `CLAUDE.md`, `AGENTS.md`, `.devin/`,
  `.claude/`, `.cursor/`, `.agents/` y `.windsurf/`.
- No reescribir el historial de la rama: los archivos seguirán apareciendo en
  commits antiguos. Reescribir una rama compartida es más riesgoso que el
  beneficio de ocultarlos.
- Documentar la decisión aquí y en el README del frontend.

## Consecuencias

- El árbol de GitHub deja de mostrar carpetas de herramientas de IA.
- Las herramientas locales siguen funcionando porque los archivos permanecen
  en disco.
- Un evaluador que revise commits antiguos todavía los verá; la nota de este
  ADR lo hace explícito.
- `frontend/AGENTS.md` puede reaparecer al ejecutar `next dev`, pero queda
  ignorado y no ensucia el árbol.
