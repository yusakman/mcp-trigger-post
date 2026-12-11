# Changesets

This folder is managed by [`@changesets/cli`](https://github.com/changesets/changesets).
It holds the changeset files that describe pending version bumps, plus the release
configuration (`config.json`).

Typical flow:

```bash
pnpm changeset          # describe a change (pick packages + bump type)
pnpm version-packages   # consume changesets, bump versions, write CHANGELOGs
pnpm release            # build and publish to npm
```

In CI the `release` GitHub Action opens a "chore: release" PR from the pending
changesets; merging it publishes the packages.
