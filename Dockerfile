FROM node:22-slim

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build && npm prune --omit=dev

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3401
ENV STORAGE_DIR=/data/runtime
ENV CATALOG_DATA_DIR=/data/catalog

EXPOSE 3401

CMD ["node", "server.mjs"]
