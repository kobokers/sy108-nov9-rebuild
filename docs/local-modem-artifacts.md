# SY108 modem artifact inventory

This note maps the modem-related files in the working folder to the firmware rebuild repository. These artifacts are local snapshots and offline candidates; the names alone do not establish that a candidate is the final or validated release.

## Full firmware versus modem partitions

The full OpenWrt system image is produced by the **Build SY108 Main with B28 and LuCI V4** GitHub Actions workflow as `sysupgrade.bin`. It is not among the local `patch*-runtime*.bin` files below. The full-image workflow now applies the B28 controller patch and includes the V4 dashboard with its CA helper. It does not include the experimental local NV or runtime partition candidates.

The local runtime files are UDX710 modem NV/runtime partition images, not complete router firmware:

| Local file | SHA-256 | Meaning |
| --- | --- | --- |
| `patch2-runtime-current.bin` | `002718b94d56b25374409f310bdd7ef2ac54eb52c90037aa85984c22c45fd3bb` | Runtime snapshot used as the source for the offline patch 3 candidate |
| `patch3-runtime-offline-candidate.bin` | `8957ee46f37e382fbf677d42054c9ac253bd3ec4a7532354a55711e98653248a` | Offline candidate described by `patch3-runtime-manifest.json`; derived from patch 2 snapshot |
| `patch3-runtime-current.bin` | `091b62b2fb757cd196c4c9c1f5bf32e826229257cf3b604defc5e911664c73e2` | Later file named “current”; it does not match the offline candidate hash |
| `patch2-runtime-rebased-rollback.bin` | `590a7762742eff618bcfeb995753aa4c1a9eac29220e56b049afa4c0137d3ecd` | Rebased rollback image |

The manifest's candidate hash matches `patch3-runtime-offline-candidate.bin`, not `patch3-runtime-current.bin`. Keep those files distinguished.

## B28 NV candidates

- `nv_b28_before/` contains the before snapshots.
- `nv_b28_agc_candidate/` contains an offline candidate for two B28-related NV records. Its manifest records source and candidate hashes.
- `nv_b28_common_candidate/` is a separate common-calibration comparison candidate. Its manifest records its source and candidate hashes.
- `patch2-rollback/` contains rollback partition images.

The Python scripts `sy108_b28_agc_candidate.py` and `sy108_b28_common_candidate.py` build and validate these candidates offline. Their source comments explicitly state that they do not access or flash a modem. The candidates are not proof of RF validation or a release.

## LuCI files

The [V4 dashboard overlay](../sy108-dashboard-v4/README.md) is a separate UI update with payload, installer, rollback path, and tests. It is not a modem runtime image and is not integrated into the baseline sysupgrade workflow. The B28 source patch in this repository changes the UDX Cellular band selector and its LTE band-mask handling.

## Publishing and handling

This repository documents the rebuild and patch workflow; it does not contain these raw modem partition or NV files. Raw captures, including the SA NAS capture folder and PHY data, are not included as public release artifacts because diagnostic data may identify a subscriber or network.

Before publishing any binary candidate as a release, identify the exact intended artifact, verify it on the target device and test setup, and publish its SHA-256 alongside it. Do not substitute a partition snapshot for a complete `sysupgrade.bin`.
