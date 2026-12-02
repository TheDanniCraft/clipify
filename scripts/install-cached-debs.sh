#!/usr/bin/env bash
# Installs distro packages, preferring a pre-resolved .deb set over the package mirror.
#
#   install-cached-debs.sh [--download-only] package...
#
# CLIPIFY_DEB_CACHE names a directory restored by CI for this exact runner image.
# When it holds the complete .deb set for the same package list, the packages are
# installed with dpkg alone, without contacting the mirror. Otherwise the usual
# bounded apt path runs; with CLIPIFY_DEB_CACHE set it also keeps the downloaded
# archives there so a warm-up job can save them. --download-only fills the cache
# without installing anything. Versions are whatever the distro resolved for this
# runner image, exactly as a network install on the same image would choose.
set -euo pipefail
script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
mode=install
if [ "${1:-}" = "--download-only" ]; then
  mode=download
  shift
fi
if [ "$#" -eq 0 ]; then echo 'At least one package is required.' >&2; exit 64; fi
cache="${CLIPIFY_DEB_CACHE:-}"
packages="$*"
started=$SECONDS

# Report install time per job so cache hits and misses are comparable in run summaries.
report() {
  local message="$1 in $((SECONDS - started))s (${packages})"
  echo "$message"
  if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then echo "- ${message}" >> "$GITHUB_STEP_SUMMARY"; fi
}

if [ -z "$cache" ]; then
  if [ "$mode" = download ]; then echo 'Downloading requires CLIPIFY_DEB_CACHE.' >&2; exit 64; fi
  bash "$script_dir/install-ci-deps.sh" apt-get update
  bash "$script_dir/install-ci-deps.sh" apt-get install -y --no-install-recommends "$@"
  report "Installed from the package mirror"
  exit 0
fi

if [ "$mode" = install ] && [ -f "$cache/packages.txt" ] && [ "$(cat "$cache/packages.txt")" = "$packages" ]; then
  shopt -s nullglob
  debs=("$cache"/*.deb)
  shopt -u nullglob
  if [ "${#debs[@]}" -gt 0 ] && bash "$script_dir/install-ci-deps.sh" dpkg --install "${debs[@]}"; then
    report "Installed ${#debs[@]} cached packages without the mirror"
    exit 0
  fi
  echo "::warning::Cached packages for '${packages}' could not be installed; using the package mirror."
  # Leave no half-configured packages behind before apt resolves the set again.
  bash "$script_dir/install-ci-deps.sh" dpkg --configure -a || true
fi

sudo rm -rf "$cache"
sudo install -d "$cache/partial"
archives=(-o "Dir::Cache::Archives=$cache" -o "APT::Keep-Downloaded-Packages=true")
bash "$script_dir/install-ci-deps.sh" apt-get update
if [ "$mode" = download ]; then
  bash "$script_dir/install-ci-deps.sh" apt-get "${archives[@]}" install -y --no-install-recommends --download-only "$@"
else
  bash "$script_dir/install-ci-deps.sh" apt-get "${archives[@]}" install -y --no-install-recommends "$@"
fi
# The cache action runs as the runner user; drop apt's private staging and lock files.
sudo rm -rf "$cache/partial" "$cache/lock"
sudo chown -R "$(id -u):$(id -g)" "$cache"
printf '%s' "$packages" > "$cache/packages.txt"
shopt -s nullglob
debs=("$cache"/*.deb)
if [ "$mode" = download ]; then
  report "Downloaded ${#debs[@]} packages from the package mirror"
else
  report "Installed from the package mirror"
fi
