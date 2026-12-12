# SY108 Nov 9 OpenWrt rebuild

This repository records a reproducible rebuild of the SY108-658 OpenWrt Main firmware from the source and cloud builder used for the Nov 9, 2026 installation. It also contains an experimental LTE B28 controller patch.

## What the workflows build

Both workflows are started manually from **GitHub → Actions → Run workflow**.

| Workflow | Output | What it contains |
| --- | --- | --- |
| **Reproduce SY108 Nov 9 OpenWrt Main** | `SY108-Nov9-OpenWrt-Main-unverified` artifact | Baseline `sysupgrade.bin`, main kernel image, build metadata, source revisions, and SHA-256 checksums |
| **Build SY108 B28 Controller APKs (experimental)** | `SY108-B28-controller-APKs-experimental` artifact | Experimental `udx-cellular` and `luci-app-udx` APKs, the applied patch, source revisions, and SHA-256 checksums |

The B28 workflow builds the matching controller packages and **does not create a patched sysupgrade image**. It adds LTE B28 to the UDX Cellular band selector and corrects the controller's LTE band-mask handling for the additional mask word. The patch is in [SY108_B28_LuCI_Mask_Fix.patch](SY108_B28_LuCI_Mask_Fix.patch). The `_v2` copy currently has the same contents.

## Pinned source revisions

- SY108 integration source: [jason-liu-4980/sy108-mainline](https://github.com/jason-liu-4980/sy108-mainline), commit `15d4ccce67e00fc04a87959ac2e7f33a3f6ca1c5`, OpenWrt `v25.12.5`.
- Archived builder: [xuxin1955/Actions](https://github.com/xuxin1955/Actions), commit `508f6ca98e2d0edf5cac8205d162a57dd1fe5511`.

The workflows pin both revisions so a later upstream update does not silently change the build inputs. The archived builder applies compatibility edits for its GitHub Actions environment. In particular, it reports a Linux kernel archive checksum mismatch as a warning and continues; this is not a source integrity verification.

## Version observed on the SY108

The LuCI **Status → Overview** page reported:

- Model: SY108 UDX710 CPE
- OpenWrt: `25.12.5 r33051-f5dae5ece4`
- LuCI: `HEAD detached at 128a7812`, branch `26.180.75667~128a781`
- Kernel: `7.3.0`

This is the version reported by the connected device. It does not by itself prove that a particular GitHub Actions artifact produced or matches the installed image; compare build provenance and SHA-256 values to establish that.

## Running a build

1. Open the repository's **Actions** tab.
2. Select the workflow to run.
3. Choose **Run workflow** on the `main` branch.
4. Wait for the job to finish, then download its artifact from the completed run.

The full OpenWrt build can take several hours. The B28 APK artifact is marked experimental; review the workflow logs and checksums before installing it. The baseline sysupgrade artifact is named **unverified** because artifact creation alone does not establish successful installation or device validation.

## Validation and limitations

- The B28 workflow checks the patch applies cleanly, verifies expected B28 definitions and the modem command format, and runs `git diff --check`.
- It builds and packages only the two controller APKs. It does not flash the modem, edit NV data, or distribute a B28-patched sysupgrade image.
- The baseline workflow packages the unmodified pinned Main build and records source provenance and image hashes.
- Do not treat a successful build as proof that the image or experimental packages are safe for a particular device. Keep a known-good recovery path and verify the exact artifact and checksums before installation.

## Repository contents

- `.github/workflows/reproduce-sy108-nov9.yml` — pinned baseline Main image rebuild.
- `.github/workflows/build-b28-cellular-apks.yml` — experimental B28 controller APK build.
- `SY108_B28_LuCI_Mask_Fix.patch` — B28 controller and LuCI changes.

## LuCI dashboard V4

The [V4 dashboard overlay](sy108-dashboard-v4/README.md) adds the compact UDX Overview interface and its tabbed LuCI sections. It includes the baseline and updated UI files, a guarded installer with rollback, and local UI checks. This overlay is separate from the baseline sysupgrade workflow; it is not included in the firmware image or the experimental B28 APK workflow.
