Personal site at [jeffreypost.dev](https://jeffreypost.dev), built with [Quarto](https://quarto.org) (version 1.11.9) and published to GitHub Pages by GitHub Actions.

## Layout

- `homelab/`, `apps/`, `health/`: one folder per section; each page lives in its own folder.
- `about/`: About page.
- `_templates/`: listing templates for the homepage rows and section pages.
- `theme/`, `partials/`, `assets/`: styles, `<head>` includes, and scripts.

## Working on it

```bash
quarto preview --profile dev     # drafts visible
quarto render                    # production build into _site/ (drafts removed)
bash scripts/check-site.sh       # render both profiles and run the site checks
bash tests/check_secrets_test.sh # tests for the pre-commit secrets guard
```

## Flu tracker data

`health/flu-tracker/` draws its charts from `data/flu.json`. The workflow `update-flu-data.yml` runs `scripts/flu/update_data.py` every day at 05:23 UTC (and on demand from the Actions tab). It downloads the open data from Réseau Sentinelles, Santé publique France and the FOPH, and when anything changed it commits the new file and starts the publish workflow. If a source fails, nothing is committed and the run fails.

```bash
python scripts/flu/update_data.py            # refresh data/flu.json locally
python -m unittest tests/flu_update_test.py  # updater tests
quarto run tests/flu_tracker_test.ts         # page helper tests
```

Install the pre-commit guard once per clone:

```bash
printf '#!/bin/sh\nexec bash scripts/check-secrets.sh\n' > .git/hooks/pre-commit && chmod +x .git/hooks/pre-commit
```

The guard and `check-site.sh` also need a private denylist (one term per line, kept outside the repo) at `~/.config/site-checks/denylist.txt`, or wherever `DENYLIST` points. Without it both refuse to pass.

Never commit `.env` files, keys, tokens, passwords or real internal hostnames. Sanitise any config quoted in a post.
