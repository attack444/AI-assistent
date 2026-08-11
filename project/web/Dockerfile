# AI Helper — Next.js control panel
FROM node:20-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install

FROM node:20-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
ENV API_INTERNAL_URL=http://app:8502
# basePath is baked into the client bundle at build time — must be set here,
# not just as a runtime env var on the "runner" stage. Default "/console"
# lets this panel share a domain (neobrain.site) with another app already
# mounted at "/". Override with --build-arg BASE_PATH= (empty) for a
# root-mounted deployment (e.g. plain IP-only access, local dev).
ARG BASE_PATH=/console
ENV NEXT_PUBLIC_BASE_PATH=${BASE_PATH}
RUN npm run build

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
ENV API_INTERNAL_URL=http://app:8502

COPY --from=builder /app/public ./public
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static

EXPOSE 3000
CMD ["node", "server.js"]
