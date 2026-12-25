# Contributing to Solar

Thanks for helping. You don't need to know the whole repository: the app
(`lib/`), website (`site/`) and API (`bin/`) can be worked on separately.

## Before you start

- For anything bigger than a small fix, open an issue first so we can agree on
  the approach.
- Set up the project using the [README](README.md#getting-started).

## Making a change

1. Branch from `main`: `feat/short-name`, `fix/short-name` or `docs/short-name`.
2. Keep the pull request to one thing.
3. Run the [checks](README.md#tests) for the parts you touched.
4. For visible changes, add screenshots (light and dark, phone and desktop).

## Commit messages

Use [Conventional Commits](https://www.conventionalcommits.org/):

```
feat: add region filter to team rankings
fix: keep the match timer running in the background
docs: explain the season seed
chore: update dependencies
```

Older history uses plain sentences; please use the prefixes from now on.

## Ground rules

- Never commit keys, tokens, `solar.local.json` or `.dev.vars`.
- Don't add a dependency without saying why in the pull request.
- The website has no build step. Keep it that way.
- Don't commit large videos or model files without asking first.
- Numbers shown in the app must match the website.
- `ios/Runner/SolarMatchActivityAttributes.swift` and the widget extension's
  copy must stay identical.
