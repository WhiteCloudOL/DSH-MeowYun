"""Install an offline fixture via the real DSH profile plugin installer."""

import io
import json
from pathlib import Path
import subprocess
import tarfile
import tempfile


root = Path("/workspace")
package_name = "dsh-meowyun-install-smoke"
with tempfile.TemporaryDirectory(prefix="plugin-test-", dir=root) as temp:
    scratch = Path(temp)
    archive = scratch / f"{package_name}-0.0.1.tgz"
    package = {
        "name": package_name,
        "version": "0.0.1",
        "type": "module",
        "exports": "./index.mjs",
        "dsh": {"bundle": {"patch": "./cordis.patch.yml"}},
    }
    files = {
        "package.json": json.dumps(package),
        "index.mjs": f"export const name = '{package_name}'; export function apply() {{}}",
        "cordis.patch.yml": f"- insert:\n    - id: {package_name}\n      name: {package_name}\n",
    }
    with tarfile.open(archive, "w:gz") as bundle:
        for filename, contents in files.items():
            data = contents.encode()
            entry = tarfile.TarInfo(f"package/{filename}")
            entry.size = len(data)
            bundle.addfile(entry, io.BytesIO(data))
    home = Path("/workspace/.runtime/dsh")
    subprocess.run(
        ["dsh", "plugin", "--profile", "web", "add", str(archive), "--offline", "--ignore-scripts"],
        cwd=root, check=True, timeout=30,
    )
    profile = home / "profiles/web"
    plugin = (profile / "node_modules" / package_name).resolve(strict=True)
    pnpm_store = Path(subprocess.check_output(["pnpm", "store", "path"], text=True).strip())
    assert plugin.is_relative_to(root)
    assert pnpm_store.is_relative_to(root)
    assert plugin.stat().st_dev == root.stat().st_dev == pnpm_store.stat().st_dev
    assert json.loads((plugin / "package.json").read_text())["name"] == package_name

    for manager, options in (("npm", ["install", "-g"]), ("pnpm", ["add", "-g"])):
        subprocess.run(
            [manager, *options, "--offline", "--ignore-scripts", str(archive)],
            cwd=root, check=True, timeout=30,
        )
        global_root = Path(
            subprocess.check_output([manager, "root", "-g"], text=True).strip()
        )
        installed = (global_root / package_name / "package.json").resolve(strict=True)
        assert installed.is_relative_to(root)
        assert installed.stat().st_dev == root.stat().st_dev

print(json.dumps({
    "plugin_installed": True,
    "profile_and_pnpm_store_in_workspace": True,
    "npm_and_pnpm_global_installs_in_workspace": True,
}))
