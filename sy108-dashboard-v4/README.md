# SY108 dashboard V4 — compact UI

Requires the exact V3 dashboard files. Run `sh stage-from-pc.sh` from the USB-connected PC, then hard-refresh LuCI. Roll back to V3 with `sh stage-from-pc.sh --rollback`.

Only overview.js changes; the existing sy108ca.js is verified and remains byte-identical. No modem helper, NV, firmware, configuration, or service restart is involved. Existing CA-changing controls remain available in the CA tab and can restart the radio when deliberately used. Backup: /root/sy108-dashboard-v4-backup.

Design: compact connection header, two panels, signal bars (visual scales only, not percentage quality), readable carrier table, responsive layout, accessible tabs. Unknown and stale measurements remain unavailable, and SCC activation is not inferred.

Tests: node test_ui.js; python3 -m unittest test_deploy.py; python3 test_browser.py (mocked LuCI APIs with Chromium/Playwright). Live Outline theme compatibility must be checked on the device.
