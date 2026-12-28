default:
    @just --list

# Run the same steps as CI.
check:
    npm ci
    npm ci --prefix viewer --ignore-scripts
    npm run typecheck
    npm test
    npm run build

# Run the unit tests.
test:
    npm test

# Build the website into dist/.
build:
    npm run build
