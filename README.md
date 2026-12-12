# SY108 OpenWrt rebuild with B28 and LuCI V4

This repository builds the pinned SY108-658 OpenWrt 25.12.5 source and carries the LTE B28 controller change plus the latest local LuCI V4 dashboard update.

## GitHub Actions outputs

Start either workflow from **Actions → Run workflow**.

| Workflow | Artifact | Contents |
| --- | --- | --- |
| **Build SY108 Main with B28 and LuCI V4** | `SY108-UDX710-OpenWrt-25.12.5-B28-LuCI-V4-unverified` | Full `sysupgrade.bin`, main kernel image, build metadata, source revisions, and SHA-256 checksums |
| **Build SY108 B28 and LuCI V4 Controller APKs (experimental)** | `SY108-B28-LuCI-V4-controller-APKs-experimental` | The `udx-cellular` and `luci-app-udx` packages only |

The full-image workflow applies [the B28 controller patch](SY108_B28_LuCI_Mask_Fix.patch) and the V4 LuCI dashboard and CA helper overlay under [firmware-overlay](firmware-overlay/root/). The dashboard adds the compact UDX Overview with tabs, and packages the CA helper, boot-enabled startup service, RPC wrapper, and permissions it needs. The overlay script checks the pinned source files before changing them.

The B28 APK workflow applies the same patch and overlay but only publishes the two APKs. It does not produce a full image.

## What is included

- LTE B28 controller support and its LuCI band selector update.
- LuCI dashboard V4 and the CA helper that powers its carrier controls and status panel.
- Existing CA helper logic from the local monitor V2 source.
- Python 3 as a declared dependency of `luci-app-udx`.

The experimental `nv_b28_agc_candidate`, `nv_b28_common_candidate`, runtime partition snapshots, rollback images, and diagnostic captures are **not** included in the firmware build. The workflow does not patch modem NV or calibration data.

The standalone [dashboard V4 installer and rollback](sy108-dashboard-v4/README.md) remain available for updating an existing device without installing a complete image.

## Pinned source revisions

- SY108 integration source: [jason-liu-4980/sy108-mainline](https://github.com/jason-liu-4980/sy108-mainline), commit `15d4ccce67e00fc04a87959ac2e7f33a3f6ca1c5`, OpenWrt `v25.12.5`.
- Archived builder: [xuxin1955/Actions](https://github.com/xuxin1955/Actions), commit `508f6ca98e2d0edf5cac8205d162a57dd1fe5511`.

These pinned revisions make the build inputs repeatable. The archived builder currently changes a kernel archive checksum mismatch into a warning and continues; the build log will show this. That warning is not source integrity verification.

## Version observed on the SY108

LuCI **Status → Overview** reported OpenWrt `25.12.5 r33051-f5dae5ece4`, LuCI `HEAD detached at 128a7812` (branch `26.180.75667~128a781`), and kernel `7.3.0`. This live version report does not prove that a particular build artifact matches the installed image; compare build provenance and SHA-256 values.

## Build and download

1. Open **Actions** and select **Build SY108 Main with B28 and LuCI V4**.
2. Choose **Run workflow** on `main`.
3. When it finishes, download the named artifact from the workflow run.

The full OpenWrt build can take several hours. Actions retains these artifacts for 30 days. The full image is named **unverified** because it has not been confirmed by installing and validating the produced image on the device. Verify its checksums and keep a recovery path before installation.

## Repository files

- `.github/workflows/reproduce-sy108-nov9.yml` — full sysupgrade build with the B28 and V4 overlay.
- `.github/workflows/build-b28-cellular-apks.yml` — experimental controller package build.
- `scripts/apply-sy108-firmware-overlay.py` — guarded source overlay used by both workflows.
- `firmware-overlay/root/` — LuCI V4 page, CA UI module, worker, service, RPC wrapper, and ACL.
- `SY108_B28_LuCI_Mask_Fix.patch` — controller mask and band selector changes.
