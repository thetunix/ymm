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
ios_tree=$(git rev-parse refs/heads/fix/ios-catalog-equalizer^{tree})
# Include paths deleted in main's ancestry, but never delete a file that is
# still required by either actively maintained tip.
python3 - "$tmp/paths" <<'PY'
import os, subprocess, sys
def git(*args):
    return subprocess.check_output(["git", *args])
def paths(ref):
    return set(git("ls-tree", "-r", "--name-only", "-z", ref).split(b"\0"))
keep = paths("refs/heads/main") | paths("refs/heads/fix/ios-catalog-equalizer")
deleted = set(git("log", "--format=", "--name-only", "-z", "--no-renames", "--diff-filter=D", "refs/heads/main").split(b"\0"))
with open(sys.argv[1], "ab") as out:
    for name in sorted(deleted - keep):
        if name and b"\n" not in name and b"\r" not in name and not name.startswith((b"regex:",b"glob:",b"literal:")):
            out.write(b"literal:" + name + b"\n")
PY
git for-each-ref --format="%(objectname) %(refname)" refs/heads refs/tags > "$tmp/before"
git filter-repo --force --invert-paths --paths-from-file "$tmp/paths" --prune-empty auto --prune-degenerate auto
test "$(git rev-parse refs/heads/main^{tree})" = "$main_tree" || { echo "Unexpected change to current main tree"; exit 1; }
test "$(git rev-parse refs/heads/fix/ios-catalog-equalizer^{tree})" = "$ios_tree" || { echo "Unexpected change to active iOS tree"; exit 1; }
# Check every rewritten branch and tag, including older release tags.
if git log --all --format= --name-only | grep -Ei '(^|/)([^/]*\.ps1|vibe-shader\.html)$' > "$tmp/remaining"; then
  echo "Requested obsolete paths still exist; refusing push"; cat "$tmp/remaining"; exit 1
fi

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

echo "History cleanup complete; checked active tree equality and obsolete filename absence."
