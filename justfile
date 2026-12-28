set windows-shell := ["powershell.exe", "-NoLogo", "-Command"]

# Inside target, so git ignores it and it survives a reboot.
mock_dir := justfile_directory() / "src-tauri" / "target" / "mock-nano"

# List the commands
default:
    @just --list

# Start the app with a real Nano, or none
dev:
    npm run tauri dev

# Start the app with a mock Nano that has eight flights
mock $ASTRONAV_MOCK_NANO_PATH=mock_dir: mock-files
    npm run tauri dev

# Replace the mock Nano with a new one, without your changes to its settings and flights
mock-reset: && mock-files
    node -e "fs.rmSync(process.argv[1], { recursive: true, force: true })" "{{ mock_dir }}"

[private]
[unix]
mock-files:
    @test -d "{{ mock_dir }}" || npm run mock-nano -- "{{ mock_dir }}"

[private]
[windows]
mock-files:
    @if (!(Test-Path "{{ mock_dir }}")) { npm run mock-nano -- "{{ mock_dir }}" }

# Run every check that CI runs, without the release build
check:
    npm run typecheck
    npm run lint
    npm run format:check
    npm test
    cargo fmt --manifest-path src-tauri/Cargo.toml --check
    cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
    cargo test --manifest-path src-tauri/Cargo.toml
