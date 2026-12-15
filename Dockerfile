# Production image: the Rust server plus the built Svelte app (docs/RTM.md OPS-5).
# Base images are pinned by digest (tag kept for humans); Dependabot updates both.
# Built and smoke-tested in CI, then deployed to Render by digest (D25).
#   make image   (docker build --platform linux/amd64: Render runs amd64 only)

# ---- web: build the Svelte app ------------------------------------------------
FROM node:26.15.0-trixie-slim@sha256:d1bc497dd8ceb2b022365a924f667bca16d1cfe64079911ede70f426a8346818 AS web
WORKDIR /src
RUN npm install --global --no-fund --no-audit pnpm@10.34.10
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY web/package.json web/
RUN pnpm install --frozen-lockfile --filter charsheet-web
COPY web/ web/
RUN pnpm --dir web build

# ---- server: build the Rust binary -------------------------------------------
FROM rust:1.100.1-slim-trixie@sha256:391b75c3f92c9be38199a8c5b93a4e05394f1b33e288aac99f327706f918a578 AS server
# Use the image's toolchain as-is (rust-toolchain.toml would add dev-only components).
ENV RUSTUP_TOOLCHAIN=1.100.1 CARGO_TERM_COLOR=never
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY backend/ backend/
RUN cargo build --release --locked -p charsheet-server \
 && cp target/release/charsheet-server /charsheet-server

# ---- runtime: no shell, no package manager, not root --------------------------
FROM gcr.io/distroless/cc-debian13:nonroot@sha256:147226966a55b5d45e282d5c504872f2b0abcc2ef2a3a7eba44f8e175f872bdd
ARG RELEASE=unknown
LABEL org.opencontainers.image.source="https://github.com/krab7191/Pathfinder-Sheet" \
      org.opencontainers.image.description="pfchar: Pathfinder character sheets" \
      org.opencontainers.image.licenses="MIT"
WORKDIR /app
COPY --from=server /charsheet-server /app/charsheet-server
COPY --from=web /src/web/build /app/web
ENV STATIC_DIR=/app/web \
    PORT=10000 \
    COOKIE_SECURE=true \
    CHARSHEET_NO_DOTENV=1 \
    CHARSHEET_RELEASE=${RELEASE} \
    RUST_LOG=info
EXPOSE 10000
USER nonroot
ENTRYPOINT ["/app/charsheet-server"]
