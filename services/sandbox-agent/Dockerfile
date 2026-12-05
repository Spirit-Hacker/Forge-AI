FROM node:22-bookworm-slim

WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev

COPY dist ./dist

RUN mkdir -p /workspace \
    && chown -R node:node /workspace /app

USER node

ENV NODE_ENV=production
ENV PORT=4003
ENV WORKSPACE_ROOT=/workspace

EXPOSE 4003

CMD ["node", "dist/server.js"]