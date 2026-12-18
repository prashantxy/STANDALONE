#!/bin/sh
# Regenerates CHANGELOG.md from git history: one entry per commit, newest first,
# with the build status of the current tree at the top.
cd "$(dirname "$0")/.." || exit 1
{
  echo "# Changelog"
  echo
  echo "Build and commit history for The Last Stronghold. Regenerate with \`npm run changelog\`."
  echo
  echo "## Latest build"
  echo
  if npx tsc --noEmit >/dev/null 2>&1 && npx vite build >/tmp/tls-build.log 2>&1; then
    echo "- Status: passing (typecheck + production build)"
    grep -E "dist/.*\.js" /tmp/tls-build.log | sed -E 's/^ *//; s/ +/ /g; s/^/- Bundle: /'
  else
    echo "- Status: FAILING"
  fi
  echo "- Built at commit \`$(git rev-parse --short HEAD)\` on $(date -u +%Y-%m-%d)"
  echo
  echo "## Commits"
  echo
  git log --date=short --pretty=format:'### %ad · `%h` · %s%n%n%b' | sed '/^Co-Authored-By/d'
} > CHANGELOG.md
