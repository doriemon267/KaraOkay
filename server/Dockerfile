# ── Server image ───────────────────────────────────────────────────────────
FROM node:24-alpine

WORKDIR /app

# Install dependencies first so a source edit does not bust the layer cache.
COPY package*.json ./
RUN npm install --omit=dev

COPY . .

RUN mkdir -p uploads/midi uploads/soundfonts uploads/covers data

EXPOSE 5000
CMD ["node", "src/server.js"]
