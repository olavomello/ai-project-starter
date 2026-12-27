# Source

Unmodified copy of the `webapp-testing` skill from https://github.com/anthropics/skills
(`skills/webapp-testing`, repository commit 719bc4d770751e89b8937629f83a2f87bcdef070, `SKILL.md` blob 4726215301db64a0cc4d41fc3219c61f37a30f4a).
Apache License 2.0: see `LICENSE.txt` in this folder.

Not edited here, so a newer upstream version can replace the folder as is. It drives a local web app with
Python Playwright scripts (`scripts/with_server.py` starts the app's own dev server, `examples/` shows the
patterns). It needs Python 3 and `pip install playwright` plus `playwright install chromium`; the
`tst-qa-guard` agent uses it only when the project has a web UI, and never installs anything without the
Administrator's approval.
