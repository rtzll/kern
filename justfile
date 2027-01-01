default:
    @just --list

setup:
    npm ci
    npm ci --prefix viewer --ignore-scripts
    viewer/node_modules/.bin/playwright-core install chromium --only-shell

run: build
    python3 -m http.server 5187 --bind 127.0.0.1 --directory dist

# The site build includes the scene checks, type checks and regular tests.
build:
    npm run build

fmt:
    npm run format -- --write

lint:
    npm run lint

test:
    npm test

check:
    npm run check

stress seed="42":
    PBT_SEED={{quote(seed)}} PBT_MAX_RUNS=10000 npm run simulate

dry-run: build
    npm run deploy -- --dry-run
