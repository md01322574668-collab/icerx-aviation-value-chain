FROM node:24-bookworm-slim
WORKDIR /app
COPY agent/package.json agent/package-lock.json ./
RUN npm ci --omit=dev
COPY agent/src ./src
COPY agent/skills ./skills
COPY agent/config/research.example.json ./config/research.example.json
USER node
EXPOSE 8787
CMD ["node","src/server.mjs"]
