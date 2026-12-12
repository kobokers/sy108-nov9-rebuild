#!/usr/bin/env python3
"""Apply the pinned SY108 B28 and LuCI V4 overlay to a fresh source checkout."""
import hashlib
import shutil
import subprocess
import sys
from pathlib import Path


OVERVIEW_SOURCE_SHA256 = (
    "0a5ae5b046f95778432fcb6e5d5bc44b8c58552dae50e5bd9552da79b29dae6d"
)
BUILDER_OVERVIEW_SHA256 = (
    "1aff3d21968e0bb9480d56196da664bac1fd3b45a7dd1accbc00d486effe7f4e"
)
PACKAGE = Path("packages/luci-app-udx")
OVERVIEW = Path("root/www/luci-static/resources/view/udx/overview.js")
MAKEFILE_DEPENDENCIES = (
    "  DEPENDS:=+udx-device +luci-base +luci-mod-system "
    "+luci-i18n-base-zh-cn +luci-app-sy108-system"
)
BUILD_MARKER = "$(eval $(call BuildPackage,luci-app-udx))"
POSTINSTALL = """
define Package/luci-app-udx/postinst
#!/bin/sh
if [ -n "$${IPKG_INSTROOT}" ]; then
	mkdir -p "$${IPKG_INSTROOT}/etc/rc.d"
	ln -sf ../init.d/sy108-ca "$${IPKG_INSTROOT}/etc/rc.d/S99sy108-ca"
else
	/etc/init.d/sy108-ca enable
fi
endef
"""


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def copy_checked(source, destination):
    content_hash = sha256(source)
    if destination.exists():
        if sha256(destination) != content_hash:
            raise ValueError(f"Unexpected existing file: {destination}")
        return
    destination.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, destination)
    if source.name in ("sy108-ca", "sy108-ca.py"):
        destination.chmod(0o755)


def main():
    if len(sys.argv) != 3:
        raise SystemExit("usage: apply-sy108-firmware-overlay.py SOURCE_TREE REPO_ASSETS")

    source = Path(sys.argv[1]).resolve()
    assets = Path(sys.argv[2]).resolve()
    patch = assets / "SY108_B28_LuCI_Mask_Fix.patch"
    overlay = assets / "firmware-overlay/root"
    package = source / PACKAGE
    if not (source / ".git").exists() or not patch.is_file() or not overlay.is_dir():
        raise ValueError("Expected a fresh SY108 source tree and complete repository assets")

    check = subprocess.run(
        ["git", "-C", str(source), "apply", "--check", str(patch)],
        check=False,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    if check.returncode:
        raise ValueError("B28 patch does not apply cleanly: " + check.stderr.strip())
    subprocess.run(["git", "-C", str(source), "apply", str(patch)], check=True)

    overview = package / OVERVIEW
    if overview.exists() and sha256(overview) not in (
        OVERVIEW_SOURCE_SHA256,
        BUILDER_OVERVIEW_SHA256,
        sha256(overlay / OVERVIEW),
    ):
        raise ValueError("Pinned LuCI Overview source changed; refusing to replace it")

    makefile = package / "Makefile"
    text = makefile.read_text()
    with_python = MAKEFILE_DEPENDENCIES + " +python3"
    if with_python not in text:
        if text.count(MAKEFILE_DEPENDENCIES) != 1:
            raise ValueError("Unexpected luci-app-udx package dependencies")
        makefile.write_text(text.replace(MAKEFILE_DEPENDENCIES, with_python, 1))
        text = makefile.read_text()
    if "define Package/luci-app-udx/postinst" not in text:
        if text.count(BUILD_MARKER) != 1:
            raise ValueError("Unexpected luci-app-udx package build marker")
        makefile.write_text(text.replace(BUILD_MARKER, POSTINSTALL + "\n" + BUILD_MARKER, 1))

    for source_file in sorted(overlay.rglob("*")):
        if not source_file.is_file():
            continue
        relative = source_file.relative_to(overlay)
        destination = package / relative
        if relative == OVERVIEW and destination.exists():
            if sha256(destination) == sha256(source_file):
                continue
            if sha256(destination) not in (
                OVERVIEW_SOURCE_SHA256,
                BUILDER_OVERVIEW_SHA256,
            ):
                raise ValueError("Pinned LuCI Overview source changed; refusing to replace it")
            destination.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source_file, destination)
        else:
            copy_checked(source_file, destination)

    required = [
        package / OVERVIEW,
        package / "root/www/luci-static/resources/sy108ca.js",
        package / "root/usr/libexec/sy108-ca.py",
        package / "root/usr/libexec/rpcd/sy108-ca",
        package / "root/etc/init.d/sy108-ca",
        package / "root/usr/share/rpcd/acl.d/luci-app-sy108-ca.json",
    ]
    for path in required:
        if not path.is_file():
            raise ValueError("Overlay file missing after install: " + str(path))
    subprocess.run(["git", "-C", str(source), "diff", "--check"], check=True)
    print("Applied B28 controller patch and LuCI dashboard V4 overlay.")
    for path in required:
        print(sha256(path), path.relative_to(source))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        raise SystemExit("STOP: " + str(error))
