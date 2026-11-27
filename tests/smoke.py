"""Run under dsh-confinement with a disposable workspace, never a live project."""

import errno
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import zipfile

from playwright.sync_api import sync_playwright


def run(*arguments, cwd=None):
    return subprocess.run(arguments, check=True, cwd=cwd, capture_output=True, text=True,
                          timeout=40).stdout.strip()


root = Path("/workspace")
assert Path.cwd() == root
assert Path(os.environ["TMPDIR"]).is_relative_to(root)
assert shutil.which("apt-get") is None
assert shutil.which("apt") is None

for destination in ("/tmp", "/var/tmp", "/dev", "/dev/shm", "/usr/local", "/etc"):
    try:
        with tempfile.NamedTemporaryFile(dir=destination):
            raise AssertionError(f"unexpected write under {destination}")
    except OSError as error:
        assert error.errno in (errno.EACCES, errno.EROFS, errno.EPERM, errno.ENOENT)

with tempfile.TemporaryDirectory(prefix="smoke-", dir=root) as name:
    work = Path(name)
    assert Path(tempfile.gettempdir()) == Path(os.environ["TMPDIR"])
    (work / "outside").symlink_to("/tmp", target_is_directory=True)
    try:
        (work / "outside/test").write_text("denied")
        raise AssertionError("symlink unexpectedly permitted a write")
    except OSError as error:
        assert error.errno in (errno.EACCES, errno.EROFS, errno.EPERM)

    (work / "probe.c").write_text("int main(void) { return 0; }\n")
    (work / "probe.cc").write_text("#include <iostream>\nint main() { std::cout << 42; }\n")
    run("gcc", "probe.c", "-o", "c-probe", cwd=work)
    run("./c-probe", cwd=work)
    run("g++", "probe.cc", "-o", "cpp-probe", cwd=work)
    assert run("./cpp-probe", cwd=work) == "42"
    run("ffmpeg", "-v", "error", "-f", "lavfi", "-i",
        "sine=frequency=440:duration=0.1", "probe.wav", cwd=work)
    assert (work / "probe.wav").stat().st_size > 100
    assert run("chromium", "--version")

    wheel = work / "quota_smoke-0.1-py3-none-any.whl"
    info = "quota_smoke-0.1.dist-info"
    contents = {
        "quota_smoke.py": "CHECK = 42\n",
        f"{info}/METADATA": "Metadata-Version: 2.1\nName: quota-smoke\nVersion: 0.1\n",
        f"{info}/WHEEL": "Wheel-Version: 1.0\nRoot-Is-Purelib: true\nTag: py3-none-any\n",
    }
    contents[f"{info}/RECORD"] = "".join(f"{entry},,\n" for entry in [*contents, f"{info}/RECORD"])
    with zipfile.ZipFile(wheel, "w") as archive:
        for entry, data in contents.items():
            archive.writestr(entry, data)
    (work / "pyproject.toml").write_text('''[project]
name = "workspace-smoke"
version = "0.1.0"
requires-python = ">=3.11"
dependencies = ["quota-smoke"]

[tool.uv.sources]
quota-smoke = { path = "quota_smoke-0.1-py3-none-any.whl" }
''')
    run("uv", "sync", "--offline", "--python", "/usr/bin/python3", cwd=work)
    assert run(".venv/bin/python", "-c", "import quota_smoke; print(quota_smoke.CHECK)",
               cwd=work) == "42"
    run("python", "-m", "venv", "manual-venv", cwd=work)
    run("manual-venv/bin/python", "-m", "pip", "install", "--no-index", str(wheel), cwd=work)
    assert run("manual-venv/bin/python", "-c", "import quota_smoke; print(quota_smoke.CHECK)",
               cwd=work) == "42"

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True, args=["--disable-dev-shm-usage"])
        page = browser.new_page()
        page.set_content("<html><title>Workspace smoke</title><body>OK</body></html>")
        assert page.title() == "Workspace smoke"
        page.screenshot(path=work / "probe.png")
        browser.close()
    assert (work / "probe.png").is_file()

print(json.dumps({"isolation": True, "apt_unavailable": True,
                  "python_venv_pip_uv": True, "c_cpp_ffmpeg": True, "playwright": True}))
