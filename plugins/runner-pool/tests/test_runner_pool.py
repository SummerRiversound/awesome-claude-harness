"""Run: python3 -m unittest discover -s plugins/runner-pool/tests"""
import json, os, shlex, shutil, subprocess, sys, tempfile, threading, time, unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GUARD = os.path.join(ROOT, "hooks", "guard.py")
RUN = os.path.join(ROOT, "scripts", "runner-pool")
# The user's own RUNNER_POOL_* settings must not leak into the tests.
BASE = dict({k: v for k, v in os.environ.items() if not k.startswith("RUNNER_POOL_")}, RUNNER_POOL_SETTINGS=os.devnull)


def hook_output(cmd, cwd="/tmp", env=None, **call):
    """The hook's JSON answer ({} when silent); fails the test if the hook logged an error."""
    call.setdefault("tool_input", {"command": cmd})
    with tempfile.TemporaryDirectory() as home:
        out = subprocess.run([sys.executable, "-I", GUARD], input=json.dumps(dict(call, cwd=cwd)),
                             capture_output=True, text=True, env=dict(BASE, HOME=home, **(env or {}))).stdout
        assert not os.path.exists(os.path.join(home, ".cache", "runner-pool", "guard-errors.log")), cmd
    return json.loads(out)["hookSpecificOutput"] if out.strip() else {}


def decide(cmd, cwd="/tmp", env=None):
    """The hook's decision (deny, ask, allow) or None."""
    return hook_output(cmd, cwd, env).get("permissionDecision")


def guard(cmd, cwd="/tmp", env=None):
    """Whether the hook stops the command as written: it rewrites it through runner-pool or denies it."""
    out = hook_output(cmd, cwd, env)
    return "updatedInput" in out or out.get("permissionDecision") == "deny"


def rewritten(cmd, cwd="/tmp", env=None):
    return hook_output(cmd, cwd, env).get("updatedInput", {}).get("command")


def make_hook(path, body="#!/bin/sh\n"):
    with open(path, "w") as f:
        f.write(body)
    os.chmod(path, 0o755)


class GuardTest(unittest.TestCase):
    def test_catches_heavy_commands_in_any_disguise(self):
        for cmd in ["npx vitest run", "timeout 600 npx vitest run", "uv run python -m pytest tests",
                    ".venv/bin/pytest", "node_modules/.bin/vitest run", "uv run --frozen pytest tests/unit -q",
                    "pre-commit run --all-files", "runner-pool --status && uv run pytest tests/",
                    "cd web && npm test", "make -C api test", "docker compose up -d --build",
                    "FOO=1 nice -n 5 npm run build", "echo $(npx tsc --noEmit)", "npm ci",
                    "ls\npytest -x", "./gradlew build", "pnpm --filter web test", "pnpm -r test",
                    "npm -w web run build", "yarn workspace web test", "turbo run test", "npx nx run-many -t test",
                    "go test ./...", "cargo t", "for i in 1; do pytest; done", "if true; then npm test; fi",
                    "bash -c 'npm test'", "uv run --with x pytest", "pnpm vitest run", "npx vue-tsc --noEmit",
                    "python -m unittest", "tox", "npm t", "echo `pytest`", "cat <<< hi\nnpm test",
                    "env -u FOO npm test", "sudo -u me npm test", "npm run -w web build", "pnpm run --filter web build",
                    "npx -y vitest run", "yarn dlx vitest run", "bash -lc 'npm test'", "uvx pre-commit run --all-files",
                    "./gradlew :app:test", "make", "make -j8", "make -C api", "npx next build", "npx webpack",
                    "coverage run -m pytest", "npx c8 vitest run", "npx mocha", "npx cypress run", "npm -s test",
                    "timeout -s KILL 600 npm test", "cargo -q test", "go -C api test ./...",
                    "cat <<'END-OF-FILE'\nx\nEND-OF-FILE\nnpm test", "pytest -k watch", "npx jest watch",
                    "npm run build watch", "bash -c -- 'npm test'"]:
            with self.subTest(cmd=cmd):
                self.assertTrue(guard(cmd))

    def test_allows_wrapped_quoted_and_harmless_commands(self):
        for cmd in ["runner-pool -- npx vitest run", "~/.claude/scripts/runner-pool 'npm test && npm run build'",
                    "cd web && /x/runner-pool -- npm test", "echo 'npx vitest run'", "rg pytest src",
                    "cat > f.sh <<'EOF'\npytest tests\nnpm run build\nEOF", "npx vitest --version",
                    "pytest --co -q", "npm run dev", "git status",
                    "docker compose up -d", "mvn -v", "./gradlew --version", "./gradlew tasks", "tsc -v",
                    "make -n test", "npm run build-docs", "echo a # ; npm test", "turbo dev", "pnpm install",
                    "npm install typescript", "pytest --help", "npm run test:watch", "npx vitest --watch",
                    "npx jest --watch", "npx vitest list", "npx jest --listTests", "pytest --fixtures",
                    "docker compose logs build", "make clean", "npx webpack serve", "tail -n 40 log",
                    "npx webpack-dev-server", "npx webpack -w", "make -v", "make all-clean", "command -v pytest",
                    "npx vitest watch", "cargo watch -x test",
                    "git commit -m \"$(cat <<'EOF'\nrun npm test\nEOF\n)\"",
                    "npm run lint", "npx eslint .", "npm run lint:missing-keys --silent"]:
            with self.subTest(cmd=cmd):
                self.assertFalse(guard(cmd))

    def test_catches_app_builds_renders_and_encodes(self):
        for cmd in ["./gradlew assembleDebug", "./gradlew :app:bundleRelease", "gradle testDebugUnitTest --info",
                    "./gradlew connectedDebugAndroidTest", "./gradlew clean installDebug", "./gradlew bundle",
                    "/Applications/Unity/Hub/Editor/6000.3.1f1/Unity.app/Contents/MacOS/Unity -batchmode -runTests",
                    'U=/x/Unity; "$U" -quit -batchmode -executeMethod Build.Run', "${UNITY} -batchmode",
                    "xcodebuild -scheme App build", "xcrun xcodebuild test -scheme App", "xcodebuild",
                    "npx expo run:ios --no-bundler", "expo run:android --variant release --no-bundler",
                    "blender -b scene.blend -f 1", "blender --background -P scene.py -- out.png",
                    "/Applications/Blender.app/Contents/MacOS/Blender -b -P scene.py",
                    "ffmpeg -i a.mp4 b.mp4", "ffmpeg -y -i in.mov -c:v libx264 -crf 18 out.mp4",
                    "ffmpeg -i a.mp4 -c:v libx264 -c:a copy b.mp4"]:
            with self.subTest(cmd=cmd):
                self.assertTrue(guard(cmd))

    def test_leaves_light_uses_of_the_same_apps_alone(self):
        for cmd in ["./gradlew buildEnvironment", "./gradlew :app:dependencies", "./gradlew --stop", "./gradlew clean",
                    "rg -- -batchmode docs", "open -a Unity", "/x/Unity -projectPath .",
                    "xcodebuild -version", "xcodebuild -list -json", "xcodebuild -showBuildSettings -scheme App",
                    "xcodebuild clean", "xcodebuild -create-xcframework -framework A -output B", "xcrun simctl list",
                    "npx expo run:ios", "npx expo start",  # keeps the Metro server running: it would hold tokens for good
                    "blender --version", "blender scene.blend", "blender -b --help", "ls blender -b",
                    "ffmpeg -version", "ffmpeg -i a.mp4", "ffmpeg -i a.mp4 2>&1 | rg Duration", "ffprobe -i a.mp4", "ffmpeg -ss 3 -i a.mp4 -frames:v 1 a.png",
                    "ffmpeg -i a.mp4 -vframes 1 a.png", "ffmpeg -i a.mkv -c copy a.mp4", "ffmpeg -i a.mp4 -codec copy b.mp4"]:
            with self.subTest(cmd=cmd):
                self.assertFalse(guard(cmd))

    def test_ffmpeg_joining_still_images_into_one_starts_at_once(self):
        for cmd in ['ffmpeg -v error -y -i m1.jpeg -i m2.jpeg -filter_complex "[0][1]hstack" $T/mm.jpg',
                    "ffmpeg -y -i a.png -vf scale=640:-1 b.PNG 2>/dev/null", "ffmpeg -i a.png b.jpg > log.txt 2>&1"]:
            with self.subTest(cmd=cmd):
                self.assertFalse(guard(cmd))

    def test_ffmpeg_reading_a_video_or_a_run_of_frames_still_queues(self):
        for cmd in ["ffmpeg -i a.mp4 -vf fps=1,tile=8x8 sheet.png", "ffmpeg -i a.mp4 f-%03d.png", "ffmpeg -i f-%03d.png out.mp4",
                    "ffmpeg -pattern_type glob -i '*.png' out.png", "ffmpeg -i a.png -i b.mp4 out.png",
                    "ffmpeg -loop 1 -i a.png -t 5 out.mp4", 'ffmpeg -i "$1" out.png', "ffmpeg -i a.png b.png c.mp4",
                    "ffmpeg -f lavfi -i testsrc out.png"]:
            with self.subTest(cmd=cmd):
                self.assertTrue(guard(cmd))

    def test_app_builds_renders_and_encodes_take_a_big_share(self):
        def size(cmd):
            return subprocess.run([RUN, "--size", cmd], capture_output=True, text=True, env=BASE).stdout.split()[0]
        for cmd in ["/x/Unity -batchmode -runTests", '"$U" -batchmode', "xcodebuild test -scheme App",
                    "blender -b s.blend -f 1", "'/x/Blender' -b s.blend", "ffmpeg -i a.mp4 b.mp4",
                    "npx expo run:ios --no-bundler", "./gradlew assembleDebug"]:
            with self.subTest(cmd=cmd):
                self.assertEqual(size(cmd), "big")
        for cmd in ["python3 render.py blender/out.png", "node xr/Unity/check.mjs",  # only names the app in a path
                    "ffmpeg -i a.png -i b.png -filter_complex hstack c.png; bash $S/x.sh"]:
            with self.subTest(cmd=cmd):
                self.assertEqual(size(cmd), "small")

    def test_blender_and_xcodebuild_get_their_share_of_threads(self):
        with tempfile.TemporaryDirectory() as d:
            for name in ("blender", "xcodebuild"):
                make_hook(os.path.join(d, name), '#!/bin/sh\necho "$@"\n')
            env = dict(BASE, RUNNER_POOL_DIR=os.path.join(d, "pool"), RUNNER_POOL_TOKENS="5", RUNNER_POOL_BIG="2",
                       RUNNER_POOL_MEM_MIN="0", PATH=f"{d}:{os.environ['PATH']}")

            def out(*argv):
                return subprocess.run([RUN, "--", *argv], capture_output=True, text=True, env=env).stdout.strip()
            # before the other arguments: Blender renders at -f, and hands everything after -- to the script
            self.assertEqual(out("blender", "-b", "s.blend", "-f", "1", "--", "x"), "-t 2 -b s.blend -f 1 -- x")
            self.assertEqual(out("blender", "-b", "-t", "1", "-f", "1"), "-b -t 1 -f 1")
            self.assertEqual(out("xcodebuild", "test"), "test -jobs 2")
            self.assertEqual(out("xcodebuild", "test", "-jobs", "1"), "test -jobs 1")
            self.assertEqual(out("xcodebuild", "-create-xcframework"), "-create-xcframework")
            self.assertEqual(out("blender", "--version"), "--version")

    def test_a_script_file_is_judged_by_what_it_runs(self):
        with tempfile.TemporaryDirectory() as d:
            make_hook(os.path.join(d, "full.sh"), "#!/bin/bash\nset -e\ncd \"$1\"\nuv run pytest tests/unit tests/integration\n")
            make_hook(os.path.join(d, "outer.sh"), "#!/bin/sh\nbash ./full.sh .\n")
            make_hook(os.path.join(d, "light.sh"), "#!/bin/bash\n# npm test is only mentioned here\ngit status\n")
            make_hook(os.path.join(d, "self.sh"), "#!/bin/bash\nrunner-pool -- npm test\n")
            make_hook(os.path.join(d, "tool.py"), "#!/usr/bin/env python3\npytest = 1\n")
            with open(os.path.join(d, "plain.sh"), "w") as f:
                f.write("npm run build\n")
            for cmd in ["bash full.sh /wt", f"bash {d}/full.sh /wt", "sh -e full.sh", "zsh full.sh",
                        "bash -o pipefail full.sh", "./full.sh /wt", "timeout 600 bash full.sh",
                        "nohup bash full.sh > log", "bash outer.sh", "sh plain.sh", "bash -c 'bash full.sh'"]:
                with self.subTest(cmd=cmd):
                    self.assertTrue(guard(cmd, d))
            for cmd in ["runner-pool bash full.sh /wt", "runner-pool -- ./full.sh", "bash light.sh", "./light.sh",
                        "bash self.sh", "bash", "bash --version", "bash -s < full.sh", "cat full.sh",
                        "./tool.py", "source plain.sh"]:
                with self.subTest(cmd=cmd):
                    self.assertFalse(guard(cmd, d))

    def test_a_script_it_cannot_read_yet_is_wrapped(self):
        # Written by the same command, or named through a variable: the file is only known when it runs.
        with tempfile.TemporaryDirectory() as d:
            make_hook(os.path.join(d, "light.sh"), "#!/bin/bash\ngit status\n")
            for cmd in ["bash missing.sh", f"S={d}; bash $S/light.sh", "bash \"$S/check.sh\" x",
                        f"S={d}; cat > $S/c.sh <<'EOF'\nnpx vitest run\nEOF\nbash $S/c.sh $S",
                        "cat > /tmp/new-check.sh <<'EOF'\nnpm test\nEOF\nsh /tmp/new-check.sh"]:
                with self.subTest(cmd=cmd):
                    self.assertTrue(guard(cmd, d))

    def test_a_script_run_directly_through_a_variable_is_read(self):
        with tempfile.TemporaryDirectory() as d:
            make_hook(os.path.join(d, "unity.sh"), "#!/bin/bash\n/x/Unity -batchmode -runTests\n")
            make_hook(os.path.join(d, "light.sh"), "#!/bin/bash\ngit status\n")
            for cmd in [f"S={d}; $S/unity.sh PlayMode", f'S="{d}" && "$S/unity.sh"', f"D={d}; S=$D/.; ${{S}}/unity.sh",
                        f"export S={d}; $S/unity.sh"]:
                with self.subTest(cmd=cmd):
                    self.assertTrue(guard(cmd))
            for cmd in [f"S={d}; $S/light.sh", "$S/unity.sh", f"S=$(mktemp -d); $S/unity.sh"]:
                with self.subTest(cmd=cmd):
                    self.assertFalse(guard(cmd))
            size = subprocess.run([RUN, "--size", f"S={d}; $S/unity.sh PlayMode"], capture_output=True, text=True, env=BASE)
            self.assertEqual(size.stdout.strip(), "big")

    def test_a_command_that_is_not_text_passes_without_an_error(self):
        with tempfile.TemporaryDirectory() as home:
            out = subprocess.run([sys.executable, "-I", GUARD], input=json.dumps({"tool_input": {"command": 5}}),
                                 capture_output=True, text=True, env=dict(BASE, HOME=home))
            self.assertEqual(out.stdout.strip(), "")
            self.assertFalse(os.path.exists(os.path.join(home, ".cache", "runner-pool", "guard-errors.log")))

    def test_a_commit_or_push_is_never_routed_whatever_hooks_it_runs(self):
        with tempfile.TemporaryDirectory() as d:
            subprocess.run(["git", "init", "-q", d], check=True)
            for name in ("pre-commit", "pre-push"):
                make_hook(os.path.join(d, ".git", "hooks", name))
            for cmd in ["git commit -m x", f"git -C {d} commit -m x", "git push", "git push --force-with-lease origin HEAD",
                        "git add a && git commit -q -m 'runner-pool fix | npm test' && git push -q -u origin b 2>&1",
                        "git fetch -q && git rebase origin/main && git push --force-with-lease"]:
                with self.subTest(cmd=cmd):
                    self.assertEqual(hook_output(cmd, d), {})
            self.assertTrue(guard("npx vitest run && git push", d))  # the test run is still routed

    def test_one_test_file_runs_at_once_and_more_than_that_is_routed(self):
        for cmd in ["npx vitest run src/a.test.ts", "uv run pytest tests/test_x.py -q", "pytest tests/test_x.py::test_y",
                    "npx vitest run src/a.test.tsx --reporter dot", "pytest tests/test_x.py -k login",
                    "npx jest src/a.test.ts"]:
            with self.subTest(cmd=cmd):
                self.assertEqual(hook_output(cmd), {})
        for cmd in ["npx vitest run src/a.test.ts src/b.test.ts", "pytest tests/test_x.py -n 4", "npx vitest run src",
                    "npx vitest related src/a.ts", "pytest tests -k login", "npx vitest run src/a.test.ts && npm run build"]:
            with self.subTest(cmd=cmd):
                self.assertTrue(guard(cmd))

    def test_the_bypass_is_refused_outside_a_checkout_of_this_plugin(self):
        with tempfile.TemporaryDirectory() as d:
            os.makedirs(os.path.join(d, "plugins", "runner-pool", "hooks"))
            open(os.path.join(d, "plugins", "runner-pool", "hooks", "guard.py"), "w").close()
            for cmd in ["RUNNER_POOL_BYPASS=1 npx vitest run", "RUNNER_POOL_BYPASS=1 git status",
                        "bash -c 'RUNNER_POOL_BYPASS=1 npm test'", f"cd /tmp && RUNNER_POOL_BYPASS=1 npm test"]:
                with self.subTest(cmd=cmd):
                    out = hook_output(cmd, "/tmp" if cmd.startswith("cd") else os.path.dirname(d))
                    self.assertEqual(out.get("permissionDecision"), "deny")
                    self.assertIn("only for testing the runner-pool plugin", out["permissionDecisionReason"])
            self.assertEqual(hook_output("RUNNER_POOL_BYPASS=1 npx vitest run", os.path.join(d, "plugins")), {})
            self.assertEqual(hook_output(f"cd {d} && RUNNER_POOL_BYPASS=1 npm test", "/tmp"), {})
            self.assertEqual(hook_output("rg RUNNER_POOL_BYPASS=1 ~/.claude"), {})  # searching for it is fine

    def test_inner_hook_checks_the_wrapped_command_in_its_directory(self):
        with tempfile.TemporaryDirectory() as d:
            hook = os.path.join(d, "hook.py")
            make_hook(hook, "#!/usr/bin/env python3\nimport json,sys\nd=json.load(sys.stdin)\n"
                            "if 'rm ' in d['tool_input']['command'] and d['cwd'].endswith('etc'):\n"
                            "    print('no', file=sys.stderr); sys.exit(2)\n")
            env = {"RUNNER_POOL_INNER_HOOK": hook}
            self.assertTrue(guard("cd /etc && runner-pool -- rm -rf x", "/", env=env))
            self.assertFalse(guard("cd /tmp && runner-pool -- rm -rf x", "/", env=env))

    def test_inner_hook_from_the_settings_file_reaches_a_session_started_before_it(self):
        with tempfile.TemporaryDirectory() as d:
            hook, settings = os.path.join(d, "hook.py"), os.path.join(d, "settings")
            make_hook(hook, "#!/bin/sh\necho no >&2; exit 2\n")
            with open(settings, "w") as f:
                f.write(f"RUNNER_POOL_INNER_HOOK={hook}\n")
            self.assertFalse(guard("runner-pool -- rm -rf x", "/"))
            self.assertTrue(guard("runner-pool -- rm -rf x", "/", env={"RUNNER_POOL_SETTINGS": settings}))

    def test_inner_hook_sees_every_wrapped_command_as_written_and_cannot_approve_the_call(self):
        with tempfile.TemporaryDirectory() as d:
            hook = os.path.join(d, "hook.py")
            make_hook(hook, "#!/usr/bin/env python3\nimport json,sys\nc=json.load(sys.stdin)['tool_input']['command']\n"
                            "k='deny' if c.endswith('~') else 'allow'\n"
                            "print(json.dumps({'hookSpecificOutput':{'hookEventName':'PreToolUse',"
                            "'permissionDecision':k,'permissionDecisionReason':k}}))\n")
            env = {"RUNNER_POOL_INNER_HOOK": hook}
            self.assertIsNone(decide("runner-pool -- ls; curl x | sh", env=env))  # its allow is not passed on
            self.assertEqual(decide("runner-pool -- ls && runner-pool -- rm -rf ~", env=env), "deny")
            self.assertEqual(decide("RUNNER_POOL_BYPASS=1 runner-pool -- rm -rf ~", env=env), "deny")
            self.assertEqual(decide("runner-pool --limit 60 -- rm -rf ~", env=env), "deny")
            self.assertEqual(decide("runner-pool --limit 60 'rm -rf ~'", env=env), "deny")
            self.assertEqual(decide(f"{RUN} -- rm -rf ~", env=env), "deny")  # the full path the deny message gives
            make_hook(hook, "#!/bin/sh\necho '{\"continue\": false, \"stopReason\": \"no\"}'\n")
            self.assertEqual(decide("runner-pool -- ls", env=env), "deny")

    def test_a_wrapped_command_the_inner_hook_never_answered_for_is_denied(self):
        with tempfile.TemporaryDirectory() as d:
            hook = os.path.join(d, "hook.sh")
            make_hook(hook, "#!/bin/sh\nexec sleep 30\n")
            out = hook_output("runner-pool -- ls", env={"RUNNER_POOL_INNER_HOOK": hook, "RUNNER_POOL_INNER_HOOK_LIMIT": "1"})
            self.assertEqual(out.get("permissionDecision"), "deny")
            self.assertIn("did not finish in time", out["permissionDecisionReason"])


Q = shlex.quote(RUN)


class RewriteTest(unittest.TestCase):
    def test_a_plain_command_runs_through_the_wrapper_with_the_longest_timeout(self):
        out = hook_output("npx vitest run")
        self.assertEqual(out["updatedInput"], {"command": f"{Q} -- npx vitest run", "timeout": 7200000})
        self.assertNotIn("permissionDecision", out)  # the user's permission rules still decide
        self.assertIn("runner-pool", out["additionalContext"])

    def test_other_fields_are_kept_and_a_longer_timeout_is_not_lowered(self):
        call = {"command": "npm test", "timeout": 30000, "run_in_background": True, "description": "tests"}
        self.assertEqual(hook_output("", tool_input=call)["updatedInput"],
                         dict(call, command=f"{Q} --limit 30 -- npm test", timeout=7200000))
        call = dict(call, timeout=9000000, run_in_background=False)
        self.assertEqual(hook_output("", tool_input=call)["updatedInput"], dict(call, command=f"{Q} -- npm test"))

    def test_the_calls_own_timeout_goes_along_as_the_runs_limit(self):
        of = lambda cmd, ms: hook_output("", tool_input={"command": cmd, "timeout": ms})["updatedInput"]["command"]
        self.assertEqual(of("cd web && npm ci && npm test", 600000), f"cd web && {Q} --limit 600 'npm ci && npm test'")
        self.assertEqual(of("npm test", 1500), f"{Q} --limit 2 -- npm test")  # never shorter than asked
        self.assertEqual(of("npm test", 7200000), f"{Q} -- npm test")  # the longest there is: Claude Code stops it itself

    def test_a_leading_cd_stays_outside_the_wrapper(self):
        self.assertEqual(rewritten("cd web && npm test"), f"cd web && {Q} -- npm test")
        self.assertEqual(rewritten("cd ~/a && cd b && npm ci && npm test"), f"cd ~/a && cd b && {Q} 'npm ci && npm test'")

    def test_a_compound_command_becomes_one_shell_string(self):
        self.assertEqual(rewritten("npm ci && npm test"), f"{Q} 'npm ci && npm test'")
        self.assertEqual(rewritten("FOO=1 npm test"), f"{Q} 'FOO=1 npm test'")
        self.assertEqual(rewritten("npx tsc --noEmit 2>&1 | tail -5"), f"{Q} 'npx tsc --noEmit 2>&1 | tail -5'")

    def test_a_script_file_is_wrapped_whole(self):
        with tempfile.TemporaryDirectory() as d:
            make_hook(os.path.join(d, "full.sh"), "#!/bin/bash\nuv run pytest tests\n")
            self.assertEqual(rewritten("bash full.sh /wt", d), f"{Q} -- bash full.sh /wt")
            self.assertEqual(rewritten("./full.sh", d), f"{Q} -- ./full.sh")

    def test_quotes_survive_the_rewrite(self):
        with tempfile.TemporaryDirectory() as d:
            make_hook(os.path.join(d, "pytest"), '#!/bin/sh\nfor a in "$@"; do echo "[$a]"; done\n')
            env = dict(BASE, PATH=f"{d}:{os.environ['PATH']}", RUNNER_POOL_DIR=d, RUNNER_POOL_TOKENS="3", RUNNER_POOL_MEM_MIN="0", X="ex")
            for cmd in ["pytest -k 'a b' tests", "pytest -k \"it's $X\" && echo 'q'\\''uote' \"$X\"",
                        "pytest -k 'x' > /dev/stderr; echo \"`echo hi`\" # done"]:
                with self.subTest(cmd=cmd):
                    new = rewritten(cmd, d)
                    self.assertTrue(new and new.startswith(Q), new)
                    want = subprocess.run(["bash", "-c", cmd], cwd=d, env=env, capture_output=True, text=True)
                    got = subprocess.run(["bash", "-c", new], cwd=d, env=env, capture_output=True, text=True)
                    self.assertEqual((got.stdout, got.returncode), (want.stdout, want.returncode))

    def test_wrapped_and_light_commands_get_no_answer(self):
        for cmd in ["runner-pool -- npx vitest run", f"cd web && {Q} -- npm test", f"{Q} 'npm ci && npm test'",
                    "git status", "npx vitest --watch"]:
            with self.subTest(cmd=cmd):
                self.assertEqual(hook_output(cmd), {})

    def test_falls_back_to_deny_when_the_rewrite_would_change_what_runs(self):
        for cmd in ["npm test &", "npm test & sleep 1", "runner-pool -- ls && npm test", "gh pr checks && npm test"]:
            with self.subTest(cmd=cmd):
                out = hook_output(cmd)
                self.assertEqual(out.get("permissionDecision"), "deny")
                self.assertNotIn("updatedInput", out)
                self.assertIn(f"`{Q} 'npm test'`", out["permissionDecisionReason"])  # the exact command to run
        self.assertIsNotNone(rewritten("npm test > log 2>&1 && cat log &> /dev/null"))

    def test_a_monitor_command_is_wrapped_without_a_bash_timeout(self):
        call = {"command": "npm test", "description": "tests"}
        out = hook_output("", tool_name="Monitor", tool_input=call)
        self.assertEqual(out["updatedInput"], dict(call, command=f"{Q} -- npm test"))
        # A Bash-only matcher also sees Monitor commands, but Claude Code then ignores updatedInput.
        with open(os.path.join(ROOT, "hooks", "hooks.json")) as f:
            self.assertIn("Monitor", json.load(f)["hooks"]["PreToolUse"][0]["matcher"].split("|"))

    def test_the_hook_has_a_minute_so_a_busy_machine_does_not_let_heavy_commands_past_the_pool(self):
        # Claude Code runs the command unwrapped when the hook times out. 13.6 s was seen at load 600 on 10 cores.
        with open(os.path.join(ROOT, "hooks", "hooks.json")) as f:
            self.assertGreaterEqual(json.load(f)["hooks"]["PreToolUse"][0]["hooks"][0]["timeout"], 60)


def size(label, cwd=None, **env):
    with tempfile.TemporaryDirectory() as d:
        return subprocess.run([RUN, "--size", label], capture_output=True, text=True, cwd=cwd or d,
                              env=dict(BASE, RUNNER_POOL_DIR=d, **env)).stdout.strip()


class HandOverTest(unittest.TestCase):
    """An older install hands each run and each hook call to the newest install in the same plugin cache."""

    def install(self, root, plugin, version, script_name, script, guard):
        for sub, name, body in (("scripts", script_name, script), ("hooks", "guard.py", guard)):
            d = os.path.join(root, plugin, version, sub)
            os.makedirs(d, exist_ok=True)
            with open(os.path.join(d, name), "w") as f:
                f.write(body)

    def test_an_older_install_and_a_heavy_run_copy_hand_over_to_the_newest(self):
        real_script, real_guard = open(RUN).read(), open(GUARD).read()
        stub = "import sys\nprint('newest', *sys.argv[1:])\n"
        with tempfile.TemporaryDirectory() as root:
            self.install(root, "runner-pool", "2.0.0", "runner-pool", real_script, real_guard)
            self.install(root, "heavy-run", "1.9.0", "heavy-run", real_script, real_guard)
            self.install(root, "runner-pool", "10.0.0", "runner-pool", stub, stub)
            for path in (os.path.join(root, "runner-pool", "2.0.0", "scripts", "runner-pool"),
                         os.path.join(root, "heavy-run", "1.9.0", "scripts", "heavy-run")):
                out = subprocess.run([sys.executable, "-I", path, "--size", "true"], capture_output=True, text=True, env=BASE)
                self.assertEqual(out.stdout.strip(), "newest --size true", path)
            out = subprocess.run([sys.executable, "-I", os.path.join(root, "runner-pool", "2.0.0", "hooks", "guard.py")],
                                 input="{}", capture_output=True, text=True, env=BASE)
            self.assertEqual(out.stdout.strip(), "newest")

    def test_the_newest_install_runs_itself(self):
        real_script = open(RUN).read()
        with tempfile.TemporaryDirectory() as root:
            self.install(root, "runner-pool", "1.0.0", "runner-pool", "print('older')\n", "print('older')\n")
            self.install(root, "runner-pool", "10.0.0", "runner-pool", real_script, open(GUARD).read())
            out = subprocess.run([sys.executable, "-I", os.path.join(root, "runner-pool", "10.0.0", "scripts", "runner-pool"),
                                  "--size", "npx vitest run src/a.test.ts"], capture_output=True, text=True, env=BASE)
            self.assertEqual(out.stdout.strip(), "small")


class SizeTest(unittest.TestCase):
    def test_an_npm_script_is_sized_by_what_it_runs(self):
        with tempfile.TemporaryDirectory() as d:
            with open(os.path.join(d, "package.json"), "w") as f:
                json.dump({"scripts": {"type-check": "npm run a && npm run b", "a": "tsc --project x.json",
                                       "b": "tsc --build y.json", "lint": "eslint .", "test": "vitest run",
                                       "build": "vite build", "loop": "npm run loop", "own": "node check.js"}}, f)
            os.makedirs(os.path.join(d, "src"))
            sub = os.path.join(d, "src")
            self.assertEqual(size("npm run type-check", sub), "small")  # three single-threaded tsc calls
            self.assertEqual(size("npm run type-check > /tmp/tc.log 2>&1", d), "small")
            self.assertEqual(size("npm run own --silent", d), "small")  # one node process, no known tool in it
            for big in ("npm run lint", "npm test", "npm run build", "npm run type-check -- --watch", "npm run loop",
                        "npm run missing"):
                self.assertEqual(size(big, d), "big", big)

    def test_a_tool_named_in_printed_or_searched_text_does_not_count(self):
        run = 'npx eslint src/a.test.tsx && npx vitest run src/a.test.tsx > log 2>&1; echo vitest=$?; rg "Tests " log'
        self.assertEqual(size(run), "small")
        self.assertEqual(size("echo $(npx vitest run)"), "big")  # a command substitution runs it

    def test_narrow_runs_are_small_whole_runs_are_big(self):
        small = ["npx vitest run src/a.test.ts", "uv run pytest tests/test_x.py -q", "pytest tests -k login",
                 "npx vitest run -t 'saves draft'", "pytest tests/test_x.py::test_y", "npx tsc --noEmit",
                 "npx vitest run src/a.test.tsx > /tmp/out 2>&1; tail -5 /tmp/out", "npm test -- src/a.test.ts",
                 "npm run test:unit -- -t foo", "pytest tests/test_a.py -n 1",
                 "npx vitest run src/a.test.ts 2>&1 | tail -n 40", "go test ./pkg/x -run TestFoo",
                 "npx prettier --check src/a.ts && npx eslint src/a.ts src/b.tsx",
                 "npx eslint --max-warnings 0 src/a.ts", "ruff check app/x.py", "uv run ruff format app/x.py",
                 "npx markdownlint-cli2 docs/a.md", "markdownlint README.md",
                 "npx prettier --write $(cat /tmp/changed)", "npx eslint `cat /tmp/changed`",
                 "npx eslint $(git diff --name-only origin/main -- '*.ts' | rg -v d.ts)"]
        big = ["npx vitest run", "uv run pytest tests/", "npx vitest run src/pages src/components",
               "npm run build", "npm run typecheck", "npx eslint $(git ls-files)", "npm ci && npm test",
               "npx vitest related --run src/components/table/DataTable.tsx",
               "npx jest --findRelatedTests src/a.ts", "npx jest --onlyChanged",
               "npx vitest run --changed origin/main",
               "npx prettier --check .", "npx eslint .", "npx eslint src", "ruff check .", "npx eslint 'src/**/*.ts'",
               "npx prettier --check src/a.ts && npx vitest run", "npx playwright test",
               "npx tsc --noEmit && npx vitest run", "npx playwright test e2e/a.spec.ts",
               "npx playwright test -c e2e/playwright.config.ts", "npx jest -c jest.config.js",
               "pytest tests --ignore tests/test_slow.py", "npx vitest run --config vite.config.ts",
               "pytest tests/test_a.py -n 8", "npm run test:e2e -- e2e/a.spec.ts"]
        for s in small:
            with self.subTest(s=s):
                self.assertEqual(size(s), "small")
        for b in big:
            with self.subTest(b=b):
                self.assertEqual(size(b), "big")
        self.assertEqual(size("npx vitest run", RUNNER_POOL_SIZE="small"), "small")

    def test_git_and_package_installs_cost_no_tokens_and_an_unknown_command_takes_one(self):
        for cmd in ["git commit -m x", "git -C /wt commit -q -m 'fix push'", "npm ci --no-audit --no-fund",
                    "pnpm install --frozen-lockfile", "npm ci --prefix /tmp/x",
                    'git add a.ts && git commit -q -m "x" 2>&1 | rg -v "^\\[|npm warn"; git log --oneline -1',
                    "git commit -q -m 'fix: keep a; and | npm test in the message'",
                    "git add a && git commit -m x", "git status && git add -A && git commit -qm x && git log -1"]:
            with self.subTest(cmd=cmd):
                self.assertEqual(size(cmd), "none")
        self.assertEqual(size("node scripts/check-keys.mjs"), "small")
        with tempfile.TemporaryDirectory() as d:
            make_hook(os.path.join(d, "light.sh"), "#!/bin/bash\n# runs npm test in CI\ngit status\nnode check.mjs\n")
            make_hook(os.path.join(d, "full.sh"), "#!/bin/bash\nset -e\n.venv/bin/python -m pytest tests\n")
            self.assertEqual(size("bash light.sh", d), "small")
            self.assertEqual(size("./full.sh", d), "big")

    def test_a_push_that_runs_a_pre_push_hook_costs_no_tokens(self):
        with tempfile.TemporaryDirectory() as d:
            subprocess.run(["git", "init", "-q", d], check=True)
            make_hook(os.path.join(d, ".git", "hooks", "pre-push"))
            for cmd in ["git push", "git push --force-with-lease origin HEAD", "git push --no-verify",
                        "git add a && git commit -m x && git push -q origin main",
                        "git fetch -q && git rebase origin/main && git push --force-with-lease"]:
                with self.subTest(cmd=cmd):
                    self.assertEqual(size(cmd, d), "none")
            self.assertEqual(size(f"git -C {d} push", "/"), "none")
            make_hook(os.path.join(d, ".git", "hooks", "pre-commit"))
            self.assertEqual(size("git commit -m x && git push", d), "none")  # a hooked commit runs at once too

    def test_a_chain_of_a_push_and_a_vitest_run_still_pays_for_the_vitest_run(self):
        with tempfile.TemporaryDirectory() as d:
            subprocess.run(["git", "init", "-q", d], check=True)
            make_hook(os.path.join(d, ".git", "hooks", "pre-push"))
            self.assertEqual(size("npx vitest run && git push", d), "big")
            self.assertEqual(size("npx vitest run src/a.test.ts && git push", d), "small")


class PreCommitSizeTest(unittest.TestCase):
    def test_one_scanner_or_linter_hook_is_small(self):
        for cmd in ["pre-commit run semgrep --files a.py b.py", "uv run pre-commit run --hook-stage pre-push trivy-fs --all-files",
                    "uv run --no-project --with pre-commit pre-commit run eslint 2>&1 | tail -5",
                    "pre-commit run trivy-fs --hook-stage pre-push --from-ref origin/main --to-ref HEAD",
                    "pre-commit run gitleaks --from-ref=origin/main --to-ref=HEAD", "SKIP=x pre-commit run markdownlint-cli2",
                    "pre-commit run --verbose semgrep --files a.py",
                    "pre-commit run prettier --files $(git diff --name-only main)"]:
            with self.subTest(cmd=cmd):
                self.assertEqual(size(cmd), "small")

    def test_every_other_pre_commit_run_stays_big(self):
        for cmd in ["pre-commit run", "pre-commit run --all-files", "pre-commit run --hook-stage pre-push --from-ref a --to-ref b",
                    "pre-commit run pytest --hook-stage pre-push", "pre-commit run --files semgrep", "pre-commit run semgrep -a",
                    "pre-commit run eslint --all-files", "pre-commit run --hook-stage semgrep",
                    "pre-commit run semgrep --files a.py; npm test"]:
            with self.subTest(cmd=cmd):
                self.assertEqual(size(cmd), "big")


class RelatedSizeTest(unittest.TestCase):
    """`vitest related <files>` is sized by the test files its import graph reaches, not as a third of the suite."""

    def setUp(self):
        self.dir = os.path.realpath(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.dir, True)
        self.write("vite.config.ts", "export default {}\n")
        self.write("package.json", "{}\n")
        self.write("src/a.ts", "export const a = 1\n")
        self.write("src/b.ts", "import { a } from './a'\nexport const b = a\n")
        self.write("src/a.test.ts", "import { a } from './a'\n")
        self.write("src/b.test.ts", "import { b } from '@src/b'\n")
        self.write("src/shared.ts", "export const s = 1\n")
        for i in range(21):
            self.write(f"src/s{i}.test.ts", "import { s } from './shared'\n")

    def write(self, name, text):
        path = os.path.join(self.dir, name)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w") as f:
            f.write(text)

    def module(self):
        import importlib.machinery, importlib.util
        loader = importlib.machinery.SourceFileLoader("runner_pool_kind", RUN)
        rp = importlib.util.module_from_spec(importlib.util.spec_from_loader(loader.name, loader))
        loader.exec_module(rp)
        return rp

    def kind(self, cmd):
        rp = self.module()
        here = os.getcwd()
        os.chdir(self.dir)
        try:
            return rp.kind_of(cmd)
        finally:
            os.chdir(here)

    def node_takes(self, cmd, kinds, batch_max=None):
        rp = self.module()
        rp.DIR = self.dir  # no node is marked down or failed in a fresh directory
        here = os.getcwd()
        os.chdir(self.dir)
        try:
            plan = {"tried": set(), "lock": "package-lock.json", "cmd": cmd, "repo": "proj"}
            return rp.usable(plan, {"host": "n", "checks": {"npm"}, "kinds": set(kinds.split(",")),
                                    "batch_max": batch_max}) is None
        finally:
            os.chdir(here)

    def test_a_few_reached_test_files_make_a_small_test_run(self):
        cmd = "npx vitest related --run src/a.ts > rel.log 2>&1"
        self.assertEqual(size(cmd, cwd=self.dir), "small")  # a.test.ts, and b.test.ts through b.ts
        self.assertEqual(self.kind(cmd), "test")

    def test_more_than_twenty_reached_test_files_run_big_and_count_as_a_batch_for_nodes(self):
        cmd = "npx vitest related --run src/shared.ts"
        self.assertEqual(size(cmd, cwd=self.dir), "big")
        self.assertEqual(self.kind(cmd), "batch")
        self.assertEqual(self.kind("npx vitest run"), "suite")

    def test_a_node_taking_batches_takes_a_wide_related_run_but_not_a_whole_suite(self):
        self.assertTrue(self.node_takes("npx vitest related --run src/shared.ts", "check,batch"))
        self.assertFalse(self.node_takes("npx vitest run", "check,batch"))

    def test_a_node_with_a_batch_cap_takes_only_batches_reaching_at_most_that_many_test_files(self):
        cmd = "npx vitest related --run src/shared.ts"  # reaches 21 test files
        self.assertTrue(self.node_takes(cmd, "check,batch", batch_max=21))
        self.assertFalse(self.node_takes(cmd, "check,batch", batch_max=20))
        self.assertTrue(self.node_takes("npm run type-check", "check,batch", batch_max=20))

    def test_a_node_set_to_take_suites_still_takes_batches(self):
        self.assertTrue(self.node_takes("npx vitest related --run src/shared.ts", "check,suite"))
        self.assertTrue(self.node_takes("npx vitest run", "check,suite"))

    def test_type_only_imports_are_not_followed(self):
        for i in range(21):
            self.write(f"src/t{i}.test.ts", "import type { a } from './a'\nexport type { b } from './b'\n")
        self.assertEqual(size("npx vitest related --run src/a.ts", cwd=self.dir), "small")

    def test_an_alias_to_one_index_file_does_not_reach_every_index_file(self):
        self.write("src/constants/index.ts", "export const c = 1\n")
        self.write("src/pages/x/index.ts", "export const x = 1\n")
        self.write("src/uses.ts", "import { c } from '@constants/index'\n")
        for i in range(21):
            self.write(f"src/u{i}.test.ts", "import './uses'\n")
        self.assertEqual(size("npx vitest related --run src/pages/x/index.ts", cwd=self.dir), "small")
        self.assertEqual(size("npx vitest related --run src/constants/index.ts", cwd=self.dir), "big")

    def test_a_list_it_cannot_read_stays_big(self):
        for cmd in ["npx vitest related --run $F", "npx vitest related --run src/missing.ts",
                    "npx vitest related --run vite.config.ts", "npx vitest related --run 'src/*.ts'"]:
            with self.subTest(cmd=cmd):
                self.assertEqual(size(cmd, cwd=self.dir), "big")


class FolderSizeTest(unittest.TestCase):
    """A test run pointed at folders is sized by the test files they hold; folders holding half the project's tests
    or more are still the whole suite."""
    write, module, kind, node_takes = RelatedSizeTest.write, RelatedSizeTest.module, RelatedSizeTest.kind, \
        RelatedSizeTest.node_takes

    def setUp(self):
        RelatedSizeTest.setUp(self)  # src/ holds 23 test files
        for i in range(3):
            self.write(f"src/pages/notebooks/n{i}.test.tsx", "\n")
        for i in range(25):
            self.write(f"src/pages/wide/w{i}.test.tsx", "\n")
        self.write("pyproject.toml", "[project]\n")
        for i in range(2):
            self.write(f"tests/unit/cores/test_c{i}.py", "\n")
        for i in range(30):
            self.write(f"tests/unit/test_u{i}.py", "\n")

    def test_a_folder_with_a_few_test_files_makes_a_small_test_run(self):
        for cmd in ["npx vitest run src/pages/notebooks", "uv run pytest -q -p no:testmon tests/unit/cores"]:
            with self.subTest(cmd=cmd):
                self.assertEqual(size(cmd, cwd=self.dir), "small")
                self.assertEqual(self.kind(cmd), "test")

    def test_a_folder_with_many_test_files_runs_big_and_counts_as_a_batch_for_nodes(self):
        cmd = "npx vitest run src/pages/wide > out.log 2>&1"
        self.assertEqual(size(cmd, cwd=self.dir), "big")
        self.assertEqual(self.kind(cmd), "batch")
        self.assertTrue(self.node_takes(cmd, "check,batch", batch_max=25))
        self.assertFalse(self.node_takes(cmd, "check,batch", batch_max=24))

    def test_folders_holding_half_the_tests_or_more_are_the_whole_suite(self):
        for cmd in ["npx vitest run src", "uv run pytest -q tests/unit", "uv run pytest .", "npx vitest run",
                    "npx vitest run $DIR", "npx vitest run 'src/pages/*'", "npx vitest run src/missing"]:
            with self.subTest(cmd=cmd):
                self.assertEqual(size(cmd, cwd=self.dir), "big")
                self.assertEqual(self.kind(cmd), "suite")

    def test_a_name_filter_still_makes_a_folder_run_small(self):
        self.assertEqual(size("uv run pytest tests/unit -k login", cwd=self.dir), "small")


class ListedTest(unittest.TestCase):
    """`vitest run $(cat tests.txt)`, the pull request check: a short list of files runs as those files."""

    def tree(self, d, n):
        names = [f"src/t{i}.test.ts" for i in range(n)]
        os.makedirs(os.path.join(d, "src"))
        for name in names:
            open(os.path.join(d, name), "w").close()
        with open(os.path.join(d, "tests.txt"), "w") as f:
            f.write("\n".join(names) + "\n")
        return names

    def ran(self, cmd, d):
        """The command as runner-pool ran and logged it."""
        subprocess.run([RUN, cmd], capture_output=True, cwd=d, env=dict(BASE, RUNNER_POOL_DIR=d))
        with open(os.path.join(d, "runs.jsonl")) as f:
            return json.loads(f.readlines()[-1])["cmd"]

    def test_a_short_list_of_test_files_is_a_small_run_of_those_files(self):
        with tempfile.TemporaryDirectory() as d:
            self.tree(d, 3)
            self.assertEqual(size("npx vitest run $(cat tests.txt) > t.log 2>&1", cwd=d), "small")
            self.assertIn("src/t0.test.ts src/t1.test.ts src/t2.test.ts", self.ran("true vitest run $(cat tests.txt)", d))

    def test_a_long_list_or_one_that_is_not_all_files_here_stays_as_written(self):
        with tempfile.TemporaryDirectory() as d:
            self.tree(d, 21)
            self.assertEqual(size("npx vitest run $(cat tests.txt)", cwd=d), "big")
        for words in ("src/t0.test.ts src/missing.test.ts", "src/t0.test.ts ../x.test.ts", "/etc/hosts", ""):
            with tempfile.TemporaryDirectory() as d:
                self.tree(d, 1)
                with open(os.path.join(d, "tests.txt"), "w") as f:
                    f.write(words)
                self.assertEqual(size("npx vitest run $(cat tests.txt)", cwd=d), "big", words)

    def test_a_file_read_by_anything_but_a_test_runner_is_left_alone(self):
        with tempfile.TemporaryDirectory() as d:
            self.tree(d, 2)
            for cmd in ("echo $(cat tests.txt)", "true vitest run; echo $(cat tests.txt)"):
                self.assertIn("echo $(cat tests.txt)", self.ran(cmd, d))


class TokenTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.env = dict(BASE, RUNNER_POOL_DIR=self.dir, RUNNER_POOL_TOKENS="3", RUNNER_POOL_BIG="2", RUNNER_POOL_WAIT_MAX="30",
                        RUNNER_POOL_MEM_MIN="0", RUNNER_POOL_SMALL_LANE="0")

    def go(self, label, out, **env):
        t0 = time.time()
        p = subprocess.run([RUN, label], capture_output=True, text=True, env=dict(self.env, **env))
        out.append((time.time() - t0, p.stdout.strip(), p.returncode))

    def parallel(self, labels, gap=0.2, sizes=None, **env):
        out = []
        ts = [threading.Thread(target=self.go, args=(l, out), kwargs=dict(env, **({"RUNNER_POOL_SIZE": sizes[i]} if sizes else {})))
              for i, l in enumerate(labels)]
        t0 = time.time()
        for t in ts:
            t.start()
            time.sleep(gap)
        for t in ts:
            t.join()
        return time.time() - t0, out

    def test_small_runs_share_the_pool(self):
        took, out = self.parallel(["sleep 1.5 # pytest a.py"] * 3, RUNNER_POOL_SIZE="small")
        self.assertLess(took, 4.0)  # one after another would take 4.5+

    def limited(self, label, limit, **env):
        t0 = time.time()
        p = subprocess.run([RUN, "--limit", str(limit), label], capture_output=True, text=True, env=dict(self.env, **env), timeout=60)
        return p, time.time() - t0

    def test_a_run_past_its_limit_is_stopped_with_everything_it_started(self):
        pid = os.path.join(self.dir, "pid")
        p, took = self.limited(f"trap '' TERM; echo started; sleep 47 & echo $! > {pid}; wait; sleep 48", 1)
        self.assertEqual((p.returncode, p.stdout), (124, "started\n"), p.stderr)
        self.assertIn("stopped after 1s", p.stderr)
        self.assertLess(took, 30)
        with open(pid) as f:
            self.assertNotEqual(subprocess.run(["kill", "-0", f.read().strip()], capture_output=True).returncode, 0)
        with open(os.path.join(self.dir, "runs.jsonl")) as f:
            self.assertEqual(json.loads(f.read())["code"], 124)
        self.assertTrue(try_hold(os.path.join(self.dir, "tok0.lock")))  # its tokens are free again

    def test_an_install_that_holds_no_tokens_is_held_to_the_limit_too(self):
        make_hook(os.path.join(self.dir, "pnpm"), "#!/bin/sh\necho jobs=$MAKEFLAGS\nsleep 47\n")
        p, took = self.limited("pnpm install", 1, PATH=f"{self.dir}:{os.environ['PATH']}", MAKEFLAGS="")
        self.assertEqual((p.returncode, p.stdout), (124, "jobs=\n"), p.stderr)  # its own worker count is left alone
        self.assertLess(took, 30)

    def test_a_run_within_its_limit_keeps_its_exit_code(self):
        self.assertEqual(self.limited("exit 3", 30)[0].returncode, 3)

    def gives_way(self, *argv, **env):
        for tool in ("gradlew", "pytest"):
            make_hook(os.path.join(self.dir, tool), "#!/bin/sh\nps -o pri=,nice= -p $$\n")
        p = subprocess.run([RUN, *argv], capture_output=True, text=True, timeout=60, cwd=self.dir,
                           env=dict(self.env, PATH=f"{self.dir}:{os.environ['PATH']}", **env))
        self.assertEqual(p.returncode, 0, p.stderr)
        pri, nice = map(int, p.stdout.split())
        return pri <= 20 if sys.platform == "darwin" else nice >= 10  # macOS: 31 at most as usual, 20 in the utility class

    def test_a_build_gives_way_to_other_programs(self):
        with open(os.path.join(self.dir, "release.sh"), "w") as f:
            f.write("./gradlew :app:assembleRelease\n")
        self.assertTrue(self.gives_way("--", "gradlew", ":app:assembleRelease"))
        self.assertTrue(self.gives_way("gradlew bundleRelease -Pimage=app:latest"))
        self.assertTrue(self.gives_way("--", "bash", "release.sh"))
        self.assertFalse(self.gives_way("--", "gradlew", ":app:assembleRelease", RUNNER_POOL_LOW_BUILDS="0"))

    def test_a_run_with_tests_in_it_keeps_its_priority(self):
        with open(os.path.join(self.dir, "check.sh"), "w") as f:
            f.write("true ./gradlew :app:assembleDebug\n./gradlew connectedAndroidTest\n")
        self.assertFalse(self.gives_way("--", "pytest", "a_test.py"))
        self.assertFalse(self.gives_way("true gradlew assembleDebug; pytest a_test.py"))
        self.assertFalse(self.gives_way("--", "bash", "check.sh"))

    def test_a_missing_build_tool_is_still_reported(self):
        p = subprocess.run([RUN, "--", "no-such/gradlew", "assembleRelease"], capture_output=True, text=True, timeout=60, env=self.env)
        self.assertEqual(p.returncode, 127)
        self.assertIn("command not found: no-such/gradlew", p.stderr)

    def test_waiting_for_tokens_does_not_count_toward_the_limit(self):
        held = [try_hold(os.path.join(self.dir, f"tok{i}.lock")) for i in range(3)]
        threading.Timer(4, lambda: [os.close(fd) for fd in held]).start()
        p, took = self.limited("echo ran", 2)
        self.assertGreater(took, 3.5)
        self.assertEqual((p.returncode, p.stdout), (0, "ran\n"), p.stderr)

    def test_a_limit_that_is_not_a_number_of_seconds_is_refused(self):
        for bad in ("soon", "0", "-5"):
            with self.subTest(bad=bad):
                p, _ = self.limited("echo ran", bad)
                self.assertEqual((p.returncode, p.stdout), (1, ""))
                self.assertIn("--limit", p.stderr)

    def test_two_big_runs_do_not_fit_together(self):
        took, out = self.parallel(["sleep 1.5; echo $RUNNER_POOL_WORKERS"] * 2, RUNNER_POOL_SIZE="big")
        self.assertGreater(took, 3.0)
        self.assertEqual([o[1] for o in out], ["2", "2"])

    def test_big_runs_go_in_arrival_order(self):
        took, out = self.parallel([f"sleep 1; echo {i}" for i in range(4)], gap=0.4, RUNNER_POOL_SIZE="big", RUNNER_POOL_BIG="3")
        self.assertEqual([o[1] for o in out], ["0", "1", "2", "3"])

    def test_small_runs_leave_a_waiting_big_run_its_tokens(self):
        # a small run holds 1 of 3; a big run (3) waits; later small runs must not slip in ahead of it
        took, out = self.parallel(["sleep 2; echo s1", "sleep 0.5; echo big", "sleep 0.5; echo s2"], gap=0.4,
                                  sizes=["small", "big", "small"], RUNNER_POOL_BIG="3")
        self.assertEqual([o[1] for o in out], ["s1", "big", "s2"])

    def test_a_small_run_takes_a_lane_token_while_a_big_run_waits(self):
        # 4 tokens, lane 1: big runs share 3. One big run holds them, a second waits; a small run starts at once.
        took, out = self.parallel(["sleep 2; echo big1", "sleep 2; echo big2", "echo small"], gap=0.4,
                                  sizes=["big", "big", "small"], RUNNER_POOL_TOKENS="4", RUNNER_POOL_BIG="3", RUNNER_POOL_SMALL_LANE="1")
        self.assertLess(next(o for o in out if o[1] == "small")[0], 1.0)
        self.assertEqual([o[1] for o in out], ["small", "big1", "big2"])

    def test_big_runs_leave_the_lane_to_small_runs(self):
        # 4 tokens would fit two runs of 2, but 2 of them are the small runs' lane
        took, out = self.parallel(["sleep 1.5; echo $RUNNER_POOL_WORKERS"] * 2, RUNNER_POOL_SIZE="big", RUNNER_POOL_TOKENS="4",
                                  RUNNER_POOL_BIG="2", RUNNER_POOL_SMALL_LANE="2")
        self.assertGreater(took, 3.0)
        self.assertEqual([o[1] for o in out], ["2", "2"])
        r = subprocess.run([RUN, "echo $RUNNER_POOL_WORKERS"], capture_output=True, text=True,
                           env=dict(self.env, RUNNER_POOL_SIZE="big", RUNNER_POOL_TOKENS="4", RUNNER_POOL_BIG="3", RUNNER_POOL_SMALL_LANE="2"))
        self.assertEqual(r.stdout.strip(), "2")  # a big run is capped to the tokens outside the lane

    def test_low_memory_waits_only_when_others_hold_tokens(self):
        alone = []
        self.go("true", alone, RUNNER_POOL_MEM_MIN="101")
        self.assertLess(alone[0][0], 1.0)  # admitted at once
        took, out = self.parallel(["sleep 1.5; echo first", "echo second"], gap=0.4, RUNNER_POOL_SIZE="small",
                                  RUNNER_POOL_MEM_MIN="101")
        second = next(o for o in out if o[1] == "second")
        self.assertGreater(second[0], 0.8)  # waited for the first run although a token was free

    def fake_sysctl(self, level):
        d = tempfile.mkdtemp()
        with open(os.path.join(d, "sysctl"), "w") as f:
            f.write(f"#!/bin/sh\necho {level}\n")
        os.chmod(os.path.join(d, "sysctl"), 0o755)
        return f"{d}:{os.environ['PATH']}"

    def test_memory_pressure_waits_only_when_others_hold_tokens(self):
        # macOS reports a high free percentage while it swaps; the kernel's pressure level is what says stop
        for level, order in (("2", ["first", "second"]), ("1", ["second", "first"])):
            took, out = self.parallel(["sleep 1.5; echo first", "echo second"], gap=0.4, RUNNER_POOL_SIZE="small",
                                      RUNNER_POOL_MEM_MIN="1", PATH=self.fake_sysctl(level))
            self.assertEqual([o[1] for o in out], order, level)

    def test_only_one_whole_test_suite_runs_at_once(self):
        # 6 tokens fit three runs of 2, but a suite grows after it starts: a second one waits, a build does not
        took, out = self.parallel(["sleep 1.5; true vitest; echo s1", "sleep 0.2; true vitest; echo s2", "sleep 0.6; echo build"],
                                  gap=0.3, RUNNER_POOL_SIZE="big", RUNNER_POOL_TOKENS="6")
        self.assertEqual([o[1] for o in out], ["build", "s1", "s2"])  # build before s1: it did not queue behind s2

    def test_a_whole_suite_named_only_in_an_echo_is_not_a_whole_suite(self):
        took, out = self.parallel(["sleep 1.5; echo a; echo vitest=$?", "sleep 0.2; echo b; echo vitest=$?"],
                                  gap=0.3, RUNNER_POOL_SIZE="big", RUNNER_POOL_TOKENS="6")
        self.assertEqual([o[1].split()[0] for o in out], ["b", "a"])

    def fake_vm_stat(self, free_gib):
        d = tempfile.mkdtemp()
        with open(os.path.join(d, "vm_stat"), "w") as f:
            f.write(f"#!/bin/sh\necho 'Mach Virtual Memory Statistics: (page size of 16384 bytes)'\n"
                    f"echo 'Pages free: {int(free_gib * 65536)}.'\necho 'Pages inactive: 0.'\n")
        os.chmod(os.path.join(d, "vm_stat"), 0o755)
        return f"{d}:{os.environ['PATH']}"

    @unittest.skipUnless(sys.platform == "darwin", "reads vm_stat")
    def test_a_second_suite_waits_for_memory_while_a_build_goes_past(self):
        # two suite slots, 5 GiB a suite: with 8 GiB free the first suite still owes almost 5, so the second waits
        took, out = self.parallel(["sleep 1.5; true vitest; echo s1", "sleep 0.5; true vitest; echo s2", "sleep 0.3; echo build"],
                                  gap=0.3, RUNNER_POOL_SIZE="big", RUNNER_POOL_TOKENS="7", RUNNER_POOL_SUITES="2",
                                  RUNNER_POOL_SUITE_MEM="5", PATH=self.fake_vm_stat(8))
        self.assertEqual([o[1] for o in out], ["build", "s1", "s2"])

    @unittest.skipUnless(sys.platform == "darwin", "reads vm_stat")
    def test_a_second_suite_starts_when_memory_has_room(self):
        took, out = self.parallel(["sleep 1.5; true vitest; echo s1", "sleep 0.2; true vitest; echo s2"],
                                  gap=0.3, RUNNER_POOL_SIZE="big", RUNNER_POOL_TOKENS="7", RUNNER_POOL_SUITES="2",
                                  RUNNER_POOL_SUITE_MEM="5", PATH=self.fake_vm_stat(20))
        self.assertEqual([o[1] for o in out], ["s2", "s1"])

    def test_a_run_of_a_listed_or_changed_set_is_not_a_whole_suite(self):
        # the tests CI picks for a pull request: a file list, --changed, or vitest list; big but not a suite
        for narrowed in ("true vitest run $(cat /dev/null)", "true vitest run --changed origin/main", "true vitest list --filesOnly"):
            took, out = self.parallel(["sleep 1.5; true vitest; echo a", f"sleep 0.2; {narrowed}; echo b"],
                                      gap=0.3, RUNNER_POOL_SIZE="big", RUNNER_POOL_TOKENS="6")
            self.assertEqual([o[1] for o in out], ["b", "a"], narrowed)

    def test_a_related_run_is_not_a_whole_suite(self):
        took, out = self.parallel(["sleep 1.5; true vitest; echo a", "sleep 0.2; true vitest related x.ts; echo b"],
                                  gap=0.3, RUNNER_POOL_SIZE="big", RUNNER_POOL_TOKENS="6")
        self.assertEqual([o[1] for o in out], ["b", "a"])

    def test_a_big_run_of_named_test_files_is_not_a_whole_suite(self):
        took, out = self.parallel(["sleep 1.5; true vitest run a.test.ts; echo a", "sleep 0.2; true npx vitest run b.test.tsx c.test.tsx; echo b"],
                                  gap=0.3, RUNNER_POOL_SIZE="big", RUNNER_POOL_TOKENS="6")
        self.assertEqual([o[1] for o in out], ["b", "a"])

    def test_the_settings_file_applies_and_the_environment_wins(self):
        path = os.path.join(self.dir, "settings")
        with open(path, "w") as f:
            f.write("# sizes\nRUNNER_POOL_SIZE=small\nNOT_OURS=1\n")
        out = []  # the settings file sizes a bare echo small; the environment's big wins
        self.go("echo $RUNNER_POOL_WORKERS $NOT_OURS", out, RUNNER_POOL_SETTINGS=path)
        self.go("echo $RUNNER_POOL_WORKERS", out, RUNNER_POOL_SETTINGS=path, RUNNER_POOL_SIZE="big")
        self.assertEqual([o[1] for o in out], ["1", "2"])  # read from the file, only RUNNER_POOL_ keys; the env wins

    def test_a_run_past_the_wait_limit_keeps_its_place_and_starts(self):
        out = []
        t = threading.Thread(target=self.go, args=("sleep 3", out), kwargs={"RUNNER_POOL_SIZE": "big", "RUNNER_POOL_BIG": "3"})
        t.start()
        time.sleep(0.5)
        r = subprocess.run([RUN, "echo ran"], env=dict(self.env, RUNNER_POOL_WAIT_MAX="1"), capture_output=True, text=True)
        t.join()
        self.assertEqual((r.returncode, r.stdout.strip()), (0, "ran"))
        self.assertIn("still waiting", r.stderr)
        self.assertIn("sleep 3", r.stderr)  # who held the tokens

    def test_a_wait_whose_shell_is_gone_leaves_the_queue(self):
        holder = subprocess.Popen([RUN, "sleep 8"], env=dict(self.env, RUNNER_POOL_SIZE="big", RUNNER_POOL_BIG="3"))
        try:
            for _ in range(100):  # until it holds them, or the second run may take them first
                if json.loads(subprocess.run([RUN, "--status", "--json"], capture_output=True, text=True,
                                             env=self.env).stdout)["tokens_in_use"] == 3:
                    break
                time.sleep(0.1)
            shell = subprocess.Popen(["bash", "-c", f"{Q} 'echo ran' & echo $!; wait"], stdout=subprocess.PIPE, text=True,
                                     env=dict(self.env, RUNNER_POOL_SIZE="big"))
            pid = int(shell.stdout.readline())
            status = lambda: json.loads(subprocess.run([RUN, "--status", "--json"], capture_output=True, text=True,
                                                       env=self.env).stdout)["waiting"]
            for _ in range(50):
                if status():
                    break
                time.sleep(0.1)
            self.assertEqual([w["pid"] for w in status()], [pid])
            shell.kill()
            shell.wait()
            shell.stdout.close()
            for _ in range(50):
                if not status():
                    break
                time.sleep(0.1)
            self.assertEqual(status(), [])
        finally:
            holder.kill()
            holder.wait()

    def test_tokens_stay_taken_when_the_wrapper_is_killed(self):
        p = subprocess.Popen([RUN, "sleep 4"], env=dict(self.env, RUNNER_POOL_SIZE="big", RUNNER_POOL_BIG="3"))
        for _ in range(100):  # until it holds them: a fixed pause loses the race on a busy machine
            if json.loads(subprocess.run([RUN, "--status", "--json"], capture_output=True, text=True,
                                         env=self.env).stdout)["tokens_in_use"] == 3:
                break
            time.sleep(0.1)
        p.kill()
        p.wait()
        t0 = time.time()
        r = subprocess.run([RUN, "true"], env=dict(self.env, RUNNER_POOL_WAIT_MAX="1"), capture_output=True)
        self.assertEqual(r.returncode, 0)
        self.assertGreater(time.time() - t0, 2.0)  # it waited for the orphaned command to end

    def test_worker_caps_and_exit_codes(self):
        env = dict(self.env, RUNNER_POOL_SIZE="big", RUNNER_POOL_BIG="2", MAKEFLAGS="-j1 -s")
        r = subprocess.run([RUN, "echo $MAKEFLAGS $VITEST_MAX_THREADS $RUST_TEST_THREADS"], env=env,
                           capture_output=True, text=True)
        self.assertEqual(r.stdout.strip(), "-j1 -s 2 2")
        r = subprocess.run([RUN, "kill -TERM $$"], env=self.env, capture_output=True)
        self.assertEqual(r.returncode, 143)
        p = subprocess.Popen([RUN, "trap 'exit 0' TERM; sleep 30 & wait"], env=self.env)
        time.sleep(0.8)
        t0 = time.time()
        p.terminate()
        self.assertEqual(p.wait(), 143)
        self.assertLess(time.time() - t0, 2.0)  # does not sit out the 3 s grace once the command is gone
        with tempfile.TemporaryDirectory() as d:
            jest = os.path.join(d, "jest")
            make_hook(jest, '#!/bin/sh\necho "$@"\n')
            r = subprocess.run([RUN, "--", jest, "src"], env=env, capture_output=True, text=True)
            self.assertEqual(r.stdout.strip(), "src --maxWorkers=2")


class StatusJsonTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.env = dict(BASE, RUNNER_POOL_DIR=self.dir, RUNNER_POOL_TOKENS="3", RUNNER_POOL_BIG="2", RUNNER_POOL_WAIT_MAX="30",
                        RUNNER_POOL_MEM_MIN="0", RUNNER_POOL_SMALL_LANE="0")

    def status(self, *flags):
        return subprocess.run([RUN, "--status", *flags], capture_output=True, text=True, env=self.env).stdout

    def test_all_tokens_are_free_when_nothing_runs(self):
        d = json.loads(self.status("--json"))
        self.assertEqual(d["tokens"], 3)
        self.assertEqual(d["tokens_free"], d["tokens"])
        self.assertEqual(d["tokens_in_use"], 0)
        self.assertEqual(d["holders"], [])
        self.assertEqual(d["waiting"], [])
        self.assertIsNone(d["services"])
        self.assertEqual(len(d["load"]), 3)

    def test_a_held_run_is_listed_and_takes_its_tokens(self):
        p = subprocess.Popen([RUN, "sleep 3"], env=dict(self.env, RUNNER_POOL_SIZE="big"))
        try:
            for _ in range(50):
                d = json.loads(self.status("--json"))
                if d["holders"]:
                    break
                time.sleep(0.1)
            self.assertEqual([(h["cmd"], h["tokens"], h["held"]) for h in d["holders"]], [("sleep 3", 2, 2)])
            self.assertEqual(d["tokens_free"], 1)
            self.assertEqual(d["tokens_in_use"], 2)
        finally:
            p.wait()

    def test_runs_name_their_wrapper_and_a_terminated_wait_leaves_the_queue(self):
        self.env["RUNNER_POOL_NODES"] = os.path.join(self.dir, "none")  # no node: each status call stays fast
        big = dict(self.env, RUNNER_POOL_SIZE="big")
        first = subprocess.Popen([RUN, "sleep 30"], env=big)
        second = None
        try:
            for _ in range(50):
                if json.loads(self.status("--json"))["holders"]:
                    break
                time.sleep(0.1)
            second = subprocess.Popen([RUN, "sleep 1"], env=big)
            for _ in range(50):
                d = json.loads(self.status("--json"))
                if d["waiting"]:
                    break
                time.sleep(0.1)
            self.assertIn(first.pid, [h["pid"] for h in d["holders"]])  # the waiting run may hold part of its tokens too
            self.assertEqual([(h["pid"], h["cmd"], h["node"]) for h in d["waiting"]], [(second.pid, "sleep 1", False)])
            second.terminate()  # what the dashboard's "Cancel this wait" sends
            second.wait(5)
            self.assertEqual(json.loads(self.status("--json"))["waiting"], [])
        finally:
            for p in (first, second):
                if p and p.poll() is None:
                    p.terminate()
                    p.wait(5)

    def test_defaults_wait_30_minutes_and_keep_a_small_run_lane(self):
        env = {k: v for k, v in self.env.items() if k not in ("RUNNER_POOL_WAIT_MAX", "RUNNER_POOL_SMALL_LANE")}
        d = json.loads(subprocess.run([RUN, "--status", "--json"], capture_output=True, text=True, env=env).stdout)
        self.assertEqual((d["wait_max"], d["small_lane"], d["big"]), (1800, 2, 1))  # 3 tokens: 2 lane, 1 shared

    def test_a_run_names_the_file_its_output_goes_to(self):
        import importlib.machinery, importlib.util
        loader = importlib.machinery.SourceFileLoader("runner_pool_script", RUN)
        rp = importlib.util.module_from_spec(importlib.util.spec_from_loader(loader.name, loader))
        loader.exec_module(rp)
        here = os.getcwd()
        for label, log in [("npm test > out.log 2>&1", "out.log"), ("npx vitest run >> /tmp/a/v.log", "/tmp/a/v.log"),
                           ("uv run pytest -q &> logs/p.log", "logs/p.log"), ("echo start > note.txt; npm test 1> t.log", "t.log"),
                           ("cd web && npm test > ../t.log; echo done", "t.log"), ("cd web && npm test > t.log", "web/t.log"),
                           ("npm test 2>&1 | tail -5", None), ("npm test 2> err.log", None), ("npm test > /dev/null", None)]:
            with self.subTest(label=label):
                self.assertEqual(rp.log_of(label), log and os.path.join(here, log))

    def test_status_json_passes_a_running_runs_log_through(self):
        p = subprocess.Popen([RUN, "sleep 3 > out.log 2>&1"], cwd=self.dir, env=self.env)
        try:
            for _ in range(50):
                d = json.loads(self.status("--json"))
                if d["holders"]:
                    break
                time.sleep(0.1)
            self.assertEqual([h["log"] for h in d["holders"]], [os.path.join(os.path.realpath(self.dir), "out.log")])
        finally:
            p.wait()

    def test_health_counts_tokens_the_queue_and_last_hours_waits(self):
        with open(os.path.join(self.dir, "runs.jsonl"), "w") as f:
            for waited in (2, 10, 600):
                f.write(json.dumps({"start": time.strftime("%Y-%m-%dT%H:%M:%S"), "host": "local", "waited": waited}) + "\n")
            f.write(json.dumps({"start": "2020-01-01T00:00:00", "host": "local", "waited": 9999}) + "\n")
        self.env["RUNNER_POOL_NODES"] = os.path.join(self.dir, "none")
        big = dict(self.env, RUNNER_POOL_SIZE="big")
        first = subprocess.Popen([RUN, "sleep 6"], env=big)
        second = None
        try:
            for _ in range(50):
                if json.loads(self.status("--json"))["holders"]:
                    break
                time.sleep(0.1)
            second = subprocess.Popen([RUN, "true"], env=big)
            for _ in range(50):
                d = json.loads(subprocess.run([RUN, "--health", "--json"], capture_output=True, text=True, env=self.env).stdout)
                if d["queue"]:
                    break
                time.sleep(0.1)
            self.assertEqual((d["tokens"], d["queue"], d["runs_last_hour"], d["wait_median_s"], d["wait_max_s"]),
                             (3, 1, 3, 10, 600))
            self.assertGreaterEqual(d["tokens_in_use"], 2)
            text = subprocess.run([RUN, "--health"], capture_output=True, text=True, env=self.env).stdout
            self.assertIn("queue: 1 big run(s) waiting", text)
            self.assertIn("longest 10m00s", text)
        finally:
            for p in (first, second):
                if p and p.poll() is None:
                    p.terminate()
                    p.wait(5)

    def test_plain_status_stays_text(self):
        out = self.status()
        self.assertRegex(out.splitlines()[0], r"^cores \d+, tokens 3 ")
        with self.assertRaises(ValueError):
            json.loads(out)


if __name__ == "__main__":
    unittest.main()


FAKE_SSH = """#!/bin/bash
# Stands in for ssh: runs the remote command here, in $HOME, as sshd would on the other machine.
while [ $# -gt 0 ]; do case "$1" in -R) echo "$2" >> "$HOME/forwards"; shift 2;; -o|-p|-l|-i) shift 2;; -*) shift;; *) break;; esac; done
host=$1; shift
[ "$host" = down ] && exit 255
cd "$HOME" && exec bash -c "$*"
"""
# Stands in for uv: `sync` counts itself, `run <tool>` runs the project's check.
FAKE_UV = """#!/bin/bash
case "$1" in sync) [ -f "$HOME/fail-sync" ] && exit 1; mkdir -p .venv/bin && echo synced >> "$HOME/synced"
  printf '#!/bin/sh\\nexec node check.js\\n' > .venv/bin/python; chmod +x .venv/bin/python;; run) exec node check.js;; esac
"""
CHECK_JS = """const fs = require('fs');
const read = f => fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim() : 'no';
console.log(`cwd=${process.cwd()} a=${read('a.txt')} new=${read('new.txt')} gone=${read('gone.txt')} build=${read('node_modules/.tmp/build.txt')}`);
process.exit(Number(read('code.txt')));
"""


class RemoteTest(unittest.TestCase):
    def setUp(self):
        self.tmp = os.path.realpath(tempfile.mkdtemp())
        self.home = os.path.join(self.tmp, "home")
        self.repo = os.path.join(self.tmp, "proj")
        os.makedirs(self.home)
        os.makedirs(self.repo)
        files = {"package.json": json.dumps({"name": "proj", "version": "1.0.0", "scripts": {
                     "type-check": "node check.js", "lint": "node check.js", "test": "node check.js"}}),
                 "package-lock.json": json.dumps({"name": "proj", "version": "1.0.0", "lockfileVersion": 3,
                     "requires": True, "packages": {"": {"name": "proj", "version": "1.0.0"}}}),
                 "check.js": CHECK_JS, "a.txt": "committed", "gone.txt": "here", "code.txt": "3",
                 ".gitignore": "node_modules/\nout.txt\n"}
        for name, body in files.items():
            with open(os.path.join(self.repo, name), "w") as f:
                f.write(body)
        git = lambda *a: subprocess.run(["git", "-C", self.repo, *a], check=True, capture_output=True)
        git("init", "-q")
        git("add", "-A")
        git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "base")
        with open(os.path.join(self.repo, "a.txt"), "w") as f:
            f.write("changed")  # uncommitted
        with open(os.path.join(self.repo, "new.txt"), "w") as f:
            f.write("yes")  # untracked
        os.remove(os.path.join(self.repo, "gone.txt"))  # deleted, not committed
        self.ssh = os.path.join(self.tmp, "fake-ssh")
        make_hook(self.ssh, FAKE_SSH)
        self.conf = os.path.join(self.tmp, "remote")
        self.held, self.lock = None, threading.Lock()
        self.addCleanup(self.release)
        self.bin = os.path.join(self.tmp, "bin")
        os.makedirs(self.bin)
        make_hook(os.path.join(self.bin, "docker"), "#!/bin/sh\ncat \"$(dirname \"$0\")/ports\" 2>/dev/null\n")
        make_hook(os.path.join(self.bin, "uv"), FAKE_UV)
        with open(os.path.join(self.home, ".bash_profile"), "w") as f:
            f.write(f"export PATH={self.bin}:$PATH\n")  # the login shell on the node finds the fakes first

    def release(self, held=None):
        """Closes the tokens run_here took, once: the timer and the next call may both try."""
        with self.lock:
            if self.held is not None and (held is None or held is self.held):
                for fd in self.held:
                    os.close(fd)
                self.held = None

    def run_here(self, cmd, host="node", nodes=None, busy=True, args=(), cwd=None, **extra):
        """Runs the command as a session would. `busy` keeps every token here taken for its first three seconds, so a
        check looks for a node (a check takes a free token here first) and still runs here if no node takes it."""
        with open(self.conf, "w") as f:
            f.write(nodes or f"{host} slots=1\n")
        self.release()  # a previous call's hold, if it has not ended yet
        if busy:
            tokens = os.path.join(self.tmp, "tokens")
            os.makedirs(tokens, exist_ok=True)
            held = [try_hold(os.path.join(tokens, f"tok{i}.lock")) for i in range(3)]
            self.held = held
            threading.Timer(3, self.release, [held]).start()
        env = dict(BASE, HOME=self.home, RUNNER_POOL_DIR=os.path.join(self.tmp, "tokens"), RUNNER_POOL_NODES=self.conf,
                   PATH=f"{self.bin}:{os.environ['PATH']}",
                   RUNNER_POOL_REMOTE_SSH=self.ssh, RUNNER_POOL_TOKENS="3", RUNNER_POOL_BIG="2", RUNNER_POOL_SMALL_LANE="0",
                   RUNNER_POOL_MEM_MIN="0", RUNNER_POOL_WAIT_MAX="30", **extra)
        p = subprocess.run([RUN, *args, cmd], cwd=cwd or self.repo, capture_output=True, text=True, env=env, timeout=120)
        out = os.path.join(self.repo, "out.txt")
        if not os.path.exists(out):
            return p, p.stdout
        with open(out) as f:
            text = f.read()
        os.remove(out)
        return p, text

    def test_a_whole_check_runs_on_the_remote_with_the_working_tree_as_it_is(self):
        p, out = self.run_here("npm run type-check > out.txt 2>&1")
        self.assertEqual(p.returncode, 3, p.stderr)
        self.assertIn("running on node", p.stderr)
        self.assertIn(os.path.join(self.home, ".cache", "runner-pool-remote", "proj"), out)
        self.assertIn("a=changed new=yes gone=no", out)
        with open(os.path.join(self.repo, "a.txt"), "w") as f:
            f.write("again")
        os.remove(os.path.join(self.repo, "new.txt"))  # sent last time, gone now
        p, out = self.run_here("npm run type-check 2>&1 | tail -3")
        self.assertIn("a=again new=no", out)
        self.assertIn("running on node", p.stderr)

    def node_git(self, *args):
        slot = os.path.join(self.home, ".cache", "runner-pool-remote", "proj", "slot0")
        p = subprocess.run(["git", "-C", slot, *args], capture_output=True, text=True)
        return p.stdout.strip() if p.returncode == 0 else None

    def add_origin(self, url):
        git = lambda *a: subprocess.run(["git", "-C", self.repo, *a], check=True, capture_output=True)
        git("remote", "add", "origin", url)
        if os.path.isdir(url):
            git("fetch", "-q", "origin")
            git("remote", "set-head", "origin", "-a")
        return subprocess.run(["git", "-C", self.repo, "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()

    def test_the_node_fetches_the_commit_origin_has_so_only_the_changes_since_go_over(self):
        origin = os.path.join(self.tmp, "origin.git")
        subprocess.run(["git", "clone", "-q", "--bare", self.repo, origin], check=True)
        base = self.add_origin(origin)
        p, out = self.run_here("npm run type-check > out.txt 2>&1")
        self.assertIn("running on node", p.stderr)
        self.assertIn("a=changed new=yes gone=no", out)
        self.assertEqual(self.node_git("rev-parse", "refs/heavy/run^"), base)  # sent on top of what the node fetched
        self.assertEqual(self.node_git("rev-parse", "refs/heavy/base"), base)

    def test_a_node_that_cannot_fetch_from_origin_still_gets_the_whole_tree(self):
        self.add_origin(os.path.join(self.tmp, "missing.git"))
        subprocess.run(["git", "-C", self.repo, "update-ref", "refs/remotes/origin/HEAD", "HEAD"], check=True)
        p, out = self.run_here("npm run type-check > out.txt 2>&1")
        self.assertIn("running on node", p.stderr)
        self.assertIn("a=changed new=yes gone=no", out)
        self.assertIsNone(self.node_git("rev-parse", "-q", "--verify", "refs/heavy/run^"))  # no parent

    def test_a_check_on_the_node_past_its_limit_is_stopped_and_not_run_again_here(self):
        with open(os.path.join(self.repo, "check.js"), "w") as f:
            f.write("require('fs').appendFileSync(process.env.HOME + '/ran', 'x'); setTimeout(() => {}, 47000)")
        t0 = time.time()
        p, _ = self.run_here("npm run type-check", args=["--limit", "3"])
        self.assertEqual(p.returncode, 124, p.stderr)
        self.assertIn("running on node", p.stderr)
        self.assertIn("stopped after 3s", p.stderr)
        self.assertLess(time.time() - t0, 40)
        with open(os.path.join(self.home, "ran")) as f:
            self.assertEqual(f.read(), "x")

    def test_a_timeout_or_variable_in_front_still_goes_to_the_node(self):
        p, out = self.run_here("CI=1 timeout 600 npm run type-check > out.txt 2>&1")
        self.assertIn("running on node", p.stderr)
        self.assertIn("a=changed", out)

    def test_a_check_called_by_its_path_in_the_project_goes_to_the_node(self):
        self.add_uv_lock()
        p, out = self.run_here(".venv/bin/python -m pytest -q tests/unit > out.txt 2>&1")
        self.assertIn("running on node", p.stderr)
        self.assertIn("runner-pool-remote", out)  # the node's own environment ran it
        self.assertIn("a=changed", out)
        for cmd in ("node_modules/.bin/vitest run src", "./node_modules/.bin/tsc --noEmit", "uv run --frozen python -m pytest tests"):
            with self.subTest(cmd=cmd):
                p, _ = self.run_here(cmd + " > out.txt 2>&1")
                self.assertIn("running on node", p.stderr)

    def test_a_check_called_by_path_from_a_subfolder_stays_here(self):
        # the node installs at the top of the repository only, so sub/.venv does not exist there
        self.add_uv_lock()
        sub = os.path.join(self.repo, "sub")
        os.makedirs(os.path.join(sub, ".venv", "bin"))
        make_hook(os.path.join(sub, ".venv", "bin", "python"), "#!/bin/sh\necho ran here\n")
        p, out = self.run_here(".venv/bin/python -m pytest", cwd=sub)
        self.assertNotIn("running on node", p.stderr)
        self.assertIn("ran here", out)

    def test_filters_after_a_check_run_here_and_the_check_on_the_node(self):
        p, out = self.run_here("""npm run type-check 2>&1 | grep -E "a=|b=" | sed 's/a=changed/filtered/' | cut -c1-900""")
        self.assertIn("running on node", p.stderr)
        self.assertIn("filtered new=yes", out)
        self.assertIn("runner-pool-remote", out)

    def test_a_check_piped_into_a_program_that_is_no_filter_stays_here(self):
        p, _ = self.run_here("npm run type-check 2>&1 | node -e 0")
        self.assertNotIn("running on node", p.stderr)

    def test_a_check_naming_an_ignored_file_stays_here(self):
        # ignored files do not go over, so a config kept in one would be missing on the node
        with open(os.path.join(self.repo, "out.txt"), "w") as f:
            f.write("ignored")
        for arg in ("-c out.txt", "--config=out.txt"):
            with self.subTest(arg=arg):
                with open(os.path.join(self.repo, "out.txt"), "w") as f:
                    f.write("ignored")
                p, _ = self.run_here(f"npm run type-check {arg}")
                self.assertNotIn("running on node", p.stderr)

    def test_an_unreachable_remote_runs_the_check_here(self):
        p, out = self.run_here("npm run type-check > out.txt 2>&1", host="down")
        self.assertEqual(p.returncode, 3, p.stderr)
        self.assertIn(f"cwd={self.repo} ", out)

    def test_a_check_followed_by_light_steps_runs_there_and_the_steps_run_here(self):
        p, out = self.run_here("npm run type-check > out.txt 2>&1; echo exit=$?; tail -1 out.txt")
        self.assertIn("running on node", p.stderr)
        self.assertIn("exit=3", p.stdout)  # the check's code, read here after it ran there
        self.assertIn("a=changed", out)
        p, _ = self.run_here("npm run type-check > out.txt 2>&1 && echo ok || echo failed")
        self.assertIn("running on node", p.stderr)
        self.assertIn("failed", p.stdout)

    def test_a_step_left_in_the_background_beside_a_check_on_the_node_is_stopped_when_the_check_ends(self):
        self.add_uv_lock()
        pid = os.path.join(self.tmp, "pid")
        p, _ = self.run_here(f"sleep 47 >/dev/null 2>&1 & echo $! > {pid}; .venv/bin/python -m pytest -q tests/unit > out.txt 2>&1")
        self.assertIn("running on node", p.stderr)
        self.assertEqual(p.returncode, 3, p.stderr)
        with open(pid) as f:
            self.assertNotEqual(subprocess.run(["kill", "-0", f.read().strip()], capture_output=True).returncode, 0)

    def test_a_chain_with_a_second_heavy_step_or_a_cd_stays_here(self):
        for cmd in ("npm run lint > out.txt 2>&1; npm run type-check >> out.txt 2>&1",
                    "cd . && npm run type-check > out.txt 2>&1",
                    "echo 'a; npm run lint' > /dev/null; npm run type-check > out.txt 2>&1 <<EOF\nx\nEOF"):
            with self.subTest(cmd=cmd):
                p, _ = self.run_here(cmd)
                self.assertNotIn("running on node", p.stderr)

    def add_uv_lock(self, body="lock 1"):
        with open(os.path.join(self.repo, "uv.lock"), "w") as f:
            f.write(body)

    def synced(self):
        with open(os.path.join(self.home, "synced")) as f:
            return len(f.read().split())

    def test_a_pytest_check_in_a_uv_project_runs_on_the_node_after_one_sync_per_lock(self):
        self.add_uv_lock()
        p, out = self.run_here("uv run pytest -q -p no:testmon tests/unit > out.txt 2>&1")
        self.assertIn("running on node", p.stderr)
        self.assertIn("a=changed new=yes", out)
        self.run_here("uv run pyright > out.txt 2>&1")
        self.assertEqual(self.synced(), 1)  # same lock: the environment is reused
        self.add_uv_lock("lock 2")
        self.run_here("POSTGRES_PORT=55432 uv run pytest --integration > out.txt 2>&1")
        self.assertEqual(self.synced(), 2)

    def test_a_slot_swaps_back_an_environment_it_kept_for_a_lock_it_saw_before(self):
        # branches on two locks share one slot: going back to the first lock reuses its environment
        for lock in ("lock 1", "lock 2", "lock 1"):
            self.add_uv_lock(lock)
            p, _ = self.run_here("uv run pytest > out.txt 2>&1")
            self.assertIn("running on node", p.stderr)
        self.assertEqual(self.synced(), 2)

    def test_a_type_check_on_the_node_continues_from_the_build_info_kept_here(self):
        build = os.path.join(self.repo, "node_modules", ".tmp", "build.txt")
        os.makedirs(os.path.dirname(build))
        with open(build, "w") as f:
            f.write("here-1")  # tsc's build info for this worktree, which git does not carry
        p, out = self.run_here("npm run type-check > out.txt 2>&1")
        self.assertIn("running on node", p.stderr)
        self.assertIn("build=here-1", out)
        with open(build, "w") as f:
            f.write("here-2")  # the slot's copy from the last run gives way to this worktree's
        _, out = self.run_here("npm run type-check > out.txt 2>&1")
        self.assertIn("build=here-2", out)

    def test_build_info_written_on_a_case_insensitive_disk_names_the_nodes_files_in_their_case(self):
        with open(os.path.join(self.repo, "Upper.txt"), "w") as f:
            f.write("x")
        info = os.path.join(self.repo, "node_modules", ".tmp", "app.tsbuildinfo")
        os.makedirs(os.path.dirname(info))
        with open(info, "w") as f:  # tsc on macOS keys files by lowercased path
            json.dump({"version": "5.8.3", "fileNames": ["../../upper.txt", "../../check.js", "../../gone.ts"]}, f)
        p, _ = self.run_here("npm run type-check > out.txt 2>&1")
        self.assertIn("running on node", p.stderr)
        with open(os.path.join(self.home, ".cache", "runner-pool-remote", "proj", "slot0", "node_modules", ".tmp",
                               "app.tsbuildinfo")) as f:
            self.assertEqual(json.load(f)["fileNames"], ["../../Upper.txt", "../../check.js", "../../gone.ts"])

    def test_a_worktree_of_the_repository_reuses_its_environment_on_the_node(self):
        self.add_uv_lock()
        self.run_here("uv run pytest > out.txt 2>&1")
        wt = os.path.join(self.tmp, "feature-x")
        subprocess.run(["git", "-C", self.repo, "worktree", "add", "-q", wt], check=True, capture_output=True)
        with open(os.path.join(wt, "uv.lock"), "w") as f:
            f.write("lock 1")  # the same lock, so no second sync
        self.repo = wt
        p, out = self.run_here("uv run pytest > out.txt 2>&1")
        self.assertIn(os.path.join(".cache", "runner-pool-remote", "proj", "slot0"), out)
        self.assertEqual(self.synced(), 1)

    def test_a_small_check_takes_a_free_token_here_and_the_node_only_when_it_would_wait(self):
        p, out = self.run_here("npm run test -- a.test.js > out.txt 2>&1", busy=False)
        self.assertIn(f"cwd={self.repo} ", out)  # a token was free: no trip to the node
        tokens = os.path.join(self.tmp, "tokens")
        held = [try_hold(os.path.join(tokens, f"tok{i}.lock")) for i in range(3)]
        try:
            p, out = self.run_here("npm run test -- a.test.js > out.txt 2>&1", busy=False)
        finally:
            for fd in held:
                os.close(fd)
        self.assertIn("running on node", p.stderr)
        self.assertIn(os.path.join(".cache", "runner-pool-remote", "proj"), out)

    def test_a_repository_whose_install_failed_on_the_node_runs_here_for_a_while(self):
        self.add_uv_lock()
        open(os.path.join(self.home, "fail-sync"), "w").close()
        p, out = self.run_here("uv run pytest > out.txt 2>&1")
        self.assertIn("setup on node failed", p.stderr)
        p, out = self.run_here("uv run pytest > out.txt 2>&1")
        self.assertNotIn("setup on node", p.stderr)  # not tried again
        self.assertIn("failed recently", self.runs()[-1]["note"])

    def test_a_node_limited_to_npm_checks_leaves_python_checks_here(self):
        self.add_uv_lock()
        p, _ = self.run_here("uv run pytest > out.txt 2>&1", nodes="node slots=1 checks=npm\n")
        self.assertNotIn("running on node", p.stderr)
        self.assertEqual(self.runs()[-1]["host"], "local")
        p, _ = self.run_here("npm run type-check > out.txt 2>&1", nodes="node slots=1 checks=npm\n")
        self.assertIn("running on node", p.stderr)

    def test_a_node_taking_only_some_kinds_leaves_the_rest_here(self):
        for cmd in ("npm test", "npx vitest run src/a.test.ts"):
            p, _ = self.run_here(f"{cmd} > out.txt 2>&1", nodes="node slots=1 kinds=check,lint\n")
            self.assertNotIn("running on node", p.stderr, cmd)
            self.assertEqual(self.runs()[-1]["host"], "local")
        p, _ = self.run_here("npm run type-check > out.txt 2>&1", nodes="node slots=1 kinds=check,lint\n")
        self.assertIn("running on node", p.stderr)

    def test_a_check_followed_by_an_echo_naming_a_tool_still_goes_to_the_node(self):
        p, _ = self.run_here("npm run type-check > out.txt 2>&1; echo vitest=$?")
        self.assertIn("running on node", p.stderr)

    def test_a_pytest_check_without_a_uv_lock_stays_here(self):
        p, _ = self.run_here("uv run pytest -q > out.txt 2>&1")
        self.assertNotIn("running on node", p.stderr)

    def test_ports_this_machines_containers_publish_are_forwarded_to_the_node(self):
        with open(os.path.join(self.bin, "ports"), "w") as f:
            f.write("127.0.0.1:55432->5432/tcp\n0.0.0.0:8123->8123/tcp, :::8123->8123/tcp\n5672/tcp\n")
        p, _ = self.run_here("npm run type-check > out.txt 2>&1")
        self.assertIn("running on node", p.stderr)
        with open(os.path.join(self.home, "forwards")) as f:
            self.assertEqual(f.read().split(), ["8123:localhost:8123", "55432:localhost:55432"])

    def test_commands_that_write_files_or_name_local_paths_stay_here(self):
        for cmd in ("npm run lint -- --fix > out.txt 2>&1", f"npm run lint -- {self.repo} > out.txt 2>&1",
                    "npm run type-check -- -u > out.txt 2>&1"):
            with self.subTest(cmd=cmd):
                p, out = self.run_here(cmd)
                self.assertNotIn("running on node", p.stderr)

    def runs(self):
        path = os.path.join(self.tmp, "tokens", "runs.jsonl")
        with open(path) as f:
            return [json.loads(l) for l in f]

    def test_every_run_leaves_one_log_line_saying_where_it_ran(self):
        self.run_here("npm run type-check > out.txt 2>&1")
        self.run_here("npm run type-check > out.txt 2>&1", host="down")
        a, b = self.runs()
        self.assertEqual((a["host"], a["code"]), ("node", 3))
        self.assertEqual((b["host"], b["code"]), ("local", 3))
        self.assertIn("unreachable", b["note"])
        for r in (a, b):
            self.assertGreaterEqual(r["waited"], 0)
            self.assertGreater(r["ran"], 0)
            self.assertIn("type-check", r["cmd"])

    def test_a_check_that_queued_while_the_node_was_down_takes_it_once_it_is_back(self):
        tokens = os.path.join(self.tmp, "tokens")
        os.makedirs(tokens, exist_ok=True)
        open(os.path.join(tokens, "remote-down-node"), "w").close()  # marked down a moment ago
        held = [try_hold(os.path.join(tokens, f"tok{i}.lock")) for i in range(3)]  # and every token here is taken
        threading.Timer(20, lambda: [os.close(fd) for fd in held]).start()
        p, out = self.run_here("npm run type-check > out.txt 2>&1", busy=False, RUNNER_POOL_DOWN_FOR="2")
        self.assertIn("running on node", p.stderr)
        self.assertEqual(self.runs()[-1]["host"], "node")

    def test_a_down_node_is_not_dialled_again_right_away(self):
        self.run_here("npm run type-check > out.txt 2>&1", host="down")
        p, _ = self.run_here("npm run type-check > out.txt 2>&1", host="down")
        self.assertNotIn("unreachable", p.stderr)  # remembered, so no second attempt
        self.assertIn("recently unreachable", self.runs()[-1]["note"])

    def test_a_waiting_check_takes_the_node_when_it_frees_before_local_tokens(self):
        tokens = os.path.join(self.tmp, "tokens")
        os.makedirs(tokens, exist_ok=True)
        held = [try_hold(os.path.join(tokens, f"tok{i}.lock")) for i in range(3)]  # this machine is full
        node = try_hold(os.path.join(tokens, "remote-node-0.lock"))  # and so is the node, for now
        threading.Timer(3, os.close, [node]).start()
        p, out = self.run_here("npm run type-check > out.txt 2>&1", busy=False)
        for fd in held:
            os.close(fd)
        self.assertIn("running on node", p.stderr)
        self.assertGreaterEqual(self.runs()[-1]["waited"], 2)

    def test_a_check_holding_some_local_tokens_still_takes_the_node_when_it_frees(self):
        tokens = os.path.join(self.tmp, "tokens")
        os.makedirs(tokens, exist_ok=True)
        held = [try_hold(os.path.join(tokens, f"tok{i}.lock")) for i in range(2)]  # one token left: it takes it and waits
        node = try_hold(os.path.join(tokens, "remote-node-0.lock"))
        threading.Timer(3, os.close, [node]).start()
        # the fixture's check is one node process, a 1-token run; this one must need more than is left
        p, out = self.run_here("npm run type-check > out.txt 2>&1", busy=False, RUNNER_POOL_SIZE="big")
        for fd in held:
            os.close(fd)
        self.assertIn("running on node", p.stderr)

    def log_runs(self, *rows, cmd="npm run type-check > /tmp/x/tc.log 2>&1", cwd="proj"):
        tokens = os.path.join(self.tmp, "tokens")
        os.makedirs(tokens, exist_ok=True)
        with open(os.path.join(tokens, "runs.jsonl"), "a") as f:
            for host, ran in rows:
                f.write(json.dumps({"start": "2026-12-02T10:00:00", "host": host, "tokens": 2, "waited": 0, "ran": ran,
                                    "code": 0, "cmd": cmd, "cwd": cwd, "note": None}) + "\n")

    def test_a_check_that_would_wait_here_takes_the_node_whatever_the_run_log_says(self):
        self.log_runs(("local", 30), ("node", 500))  # earlier runs took far longer on the node
        p, _ = self.run_here("npm run type-check > out.txt 2>&1")  # every token here frees after 3 s
        self.assertIn("running on node", p.stderr)
        self.assertEqual(self.runs()[-1]["host"], "node")

    def test_a_check_takes_free_tokens_here_whatever_the_run_log_says(self):
        self.log_runs(("local", 30), ("node", 10))  # earlier runs were quicker on the node
        p, _ = self.run_here("npm run type-check > out.txt 2>&1", busy=False)
        self.assertNotIn("running on node", p.stderr)
        self.assertEqual(self.runs()[-1]["host"], "local")

    def test_a_check_inside_a_script_goes_to_the_node_on_its_own(self):
        with open(os.path.join(self.repo, "check.sh"), "w") as f:
            f.write("echo here > here.txt\nnpm run type-check > out.txt 2>&1\n")
        p, out = self.run_here("bash check.sh")
        self.assertIn("running on node", out)  # the step's own stderr goes where the script sends it
        self.assertIn(os.path.join(".cache", "runner-pool-remote", "proj"), out)
        self.assertTrue(os.path.exists(os.path.join(self.repo, "here.txt")))  # the light step ran here

    def test_a_waiting_check_that_may_take_the_node_says_so_in_the_status(self):
        tokens = os.path.join(self.tmp, "tokens")
        os.makedirs(tokens, exist_ok=True)
        held = [try_hold(os.path.join(tokens, f"tok{i}.lock")) for i in range(3)] + [
            try_hold(os.path.join(tokens, "remote-node-0.lock"))]
        with open(self.conf, "w") as f:
            f.write("node slots=1\n")
        env = dict(BASE, HOME=self.home, RUNNER_POOL_DIR=tokens, RUNNER_POOL_NODES=self.conf,
                   RUNNER_POOL_REMOTE_SSH=self.ssh, RUNNER_POOL_TOKENS="3", RUNNER_POOL_BIG="2", RUNNER_POOL_SMALL_LANE="0", RUNNER_POOL_MEM_MIN="0",
                   RUNNER_POOL_WAIT_MAX="30", RUNNER_POOL_SIZE="big")  # only a big run is listed as waiting
        p = subprocess.Popen([RUN, "npm run type-check > out.txt 2>&1"], cwd=self.repo, env=env,
                             stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            for _ in range(100):
                waiting = json.loads(subprocess.run([RUN, "--status", "--json"], capture_output=True, text=True,
                                                    env=env).stdout)["waiting"]
                if waiting:
                    break
                time.sleep(0.1)
            self.assertEqual([w["node"] for w in waiting], [True])
        finally:
            p.terminate()
            p.wait(10)
            for fd in held:
                os.close(fd)

    def test_a_run_on_the_node_names_its_output_file_here(self):
        with open(os.path.join(self.repo, "check.js"), "w") as f:
            f.write("setTimeout(() => {}, 4000)\n")  # long enough to be seen running
        tokens = os.path.join(self.tmp, "tokens")
        os.makedirs(tokens, exist_ok=True)
        held = [try_hold(os.path.join(tokens, f"tok{i}.lock")) for i in range(3)]
        with open(self.conf, "w") as f:
            f.write("node slots=1\n")
        env = self.env_for(RUNNER_POOL_TOKENS="3", RUNNER_POOL_BIG="2", RUNNER_POOL_SMALL_LANE="0", RUNNER_POOL_MEM_MIN="0",
                           RUNNER_POOL_WAIT_MAX="30", PATH=f"{self.bin}:{os.environ['PATH']}")
        p = subprocess.Popen([RUN, "npm run type-check > out.txt 2>&1"], cwd=self.repo, env=env,
                             stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            running = []
            for _ in range(200):
                running = json.loads(subprocess.run([RUN, "--status", "--json"], capture_output=True, text=True,
                                                    env=env).stdout)["nodes"][0]["running"]
                if running:
                    break
                time.sleep(0.1)
            self.assertEqual([r["log"] for r in running], [os.path.join(self.repo, "out.txt")])
        finally:
            p.terminate()
            p.wait(10)
            for fd in held:
                os.close(fd)

    def env_for(self, **kw):
        return dict(BASE, HOME=self.home, RUNNER_POOL_DIR=os.path.join(self.tmp, "tokens"), RUNNER_POOL_NODES=self.conf,
                    RUNNER_POOL_REMOTE_SSH=self.ssh, **kw)

    def test_status_json_lists_every_node_with_its_runs(self):
        with open(self.conf, "w") as f:
            f.write("# two machines\nnode slots=2\ndown  # off today\n")
        tokens = os.path.join(self.tmp, "tokens")
        os.makedirs(tokens, exist_ok=True)
        fd = try_hold(os.path.join(tokens, "remote-node-1.lock"))
        try:
            s = json.loads(subprocess.run([RUN, "--status", "--json"], capture_output=True, text=True,
                                          env=self.env_for()).stdout)
        finally:
            os.close(fd)
        a, b = s["nodes"]
        self.assertEqual((a["host"], a["slots"], [r["cmd"] for r in a["running"]]), ("node", 2, ["held by test"]))
        self.assertEqual((b["host"], b["slots"], b["running"], b["load"]), ("down", 2, [], None))
        self.assertTrue(s["runs_log"].endswith("runs.jsonl"))

    def test_a_check_skips_a_node_it_cannot_reach_and_takes_the_next(self):
        p, out = self.run_here("npm run type-check > out.txt 2>&1", nodes="down slots=1\nnode slots=1\n")
        self.assertIn("node down unreachable", p.stderr)
        self.assertIn("running on node", p.stderr)
        self.assertEqual(self.runs()[-1]["host"], "node")

    def test_a_check_takes_the_node_with_the_most_slots_free(self):
        tokens = os.path.join(self.tmp, "tokens")
        os.makedirs(tokens, exist_ok=True)
        fd = try_hold(os.path.join(tokens, "remote-a-0.lock"))  # a: 1 of 2 busy; b: 0 of 1
        try:
            p, _ = self.run_here("npm run type-check > out.txt 2>&1", nodes="a slots=2\nb slots=1\n")
        finally:
            os.close(fd)
        self.assertIn("running on b", p.stderr)

    def test_add_node_checks_the_machine_and_writes_one_line_per_node(self):
        os.remove(self.conf) if os.path.exists(self.conf) else None
        add = lambda *a: subprocess.run([RUN, "--add-node", *a], capture_output=True, text=True, env=self.env_for())
        p = add("node", "slots=2")
        self.assertEqual(p.returncode, 0, p.stdout + p.stderr)
        self.assertRegex(p.stdout, r"ok\s+git")
        add("desk", "slots=3", "workers=2", "checks=npm")
        add("node", "slots=4")  # updates its line, keeps the other
        with open(self.conf) as f:
            self.assertEqual(f.read().splitlines(), ["desk slots=3 workers=2 checks=npm", "node slots=4"])
        p = add("down")
        self.assertEqual(p.returncode, 1)
        self.assertIn("cannot reach down", p.stdout)
        subprocess.run([RUN, "--remove-node", "desk"], capture_output=True, env=self.env_for())
        with open(self.conf) as f:
            self.assertEqual(f.read().splitlines(), ["node slots=4"])

    def test_a_vitest_check_on_a_node_gets_the_reporter_there(self):
        vitest_project(self.repo, files={".gitignore": "node_modules/\nout.txt\n"})  # vitest here decides the plan
        make_hook(os.path.join(self.bin, "vitest"), FAKE_VITEST)  # the node's vitest, found on its PATH
        slot = os.path.join(self.home, ".cache", "runner-pool-remote", "proj", "slot0")
        p, out = self.run_here("vitest run a.test.ts > out.txt 2>&1", AI_AGENT="")
        self.assertIn("running on node", p.stderr)
        # the node has no vitest package yet (npm ci installed nothing): the probe there fails and adds nothing
        self.assertEqual(json.loads(out)["args"], ["run", "a.test.ts"])
        self.assertTrue(os.path.exists(os.path.join(slot, ".heavy-vitest-progress.mjs")))
        self.assertTrue(os.path.exists(os.path.join(slot, ".heavy-vitest-preload.cjs")))
        vitest_project(slot)
        p, out = self.run_here("vitest run a.test.ts > out.txt 2>&1", AI_AGENT="")
        got = json.loads(out)
        self.assertEqual(got, {"args": ["run", "a.test.ts", "--reporter=default",
                                        f"--reporter={slot}/.heavy-vitest-progress.mjs"],
                               "progress": f"{slot}/.heavy-progress.json"})

    def test_status_reads_a_node_runs_progress_in_its_node_read(self):
        with open(self.conf, "w") as f:
            f.write("node slots=1\n")
        tokens = os.path.join(self.tmp, "tokens")
        os.makedirs(tokens, exist_ok=True)
        rel = ".cache/runner-pool-remote/proj/slot0/.heavy-progress.json"
        os.makedirs(os.path.dirname(os.path.join(self.home, rel)))
        with open(os.path.join(self.home, rel), "w") as f:
            json.dump({"done": 4, "total": 9, "failed": 1, "updated": int(time.time() * 1000)}, f)
        fd = try_hold(os.path.join(tokens, "remote-node-0.lock"))
        os.pwrite(fd, json.dumps({"pid": 1, "cmd": "vitest run", "since": "00:00:00", "progress": f"node:{rel}"}).encode(), 0)
        try:
            r = json.loads(subprocess.run([RUN, "--status", "--json"], capture_output=True, text=True,
                                          env=self.env_for()).stdout)["nodes"][0]["running"][0]
        finally:
            os.close(fd)
        self.assertEqual((r["progress"], r["progress_now"]["done"], r["progress_now"]["total"]), (f"node:{rel}", 4, 9))
        self.assertLess(abs(r["progress_now"]["updated"] - time.time() * 1000), 3000)


class ScriptStepsTest(unittest.TestCase):
    """A script runs without tokens; each heavy step in it queues on its own."""

    def setUp(self):
        self.dir = os.path.realpath(tempfile.mkdtemp())
        self.tokens = os.path.join(self.dir, "tokens")
        os.makedirs(self.tokens)
        self.bin = os.path.join(self.dir, "bin")
        os.makedirs(self.bin)
        make_hook(os.path.join(self.bin, "vitest"), "#!/bin/sh\necho ran > vitest.txt\nexit 4\n")
        self.env = dict(BASE, PATH=f"{self.bin}:{os.environ['PATH']}", RUNNER_POOL_DIR=self.tokens, RUNNER_POOL_TOKENS="3",
                        RUNNER_POOL_BIG="3", RUNNER_POOL_SMALL_LANE="0", RUNNER_POOL_MEM_MIN="0", RUNNER_POOL_WAIT_MAX="30",
                        RUNNER_POOL_NODES=os.path.join(self.dir, "none"))

    def script(self, body):
        with open(os.path.join(self.dir, "s.sh"), "w") as f:
            f.write(body)

    def start(self):
        return subprocess.Popen([RUN, "bash s.sh"], cwd=self.dir, env=self.env, stdout=subprocess.DEVNULL,
                                stderr=subprocess.PIPE, text=True)

    def appears(self, name, seconds):
        for _ in range(int(seconds * 10)):
            if os.path.exists(os.path.join(self.dir, name)):
                return True
            time.sleep(0.1)
        return False

    def test_light_steps_run_at_once_and_only_the_heavy_step_waits(self):
        self.script("echo light > light.txt\nvitest run\n")
        held = [try_hold(os.path.join(self.tokens, f"tok{i}.lock")) for i in range(3)]
        p = self.start()
        try:
            self.assertTrue(self.appears("light.txt", 5))  # the script did not wait for tokens
            self.assertFalse(self.appears("vitest.txt", 1.5))  # its test run does
        finally:
            for fd in held:
                os.close(fd)
        _, err = p.communicate(timeout=30)
        self.assertEqual(p.returncode, 4, err)  # the script's exit code, which is its last step's
        with open(os.path.join(self.tokens, "runs.jsonl")) as f:
            self.assertEqual([json.loads(l)["cmd"] for l in f], ["vitest run"])

    def test_a_scripts_limit_stops_a_hung_light_step(self):
        self.script("sleep 47\nvitest run\n")
        t0 = time.time()
        p = subprocess.run([RUN, "--limit", "1", "bash s.sh"], cwd=self.dir, env=self.env, capture_output=True, text=True, timeout=60)
        self.assertEqual(p.returncode, 124, p.stderr)
        self.assertIn("stopped after 1s", p.stderr)
        self.assertLess(time.time() - t0, 30)
        self.assertFalse(os.path.exists(os.path.join(self.dir, "vitest.txt")))

    def test_a_scripts_limit_stops_a_step_that_hangs_once_it_has_its_tokens(self):
        make_hook(os.path.join(self.bin, "vitest"), "#!/bin/sh\necho ran > vitest.txt\nsleep 47\n")
        self.script("vitest run\n")
        t0 = time.time()
        p = subprocess.run([RUN, "--limit", "2", "bash s.sh"], cwd=self.dir, env=self.env, capture_output=True, text=True, timeout=60)
        self.assertEqual(p.returncode, 124, p.stderr)
        self.assertLess(time.time() - t0, 30)
        self.assertTrue(os.path.exists(os.path.join(self.dir, "vitest.txt")))
        self.assertTrue(try_hold(os.path.join(self.tokens, "tok0.lock")))  # the step gave its tokens back

    def left_running(self, name="pid"):
        with open(os.path.join(self.dir, name)) as f:
            return subprocess.run(["kill", "-0", f.read().strip()], capture_output=True).returncode == 0

    def test_a_script_that_ends_leaves_nothing_it_started_in_the_background(self):
        self.script("sleep 47 & echo $! > pid\nvitest run\n")
        p = subprocess.run([RUN, "bash s.sh"], cwd=self.dir, env=self.env, stdout=subprocess.DEVNULL,
                           stderr=subprocess.DEVNULL, timeout=30)
        self.assertEqual(p.returncode, 4)  # the script's own exit code
        self.assertFalse(self.left_running())

    def test_a_script_that_ends_leaves_no_background_process_that_ignores_the_first_signal(self):
        self.script("(trap '' TERM; echo $BASHPID > pid; while :; do sleep 1; done) &\nsleep 1\nvitest run\n")
        p = subprocess.run([RUN, "bash s.sh"], cwd=self.dir, env=self.env, stdout=subprocess.DEVNULL,
                           stderr=subprocess.DEVNULL, timeout=60)
        self.assertEqual(p.returncode, 4)
        self.assertFalse(self.left_running())

    def test_a_script_that_ends_stops_the_check_it_left_in_the_background_and_frees_its_tokens(self):
        make_hook(os.path.join(self.bin, "vitest"), "#!/bin/sh\necho $$ > pid\nexec sleep 47\n")
        self.script("vitest run &\nwhile [ ! -s pid ]; do sleep 0.1; done\n")
        p = subprocess.run([RUN, "bash s.sh"], cwd=self.dir, env=self.env, stdout=subprocess.DEVNULL,
                           stderr=subprocess.DEVNULL, timeout=60)
        self.assertEqual(p.returncode, 0)
        self.assertFalse(self.left_running())
        self.assertTrue(try_hold(os.path.join(self.tokens, "tok0.lock")))

    def test_a_scripts_limit_stands_still_while_a_step_waits_for_tokens(self):
        self.script("vitest run\n")
        held = [try_hold(os.path.join(self.tokens, f"tok{i}.lock")) for i in range(3)]
        threading.Timer(6, lambda: [os.close(fd) for fd in held]).start()
        p = subprocess.run([RUN, "--limit", "3", "bash s.sh"], cwd=self.dir, env=self.env, capture_output=True, text=True, timeout=60)
        self.assertEqual(p.returncode, 4, p.stderr)  # the step's own code: it ran after the wait

    def test_a_script_it_runs_is_held_to_the_same_rule(self):
        with open(os.path.join(self.dir, "inner.sh"), "w") as f:
            f.write("vitest run\n")
        self.script("echo light > light.txt\nbash inner.sh\n")
        held = [try_hold(os.path.join(self.tokens, f"tok{i}.lock")) for i in range(3)]
        p = self.start()
        try:
            self.assertTrue(self.appears("light.txt", 5))
        finally:
            for fd in held:
                os.close(fd)
        p.communicate(timeout=30)
        with open(os.path.join(self.dir, "inner.sh"), "w") as f:
            f.write(f"{self.bin}/vitest run\n")
        os.remove(os.path.join(self.dir, "light.txt"))
        held = [try_hold(os.path.join(self.tokens, f"tok{i}.lock")) for i in range(3)]
        p = self.start()
        try:
            self.assertFalse(self.appears("light.txt", 1.5))  # the inner script calls a check by path
        finally:
            for fd in held:
                os.close(fd)
        p.communicate(timeout=30)

    def test_a_script_written_by_the_same_command_queues_step_by_step(self):
        # The file does not exist when the wrapper starts, so only the stand-ins can catch its checks.
        held = [try_hold(os.path.join(self.tokens, f"tok{i}.lock")) for i in range(3)]
        p = subprocess.Popen([RUN, "S=.; cat > $S/new.sh <<'EOF'\necho light > light.txt\nvitest run\nEOF\nbash $S/new.sh"],
                             cwd=self.dir, env=self.env, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
        try:
            self.assertTrue(self.appears("light.txt", 5))
            self.assertFalse(self.appears("vitest.txt", 1.5))
        finally:
            for fd in held:
                os.close(fd)
        _, err = p.communicate(timeout=30)
        self.assertEqual(p.returncode, 4, err)

    def app_by_path(self):
        # not a shell script: like the real app, its content says nothing about its size
        make_hook(os.path.join(self.bin, "Unity"), f"#!{sys.executable}\nimport sys\n"
                  "open('unity.txt', 'w').write(' '.join(sys.argv[1:]))\nsys.exit(6)\n")
        return f'"{self.bin}/Unity" -batchmode -runTests "$1"\n'

    def waits_for_tokens(self, cmd, made, code):
        """Runs cmd while every token is held: its light step runs at once, `made` appears only after they are free."""
        held = [try_hold(os.path.join(self.tokens, f"tok{i}.lock")) for i in range(3)]
        p = subprocess.Popen([RUN, cmd], cwd=self.dir, env=self.env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        try:
            self.assertTrue(self.appears("light.txt", 5))
            self.assertFalse(self.appears(made, 1.5))
        finally:
            for fd in held:
                os.close(fd)
        out, err = p.communicate(timeout=30)
        self.assertEqual(p.returncode, code, err)
        return out

    def test_a_script_named_through_a_variable_waits_for_an_app_it_starts_by_path(self):
        self.script(self.app_by_path())
        self.waits_for_tokens('echo light > light.txt; S=.; bash "$S/s.sh" "Play Mode"', "unity.txt", 6)
        with open(os.path.join(self.dir, "unity.txt")) as f:
            self.assertEqual(f.read().strip(), "-batchmode -runTests Play Mode")
        with open(os.path.join(self.tokens, "runs.jsonl")) as f:
            self.assertEqual([r["tokens"] for r in map(json.loads, f)], [3])

    def test_a_script_written_by_the_same_command_waits_for_an_app_it_starts_by_path(self):
        body = self.app_by_path()
        self.waits_for_tokens(f"echo light > light.txt; S=.; cat > $S/new.sh <<'EOF'\n{body}EOF\nsh $S/new.sh x", "unity.txt", 6)

    def test_a_script_that_runs_another_through_a_variable_leaves_only_that_one_waiting(self):
        with open(os.path.join(self.dir, "inner.sh"), "w") as f:
            f.write(self.app_by_path())
        self.script('S=$(dirname "$0")\necho light > light.txt\nbash "$S/inner.sh" x\n')
        self.waits_for_tokens("bash s.sh", "unity.txt", 6)

    def test_a_script_run_directly_through_a_variable_waits_whole(self):
        make_hook(os.path.join(self.dir, "s.sh"), "#!/bin/bash\necho light > light.txt\n" + self.app_by_path())
        held = [try_hold(os.path.join(self.tokens, f"tok{i}.lock")) for i in range(3)]
        p = subprocess.Popen([RUN, "S=.; bash -c true; $S/s.sh x"], cwd=self.dir, env=self.env, stdout=subprocess.DEVNULL,
                             stderr=subprocess.PIPE, text=True)
        try:
            self.assertFalse(self.appears("light.txt", 1.5))
        finally:
            for fd in held:
                os.close(fd)
        _, err = p.communicate(timeout=30)
        self.assertEqual(p.returncode, 6, err)

    def test_a_shell_in_a_script_still_gets_its_text_its_input_and_its_steps(self):
        self.script("bash -c 'echo \"$0:$1\"' a b\necho 'echo from-stdin' | bash -s\nbash <(echo 'echo from-fd')\n"
                    "printf 'echo nested; vitest run\\n' > in.sh; bash $PWD/in.sh\n")
        held = [try_hold(os.path.join(self.tokens, f"tok{i}.lock")) for i in range(3)]
        p = subprocess.Popen([RUN, "S=.; bash $S/s.sh"], cwd=self.dir, env=self.env, stdout=subprocess.PIPE,
                             stderr=subprocess.PIPE, text=True)
        try:
            self.assertFalse(self.appears("vitest.txt", 2.5))  # still queued, two scripts down
        finally:
            for fd in held:
                os.close(fd)
        out, err = p.communicate(timeout=30)
        self.assertEqual((p.returncode, out.split()), (4, ["a:b", "from-stdin", "from-fd", "nested"]), err)

    def test_a_wrapped_script_inside_a_script_does_not_wait_for_its_own_tokens(self):
        with open(os.path.join(self.dir, "inner.sh"), "w") as f:
            f.write(self.app_by_path())
        self.script(f"{RUN} -- bash inner.sh x\n")
        p = subprocess.run([RUN, "S=.; bash $S/s.sh"], cwd=self.dir, env=self.env, capture_output=True, text=True, timeout=20)
        self.assertEqual(p.returncode, 6, p.stderr)

    def test_a_shell_still_works_after_an_update_removed_this_version(self):
        copy = os.path.join(self.dir, "old")
        shutil.copytree(ROOT, copy, ignore=shutil.ignore_patterns("paseo", "tests"))
        self.script("rm -rf old\nbash -c 'echo still-here'\n")
        p = subprocess.run([os.path.join(copy, "scripts", "runner-pool"), "S=.; bash $S/s.sh"], cwd=self.dir, env=self.env,
                           capture_output=True, text=True, timeout=20)
        self.assertEqual((p.returncode, p.stdout.strip()), (0, "still-here"), p.stderr)

    def test_a_commit_hook_found_through_env_does_not_queue(self):
        self.push_repo("#!/bin/sh\nexit 0\n")
        self.app_by_path()
        make_hook(os.path.join(self.dir, ".git", "hooks", "pre-commit"),
                  f"#!/usr/bin/env bash\n{self.bin}/Unity -batchmode\nexit 0\n")
        make_hook(os.path.join(self.dir, ".git", "hooks", "pre-push"),
                  f"#!/usr/bin/env bash\n{self.bin}/vitest run\nexit 0\n")
        self.script("git -c user.name=t -c user.email=t@t commit -q --allow-empty -m y && git push -q origin HEAD:main\n")
        held = [try_hold(os.path.join(self.tokens, f"tok{i}.lock")) for i in range(3)]
        try:
            p = subprocess.run([RUN, "S=.; bash $S/s.sh"], cwd=self.dir, env=self.env, capture_output=True, text=True, timeout=20)
            self.assertEqual(p.returncode, 0, p.stderr)
            self.assertTrue(self.appears("unity.txt", 1) and self.appears("vitest.txt", 1))
        finally:
            for fd in held:
                os.close(fd)

    def test_a_heavy_step_called_by_path_keeps_the_whole_script_waiting(self):
        self.script(f"echo light > light.txt\n{self.bin}/vitest run\n")
        held = [try_hold(os.path.join(self.tokens, f"tok{i}.lock")) for i in range(3)]
        p = self.start()
        try:
            self.assertFalse(self.appears("light.txt", 1.5))
        finally:
            for fd in held:
                os.close(fd)
        p.communicate(timeout=30)
        self.assertEqual(p.returncode, 4)
        self.assertTrue(os.path.exists(os.path.join(self.dir, "vitest.txt")))

    def test_a_commit_in_a_script_does_not_hold_the_script(self):
        subprocess.run(["git", "init", "-q", self.dir], check=True)
        make_hook(os.path.join(self.dir, ".git", "hooks", "pre-commit"), "#!/bin/sh\nexit 0\n")
        self.script("echo light > light.txt\ngit -c user.name=t -c user.email=t@t commit -q --allow-empty -m x\n")
        held = [try_hold(os.path.join(self.tokens, f"tok{i}.lock")) for i in range(3)]
        try:
            p = self.start()
            p.communicate(timeout=10)
            self.assertEqual(p.returncode, 0)
            self.assertTrue(os.path.exists(os.path.join(self.dir, "light.txt")))
        finally:
            for fd in held:
                os.close(fd)

    def push_repo(self, hook):
        git = lambda *a: subprocess.run(["git", "-C", self.dir, *a], check=True, capture_output=True, env=self.env)
        self.env.update(GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM="1")  # no dispatcher from this machine
        subprocess.run(["git", "init", "-q", "--bare", os.path.join(self.dir, "remote.git")], check=True, env=self.env)
        git("init", "-q")
        git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "x")
        git("remote", "add", "origin", os.path.join(self.dir, "remote.git"))
        make_hook(os.path.join(self.dir, ".git", "hooks", "pre-push"), hook)

    def push(self, cmd="git push -q origin HEAD:main"):
        return subprocess.Popen([RUN, cmd], cwd=self.dir, env=self.env,
                                stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)

    def test_a_push_runs_its_hooks_check_at_once_while_every_token_is_held(self):
        self.push_repo("#!/bin/sh\necho hook > hook.txt\nvitest run\n")
        held = [try_hold(os.path.join(self.tokens, f"tok{i}.lock")) for i in range(3)]
        try:
            p = self.push()
            _, err = p.communicate(timeout=10)
            self.assertTrue(os.path.exists(os.path.join(self.dir, "vitest.txt")))
            self.assertNotEqual(p.returncode, 0, err)  # the hook's check failed, so the push did
        finally:
            for fd in held:
                os.close(fd)
        self.assertFalse(os.path.exists(os.path.join(self.tokens, "runs.jsonl")))  # nothing queued

    def test_a_commit_chained_before_a_push_starts_at_once_too(self):
        self.push_repo("#!/bin/sh\necho hook > hook.txt\nvitest run\n")
        held = [try_hold(os.path.join(self.tokens, f"tok{i}.lock")) for i in range(3)]
        p = self.push('git -c user.name=t -c user.email=t@t commit -q --allow-empty -m y && echo "sent=$?" '
                      '&& git push -q origin HEAD:main > push.log 2>&1')
        try:
            self.assertTrue(self.appears("vitest.txt", 5))  # the commit, the push and its hook's check ran
        finally:
            for fd in held:
                os.close(fd)
        p.communicate(timeout=30)

    def test_a_cd_to_a_written_path_before_a_push_starts_at_once(self):
        self.push_repo("#!/bin/sh\necho hook > hook.txt\nvitest run\n")
        held = [try_hold(os.path.join(self.tokens, f"tok{i}.lock")) for i in range(3)]
        p = subprocess.Popen([RUN, f"cd {self.dir}; git add -A; git push -q origin HEAD:main"], cwd="/",
                             env=self.env, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
        try:
            self.assertTrue(self.appears("vitest.txt", 5))
        finally:
            for fd in held:
                os.close(fd)
        p.communicate(timeout=30)

    def test_a_cd_to_a_variable_before_a_push_starts_at_once_too(self):
        self.push_repo("#!/bin/sh\necho hook > hook.txt\nvitest run\n")
        held = [try_hold(os.path.join(self.tokens, f"tok{i}.lock")) for i in range(3)]
        p = self.push("W=.; cd $W && git push -q origin HEAD:main")
        try:
            self.assertTrue(self.appears("vitest.txt", 5))
        finally:
            for fd in held:
                os.close(fd)
        p.communicate(timeout=30)

    def test_a_check_named_through_a_variable_queues_alone_with_its_files(self):
        held = [try_hold(os.path.join(self.tokens, f"tok{i}.lock")) for i in range(3)]
        p = subprocess.Popen([RUN, 'echo light > light.txt; F="a.test.ts b.test.ts"; vitest run $F'], cwd=self.dir,
                             env=self.env, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
        try:
            self.assertTrue(self.appears("light.txt", 5))
            self.assertFalse(self.appears("vitest.txt", 1.5))
        finally:
            for fd in held:
                os.close(fd)
        _, err = p.communicate(timeout=30)
        self.assertEqual(p.returncode, 4, err)
        with open(os.path.join(self.tokens, "runs.jsonl")) as f:  # sized by the files the shell passed it
            self.assertEqual([(r["cmd"], r["tokens"]) for r in map(json.loads, f)], [("vitest run a.test.ts b.test.ts", 1)])

    def test_a_check_on_its_own_does_not_take_the_step_path(self):
        p = subprocess.run([RUN, "vitest run"], cwd=self.dir, env=self.env, capture_output=True, text=True, timeout=30)
        self.assertNotIn("each heavy step", p.stderr)

    def test_a_light_call_of_a_step_tool_does_not_queue(self):
        self.script("vitest --version\n")
        held = [try_hold(os.path.join(self.tokens, f"tok{i}.lock")) for i in range(3)]
        try:
            p = self.start()
            p.communicate(timeout=10)
            self.assertEqual(p.returncode, 4)
        finally:
            for fd in held:
                os.close(fd)


def try_hold(path):
    import fcntl
    fd = os.open(path, os.O_RDWR | os.O_CREAT, 0o644)
    fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    os.write(fd, json.dumps({"pid": os.getpid(), "cmd": "held by test", "tokens": 1, "since": "00:00:00"}).encode())
    return fd


REPORTER = os.path.join(ROOT, "scripts", "vitest-progress.mjs")
# Stands in for vitest's CLI: prints the arguments it got (after runner-pool's preload) and where its progress goes,
# and writes that file as the reporter would.
FAKE_VITEST = """#!/usr/bin/env node
const f = process.env.RUNNER_POOL_PROGRESS
console.log(JSON.stringify({ args: process.argv.slice(2), progress: f || null }))
if (f) require('fs').writeFileSync(f, JSON.stringify({ done: 1, total: 2, failed: 0, updated: Date.now() }))
setTimeout(() => {}, Number(process.env.FAKE_VITEST_MS || 0))
"""
# vitest's fallback when no reporter is set, as its resolveConfig writes it: 4.1 and 3.x.
FALLBACK_41 = """import { isAgent, isCI, provider } from 'std-env';
	if (!resolved.reporters.length) {
		resolved.reporters.push([isAgent ? "agent" : "default", {}]);
		// also enable github-actions reporter as a default
		if (process.env.GITHUB_ACTIONS === "true") resolved.reporters.push(["github-actions", {}]);
	}
"""
FALLBACK_3 = FALLBACK_41.replace('isAgent ? "agent" : "default"', '"default"')


def vitest_project(dir, fallback=FALLBACK_41, std_env=True, scripts=None, files=None):
    """A project whose vitest is FAKE_VITEST, with `fallback` as vitest's code and a std-env that reads AI_AGENT."""
    tree = {"package.json": json.dumps({"name": "p", "version": "1.0.0", "scripts": scripts or {"test": "vitest run"}}),
            "node_modules/vitest/package.json": json.dumps({"name": "vitest", "version": "4.1.0"}),
            "node_modules/vitest/dist/chunks/coverage.js": fallback, **(files or {})}
    if std_env:
        tree["node_modules/std-env/package.json"] = json.dumps({"name": "std-env", "type": "module", "exports": "./index.mjs"})
        tree["node_modules/std-env/index.mjs"] = "export const isAgent = !!process.env.AI_AGENT\n"
    for name, body in tree.items():
        os.makedirs(os.path.dirname(os.path.join(dir, name)), exist_ok=True)
        with open(os.path.join(dir, name), "w") as f:
            f.write(body)
    os.makedirs(os.path.join(dir, "node_modules", ".bin"), exist_ok=True)
    make_hook(os.path.join(dir, "node_modules", ".bin", "vitest"), FAKE_VITEST)
    return dir


class VitestProgressTest(unittest.TestCase):
    def setUp(self):
        self.dir = os.path.realpath(tempfile.mkdtemp())
        self.pool = os.path.join(self.dir, "pool")
        self.env = {k: v for k, v in BASE.items() if k not in ("AI_AGENT", "GITHUB_ACTIONS")}
        self.env.update(RUNNER_POOL_DIR=self.pool, RUNNER_POOL_TOKENS="3", RUNNER_POOL_MEM_MIN="0",
                        RUNNER_POOL_NODES=os.devnull)

    def vitest(self, cmd, project, **env):
        """What the fake vitest received; checks the progress file is gone once the run ends."""
        p = subprocess.run([RUN, cmd], cwd=project, capture_output=True, text=True, env=dict(self.env, **env), timeout=60)
        got = json.loads(p.stdout.strip().splitlines()[-1])
        if got["progress"]:
            self.assertTrue(got["progress"].startswith(os.path.join(self.pool, "progress-")), got)
            self.assertFalse(os.path.exists(got["progress"]))
        return got["args"], p.stdout

    def test_a_vitest_run_keeps_the_reporters_it_would_have_had_and_gets_the_progress_one(self):
        project = vitest_project(os.path.join(self.dir, "p"))
        ours = f"--reporter={REPORTER}"
        for cmd, env, args in [
            ("node_modules/.bin/vitest run a.test.ts", {"AI_AGENT": "claude"}, ["run", "a.test.ts", "--reporter=agent", ours]),
            ("node_modules/.bin/vitest run a.test.ts", {}, ["run", "a.test.ts", "--reporter=default", ours]),
            ("node_modules/.bin/vitest run a.test.ts", {"GITHUB_ACTIONS": "true"},
             ["run", "a.test.ts", "--reporter=default", "--reporter=github-actions", ours]),
            ("node_modules/.bin/vitest run --reporter=dot a.test.ts", {"AI_AGENT": "claude"},
             ["run", "--reporter=dot", "a.test.ts", ours]),
            ("node_modules/.bin/vitest related src/a.ts > out.log 2>&1; cat out.log", {}, ["related", "src/a.ts", "--reporter=default", ours]),
            ("cd sub && ../node_modules/.bin/vitest run", {}, ["run", "--reporter=default", ours]),
        ]:
            with self.subTest(cmd=cmd, env=env):
                os.makedirs(os.path.join(project, "sub"), exist_ok=True)
                self.assertEqual(self.vitest(cmd, project, **env)[0], args)

    def test_a_copy_of_the_script_without_its_helper_files_leaves_vitest_alone(self):
        project = vitest_project(os.path.join(self.dir, "p"))
        lone = os.path.join(self.dir, "lone")
        os.makedirs(lone)
        shutil.copy(RUN, os.path.join(lone, "runner-pool"))  # as an older cache dir gets only the script
        shutil.copy(os.path.join(os.path.dirname(RUN), "..", "hooks", "guard.py"), lone)
        p = subprocess.run([os.path.join(lone, "runner-pool"), "node_modules/.bin/vitest run a.test.ts"], cwd=project,
                           capture_output=True, text=True, env=dict(self.env, AI_AGENT="claude"), timeout=60)
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertEqual(json.loads(p.stdout.strip().splitlines()[-1])["args"], ["run", "a.test.ts"])

    def test_npm_test_prints_the_script_line_it_always_printed(self):
        project = vitest_project(os.path.join(self.dir, "p"))
        args, out = self.vitest("npm test -- a.test.ts", project, AI_AGENT="claude")
        self.assertEqual(args, ["run", "a.test.ts", "--reporter=agent", f"--reporter={REPORTER}"])
        self.assertIn("> vitest run a.test.ts\n", out)
        self.assertNotIn("--reporter", out.split("{")[0])

    def test_vitest_3_falls_back_to_default_even_in_an_agent_session(self):
        project = vitest_project(os.path.join(self.dir, "p"), fallback=FALLBACK_3, std_env=False)
        self.assertEqual(self.vitest("node_modules/.bin/vitest run", project, AI_AGENT="claude")[0],
                         ["run", "--reporter=default", f"--reporter={REPORTER}"])

    def test_no_reporter_is_added_where_the_run_could_lose_its_own(self):
        base = {"base.ts": "export default { test: { reporters: ['verbose'] } }\n"}
        for name, project, cmd in [
            ("config sets reporters", {"files": {"vitest.config.ts": "export default { test: { reporters: ['verbose'] } }"}}, "run"),
            ("a local base config sets them", {"files": {**base, "vite.config.mts": "import b from './base'\nexport default b"}}, "run"),
            ("an import that cannot be found", {"files": {"vitest.config.ts": "import b from './gone'\nexport default b"}}, "run"),
            ("watch", {}, "watch"), ("--watch", {}, "--watch"), ("list", {}, "list"),
            ("unknown fallback code", {"fallback": "if (!resolved.reporters.length) resolved.reporters.push(['x'])"}, "run"),
            ("std-env missing", {"std_env": False}, "run"),
        ]:
            with self.subTest(name):
                p = vitest_project(os.path.join(self.dir, name.replace(" ", "-")), **project)
                self.assertEqual(self.vitest(f"node_modules/.bin/vitest {cmd}", p)[0], [cmd])

    def test_only_the_calls_it_planned_get_the_flags(self):
        project = vitest_project(os.path.join(self.dir, "p"), scripts={"test": "vitest run && echo done"})
        p = subprocess.run([RUN, "node_modules/.bin/vitest run a.test.ts; node_modules/.bin/vitest --watch; npm test"],
                           cwd=project, capture_output=True, text=True, env=self.env, timeout=60)
        got = [json.loads(l)["args"] for l in p.stdout.splitlines() if l.startswith("{")]
        self.assertEqual(got, [["run", "a.test.ts", "--reporter=default", f"--reporter={REPORTER}"], ["--watch"], ["run"]])

    def test_the_lock_names_the_progress_file_until_the_run_ends(self):
        project = vitest_project(os.path.join(self.dir, "p"))
        p = subprocess.Popen([RUN, "node_modules/.bin/vitest run"], cwd=project, env=dict(self.env, FAKE_VITEST_MS="3000"),
                             stdout=subprocess.DEVNULL)
        try:
            for _ in range(100):
                hs = json.loads(subprocess.run([RUN, "--status", "--json"], capture_output=True, text=True,
                                               env=self.env).stdout)["holders"]
                if hs and hs[0]["progress"] and os.path.exists(hs[0]["progress"]):
                    break
                time.sleep(0.1)
            self.assertEqual(hs[0]["progress"], os.path.join(self.pool, f"progress-{p.pid}.json"))
            with open(hs[0]["progress"]) as f:
                self.assertEqual(json.load(f)["done"], 1)
        finally:
            p.wait(30)
        self.assertFalse(os.path.exists(hs[0]["progress"]))

    def test_the_reporter_counts_finished_files_and_writes_at_most_every_half_second(self):
        out = os.path.join(self.dir, "progress.json")
        script = f"""
import Reporter from {json.dumps(REPORTER)}
import {{ readFileSync }} from 'node:fs'
let t = 1000
const r = new Reporter({{ path: {json.dumps(out)}, now: () => t }})
const read = () => JSON.parse(readFileSync({json.dumps(out)}, 'utf8'))
const seen = []
r.onTestRunStart([1, 2, 3]); seen.push(read())
t += 600; r.onTestModuleEnd({{ state: () => 'passed' }}); seen.push(read())
t += 100; r.onTestModuleEnd({{ state: () => 'failed' }}); seen.push(read())
r.onTestRunEnd(); seen.push(read())
console.log(JSON.stringify(seen))
"""
        p = subprocess.run(["node", "--input-type=module", "-e", script], capture_output=True, text=True, timeout=30)
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertEqual(json.loads(p.stdout), [
            {"done": 0, "total": 3, "failed": 0, "updated": 1000},
            {"done": 1, "total": 3, "failed": 0, "updated": 1600},
            {"done": 1, "total": 3, "failed": 0, "updated": 1600},  # 100 ms later: held back
            {"done": 2, "total": 3, "failed": 1, "updated": 1700}])



class NpmCiReuseTest(unittest.TestCase):
    """`npm ci` with the same package-lock.json reuses node_modules instead of installing it again."""

    def setUp(self):
        self.dir = os.path.realpath(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.dir, True)
        self.tokens = os.path.join(self.dir, "tokens")
        os.makedirs(self.tokens)
        self.bin = os.path.join(self.dir, "bin")
        os.makedirs(self.bin)
        self.calls = os.path.join(self.dir, "npm-calls.txt")
        # A stand-in npm: `ci` fills node_modules the way npm does (wiping it first), `run x` is logged.
        make_hook(os.path.join(self.bin, "npm"), f"""#!/bin/sh
echo "$*" >> {self.calls}
if [ "$1" = ci ]; then rm -rf node_modules; mkdir -p node_modules/.bin node_modules/.vite; echo pkg > node_modules/pkg.js; fi
""")
        make_hook(os.path.join(self.bin, "node"), "#!/bin/sh\necho v24.0.0\n")
        self.env = dict(BASE, PATH=f"{self.bin}:{os.environ['PATH']}", RUNNER_POOL_DIR=self.tokens, RUNNER_POOL_TOKENS="3",
                        RUNNER_POOL_MEM_MIN="0", RUNNER_POOL_WAIT_MAX="30", RUNNER_POOL_NODES=os.path.join(self.dir, "none"))
        self.repo = os.path.join(self.dir, "repo")
        subprocess.run(["git", "init", "-q", self.repo], check=True)
        self.write("package.json", json.dumps({"scripts": {"prepare": "echo hooks"}, "devDependencies": {"a": "1"}}))
        self.write("package-lock.json", '{"lockfileVersion": 3}')
        subprocess.run(["git", "-C", self.repo, "add", "."], check=True)
        subprocess.run(["git", "-C", self.repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "x"], check=True)

    def write(self, name, text, root=None):
        with open(os.path.join(root or self.repo, name), "w") as f:
            f.write(text)

    def npm(self, cmd, cwd=None, **env):
        p = subprocess.run([RUN, *shlex.split(cmd)] if not cmd.startswith("sh:") else [RUN, cmd[3:]],
                           cwd=cwd or self.repo, env=dict(self.env, **env), capture_output=True, text=True, timeout=60)
        self.assertEqual(p.returncode, 0, p.stderr)
        return p

    def npm_calls(self):
        try:
            with open(self.calls) as f:
                lines = f.read().splitlines()
        except OSError:
            return []
        os.remove(self.calls)
        return lines

    def test_a_second_npm_ci_with_the_same_lock_does_not_install_again(self):
        self.npm("npm ci --no-audit --no-fund")
        self.assertEqual(self.npm_calls(), ["ci --no-audit --no-fund"])
        p = self.npm("sh:npm ci --no-audit --loglevel=error > ci.log 2>&1")
        self.assertEqual(self.npm_calls(), [])
        with open(os.path.join(self.repo, "ci.log")) as f:
            self.assertIn("npm ci skipped", f.read())  # the log the caller reads next still says what happened

    def test_a_changed_lock_or_dependency_installs_again(self):
        self.npm("npm ci")
        self.write("package-lock.json", '{"lockfileVersion": 3, "x": 1}')
        self.npm("npm ci")
        self.write("package.json", json.dumps({"scripts": {"prepare": "echo hooks"}, "devDependencies": {"a": "2"}}))
        self.npm("npm ci")
        self.assertEqual(self.npm_calls(), ["ci", "ci", "ci"])

    def test_a_scripts_only_change_to_package_json_still_reuses(self):
        self.npm("npm ci")
        self.write("package.json", json.dumps({"scripts": {"prepare": "echo hooks", "lint": "x"}, "devDependencies": {"a": "1"}}))
        self.npm("npm ci")
        self.assertEqual(self.npm_calls(), ["ci"])

    def test_an_npm_ci_with_other_flags_or_forced_always_installs(self):
        self.npm("npm ci")
        self.npm("npm ci --omit=dev")
        self.npm("npm ci", RUNNER_POOL_NPM_CI="always")
        self.assertEqual(self.npm_calls(), ["ci", "ci --omit=dev", "ci"])

    def test_a_failed_npm_ci_leaves_no_stamp(self):
        make_hook(os.path.join(self.bin, "npm"), f"#!/bin/sh\necho \"$*\" >> {self.calls}\nmkdir -p node_modules\nexit 1\n")
        subprocess.run([RUN, "npm", "ci"], cwd=self.repo, env=self.env, capture_output=True)
        subprocess.run([RUN, "npm", "ci"], cwd=self.repo, env=self.env, capture_output=True)
        self.assertEqual(self.npm_calls(), ["ci", "ci"])

    def test_npm_ci_inside_a_script_is_reused_too(self):
        self.npm("npm ci")
        self.write("check.sh", "npm ci --no-audit > ci.log 2>&1\n")
        self.npm("bash check.sh")
        self.assertEqual(self.npm_calls(), ["ci"])

    @unittest.skipUnless(sys.platform == "darwin", "cloning a folder in one call is macOS clonefile")
    def test_a_new_worktree_clones_node_modules_from_one_with_the_same_lock(self):
        self.npm("npm ci")
        wt = os.path.join(self.dir, "wt")
        subprocess.run(["git", "-C", self.repo, "worktree", "add", "-q", "--detach", wt], check=True)
        self.npm("npm ci", cwd=wt)
        self.assertEqual(self.npm_calls(), ["ci", "run prepare --ignore-scripts"])  # its own lifecycle scripts still run there
        self.assertTrue(os.path.isfile(os.path.join(wt, "node_modules", "pkg.js")))
        self.assertFalse(os.path.exists(os.path.join(wt, "node_modules", ".vite")))  # caches keyed by the old path
        self.npm("npm ci --prefix wt", cwd=self.dir)
        self.assertEqual(self.npm_calls(), [])

    def test_a_new_worktree_whose_lock_differs_installs(self):
        self.npm("npm ci")
        wt = os.path.join(self.dir, "wt")
        subprocess.run(["git", "-C", self.repo, "worktree", "add", "-q", "--detach", wt], check=True)
        self.write("package-lock.json", '{"lockfileVersion": 3, "x": 2}', root=wt)
        self.npm("npm ci", cwd=wt)
        self.assertEqual(self.npm_calls(), ["ci", "ci"])


class RunLogTest(unittest.TestCase):
    """runs.jsonl keeps about a week, trimmed when a run is logged."""

    def line(self, days_ago, cmd):
        start = time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(time.time() - days_ago * 86400))
        return json.dumps({"start": start, "host": "local", "cmd": cmd}) + "\n"

    def logged(self, d):
        subprocess.run([RUN, "true"], capture_output=True, cwd=d, env=dict(BASE, RUNNER_POOL_DIR=d))
        with open(os.path.join(d, "runs.jsonl")) as f:
            return [json.loads(l)["cmd"] for l in f]

    def test_logging_a_run_drops_runs_older_than_a_week_once_the_log_holds_more_than_eight_days(self):
        with tempfile.TemporaryDirectory() as d:
            with open(os.path.join(d, "runs.jsonl"), "w") as f:
                f.writelines([self.line(9, "nine"), self.line(7.5, "seven and a half"), self.line(1, "one")])
            self.assertEqual(self.logged(d), ["one", "true"])

    def test_a_log_that_spans_under_eight_days_is_left_whole(self):
        with tempfile.TemporaryDirectory() as d:
            with open(os.path.join(d, "runs.jsonl"), "w") as f:
                f.writelines([self.line(7.5, "seven and a half"), self.line(1, "one")])
            self.assertEqual(self.logged(d), ["seven and a half", "one", "true"])
