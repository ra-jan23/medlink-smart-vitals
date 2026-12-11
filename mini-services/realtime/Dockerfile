# MedLink IPMS — realtime event hub (socket.io, port 3102)
FROM oven/bun:1
WORKDIR /hub
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY index.ts ./
# Env at runtime: INTERNAL_EMIT_KEY (required)
EXPOSE 3102
# TCP liveness probe — engine.io owns every HTTP path ("/" gateway convention),
# so a TCP connect is the correct health signal for this service.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD bun -e "const n=require('net');const s=n.connect(3102,'127.0.0.1');s.on('connect',()=>{s.destroy();process.exit(0)});s.on('error',()=>process.exit(1));setTimeout(()=>process.exit(1),3000)"
CMD ["bun", "--hot", "index.ts"]
