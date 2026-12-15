cd "$(dirname "$0")" && node_modules/.bin/esbuild worker-src.js --bundle --format=iife --outfile=www/worker.js --target=es2022 --log-level=warning && ls -la www/worker.js
