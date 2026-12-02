/* eslint-disable @typescript-eslint/no-require-imports */
const { test } = require("node:test"),
	assert = require("node:assert/strict");
const fs = require("node:fs"),
	{ join } = require("node:path"),
	{ spawnSync } = require("node:child_process");

// Fake sudo, apt-get and dpkg record their calls; apt-get "downloads" two archives
// into Dir::Cache::Archives, and dpkg fails when DPKG_FAIL is set.
function fixture() {
	const dir = fs.mkdtempSync(join(require("node:os").tmpdir(), "cached-debs-"));
	const bin = join(dir, "bin");
	fs.mkdirSync(bin);
	fs.writeFileSync(join(bin, "sudo"), '#!/bin/sh\nexec "$@"\n', { mode: 0o755 });
	fs.writeFileSync(
		join(bin, "apt-get"),
		'#!/bin/sh\necho "apt-get $*" >> "$CALL_LOG"\narchives=""\nfor arg in "$@";do case "$arg" in Dir::Cache::Archives=*) archives="${arg#*=}";; esac;done\nif [ -n "$archives" ];then [ -d "$archives/partial" ] || exit 7; : > "$archives/lock"; : > "$archives/libavcodec62_8.0.1_amd64.deb"; : > "$archives/ffmpeg_8.0.1_amd64.deb";fi\n',
		{ mode: 0o755 },
	);
	fs.writeFileSync(join(bin, "dpkg"), '#!/bin/sh\necho "dpkg $*" >> "$CALL_LOG"\n[ -n "$DPKG_FAIL" ] && [ "$1" = --install ] && exit 1\nexit 0\n', { mode: 0o755 });
	const log = join(dir, "log"),
		cache = join(dir, "cache"),
		summary = join(dir, "summary");
	const run = (args, extra = {}) => {
		fs.writeFileSync(log, "");
		const result = spawnSync("bash", ["scripts/install-cached-debs.sh", ...args], {
			encoding: "utf8",
			env: { ...process.env, GITHUB_ACTIONS: "false", PATH: bin + ":" + process.env.PATH, CALL_LOG: log, CLIPIFY_DEB_CACHE: cache, GITHUB_STEP_SUMMARY: summary, ...extra },
		});
		return { ...result, calls: fs.readFileSync(log, "utf8") };
	};
	return { dir, cache, summary, run };
}

test("a warm-up download fills the cache with the resolved archive set and no apt staging files", () => {
	const { dir, cache, summary, run } = fixture();
	try {
		const result = run(["--download-only", "ffmpeg"]);
		assert.equal(result.status, 0, result.stderr);
		assert.match(result.calls, /apt-get update/);
		assert.match(result.calls, /install -y --no-install-recommends --download-only ffmpeg/);
		assert.doesNotMatch(result.calls, /dpkg/);
		assert.deepEqual(fs.readdirSync(cache).sort(), ["ffmpeg_8.0.1_amd64.deb", "libavcodec62_8.0.1_amd64.deb", "packages.txt"]);
		assert.equal(fs.readFileSync(join(cache, "packages.txt"), "utf8"), "ffmpeg");
		assert.match(fs.readFileSync(summary, "utf8"), /Downloaded 2 packages from the package mirror in \d+s \(ffmpeg\)/);
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
});

test("a cache hit installs the exact archive set with dpkg and never contacts the mirror", () => {
	const { dir, summary, run } = fixture();
	try {
		assert.equal(run(["--download-only", "ffmpeg"]).status, 0);
		fs.writeFileSync(summary, "");
		const result = run(["ffmpeg"]);
		assert.equal(result.status, 0, result.stderr);
		assert.doesNotMatch(result.calls, /apt-get/);
		assert.match(result.calls, /dpkg --install .*ffmpeg_8\.0\.1_amd64\.deb/);
		assert.match(result.calls, /libavcodec62_8\.0\.1_amd64\.deb/);
		assert.match(fs.readFileSync(summary, "utf8"), /Installed 2 cached packages without the mirror/);
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
});

test("a failed or mismatched cache falls back to the bounded mirror install", () => {
	const { dir, run } = fixture();
	try {
		assert.equal(run(["--download-only", "ffmpeg"]).status, 0);
		let result = run(["ffmpeg"], { DPKG_FAIL: "1" });
		assert.equal(result.status, 0, result.stderr);
		assert.match(result.stdout, /could not be installed; using the package mirror/);
		assert.match(result.calls, /dpkg --configure -a/);
		assert.match(result.calls, /apt-get update/);
		assert.match(result.calls, /install -y --no-install-recommends ffmpeg/);

		result = run(["ffmpeg", "fonts-dejavu-core"]);
		assert.equal(result.status, 0, result.stderr);
		assert.doesNotMatch(result.calls, /dpkg --install/);
		assert.match(result.calls, /install -y --no-install-recommends ffmpeg fonts-dejavu-core/);
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
});

test("without a cache directory the mirror install is unchanged and download-only is refused", () => {
	const { dir, run } = fixture();
	try {
		let result = run(["ffmpeg"], { CLIPIFY_DEB_CACHE: "" });
		assert.equal(result.status, 0, result.stderr);
		assert.match(result.calls, /^apt-get update\napt-get install -y --no-install-recommends ffmpeg\n$/);
		result = run(["--download-only", "ffmpeg"], { CLIPIFY_DEB_CACHE: "" });
		assert.equal(result.status, 64);
		assert.equal(run([]).status, 64);
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
});
