FROM node:22-alpine AS test
WORKDIR /app
COPY server.mjs server.test.mjs ./
USER node
RUN node --test server.test.mjs

FROM node:22-alpine
WORKDIR /app
COPY --from=test /app/server.mjs ./
USER node
EXPOSE 8787
HEALTHCHECK --interval=20s --timeout=4s --start-period=5s --retries=3 CMD ["node", "-e", "fetch('http://127.0.0.1:8787/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "server.mjs"]
