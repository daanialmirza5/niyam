FROM node:22-slim
ENV NODE_ENV=production PORT=3200 DATA_DIR=/app/data
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server.js ./
COPY bin ./bin
COPY src ./src
COPY public ./public
COPY samples ./samples
RUN mkdir -p /app/data && chown -R node:node /app/data
USER node
EXPOSE 3200
VOLUME ["/app/data"]
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://localhost:3200/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--disable-warning=ExperimentalWarning", "server.js"]
