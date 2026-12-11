#!/usr/bin/env bash
set -euo pipefail
version=$(node -p "require('./package.json').version")
tag="v${version}"
pattern="$1"
shopt -s nullglob
cd out/release
assets=( $pattern )
[[ ${#assets[@]} -eq 1 ]] || { echo "Expected exactly one platform installer"; exit 1; }
asset="${assets[0]}"
sha256sum "$asset" > new-sum.txt
if gh release view "$tag" >/dev/null 2>&1; then
  # The publish jobs share one concurrency group; preserve checksums of other platforms.
  if gh release view "$tag" --json assets --jq '.assets[].name' | grep -Fx 'SHA256SUMS.txt' >/dev/null; then
    gh release download "$tag" --pattern SHA256SUMS.txt --clobber
    awk -v file="$asset" '$2 != file' SHA256SUMS.txt > previous-sums.txt
    cat previous-sums.txt new-sum.txt | sort -k2 > SHA256SUMS.txt
  else
    cp new-sum.txt SHA256SUMS.txt
  fi
  extra=()
  if [[ -f BUILD.txt ]]; then extra+=(BUILD.txt); fi
  gh release upload "$tag" "$asset" "${extra[@]}" --clobber
  gh release upload "$tag" SHA256SUMS.txt --clobber
else
  cp new-sum.txt SHA256SUMS.txt
  {
    printf '## Что изменилось в YMM Music %s\n\n' "$version"
    awk -v heading="## Что нового в $version" '
      $0 == heading { section = 1; next }
      section && /^## / { exit }
      section { print }
    ' ../../README.md
    printf '\n## Установщики\n\nAPK, IPA и EXE публикуются независимо после успешных проверок соответствующей платформы.\n\nКонтрольные суммы — в SHA256SUMS.txt.\n'
  } > ../release-notes.md
  extra=()
  if [[ -f BUILD.txt ]]; then extra+=(BUILD.txt); fi
  gh release create "$tag" "$asset" SHA256SUMS.txt "${extra[@]}" --target "$GITHUB_SHA" --title "YMM Music ${version}" --notes-file ../release-notes.md
fi
