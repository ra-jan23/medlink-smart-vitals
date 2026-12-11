# MedLink IPMS — main Next.js application (cloud layer)
# Multi-stage build with Bun. The Prisma client is generated inside the image
# (postinstall); the SQLite database is attached as a volume at runtime.
# Build:  docker build -t medlink-app .
# Run:    docker compose up  (recommended — wires env + volumes + ports)

FROM oven/bun:1 AS deps
WORKDIR /app
COPY package.json bun.lock ./
COPY prisma ./prisma
RUN bun install --frozen-lockfile

FROM oven/bun:1 AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# prisma generate runs via the postinstall hook if present; run it explicitly
# to be safe, then produce the standalone production build.
RUN bunx prisma generate && bun run build

FROM oven/bun:1 AS runner
WORKDIR /app
ENV NODE_ENV=production
# Runtime configuration comes from the environment (no secrets baked in):
# DATABASE_URL, SESSION_SECRET, DEVICE_API_KEY, INTERNAL_EMIT_KEY, ports.
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/node_modules/@prisma ./node_modules/@prisma
COPY --from=builder /app/node_modules/prisma ./node_modules/prisma
COPY docker-entrypoint.sh ./
RUN chmod +x docker-entrypoint.sh
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD bun -e "fetch('http://localhost:3000/api/system/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
ENTRYPOINT ["./docker-entrypoint.sh"]
