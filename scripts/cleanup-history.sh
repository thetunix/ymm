#!/usr/bin/env bash
# Remove only obsolete paths. Preserve the current source tree, branches and release tag names.
set -euo pipefail
test -n "$GH_TOKEN"
test -n "$GITHUB_REPOSITORY"
test -n "$GITHUB_SHA"
repo_url="https://github.com/$GITHUB_REPOSITORY.git"
auth=$(printf "x-access-token:%s" "$GH_TOKEN" | base64 | tr -d "\n")
echo "::add-mask::$auth"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cp "$(dirname "$0")/history-cleanup-paths.txt" "$tmp/paths"
git init --bare "$tmp/repo.git"
cd "$tmp/repo.git"
git -c "http.extraHeader=AUTHORIZATION: basic $auth" fetch --no-tags "$repo_url" "+refs/heads/*:refs/heads/*" "+refs/tags/*:refs/tags/*"
git symbolic-ref HEAD refs/heads/main
test "$(git rev-parse refs/heads/main)" = "$GITHUB_SHA" || { echo "main advanced; refusing rewrite"; exit 1; }
main_tree=$(git rev-parse refs/heads/main^{tree})
git for-each-ref --format="%(objectname) %(refname)" refs/heads refs/tags > "$tmp/before"
git filter-repo --force --invert-paths --paths-from-file "$tmp/paths" --prune-empty auto --prune-degenerate auto
test "$(git rev-parse refs/heads/main^{tree})" = "$main_tree" || { echo "Unexpected change to current main tree"; exit 1; }
args=()
specs=()
while read -r old ref; do
  new=$(git rev-parse --verify "$ref") || { echo "Unexpected missing ref $ref"; exit 1; }
  if [ "$old" != "$new" ]; then
    args+=("--force-with-lease=$ref:$old")
    specs+=("$ref:$ref")
  fi
done < "$tmp/before"
if ((${#specs[@]})); then
  git -c "http.extraHeader=AUTHORIZATION: basic $auth" push --atomic "${args[@]}" "$repo_url" "${specs[@]}"
else
  echo "No obsolete paths remain in branch/tag history."
fi
