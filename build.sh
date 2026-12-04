#!/bin/sh
# Cloudflare's previous Git build entry point. The release workflow owns uploads.
exec node verification/hosted-build.mjs --release
