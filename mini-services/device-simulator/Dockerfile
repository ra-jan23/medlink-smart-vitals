# MedLink IPMS — device-fleet simulator (edge layer, port 3101)
FROM oven/bun:1
WORKDIR /sim
COPY index.ts ./
# Env at runtime: DEVICE_API_KEY (required), NEXT_API_URL (default http://app:3000)
EXPOSE 3101
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD bun -e "fetch('http://localhost:3101/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
CMD ["bun", "--hot", "index.ts"]
