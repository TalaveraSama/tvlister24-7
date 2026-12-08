FROM rust:1.85-bookworm AS rust-worker
WORKDIR /build
COPY rust/udp-pacer/ ./
RUN cargo build --release --locked

FROM node:22-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package*.json ./
RUN npm install

COPY . .
RUN npm run build

COPY --from=rust-worker /build/target/release/tvlister-udp-pacer /usr/local/bin/tvlister-udp-pacer
ENV TVLISTER_RUST_PACER_BIN=/usr/local/bin/tvlister-udp-pacer

ENV NODE_ENV=production
# Puertos estándar del panel: 80 (HTTP) y 443 (HTTPS con el certificado montado
# en /app/certs). PORT se puede forzar con `-e PORT=...` si el 80 está ocupado.
ENV PORT=80
ENV TVLISTER_TLS_DIR=/app/certs
EXPOSE 80 443

CMD ["node", "--no-warnings", "server/index.js"]
