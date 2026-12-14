# syntax=docker/dockerfile:1
#
# Cashier (Next.js), on port 3000.
#
# NEXT_PUBLIC_* are baked into the build, so they're build arguments: in
# Coolify, add them as environment variables marked "Build Variable".
# NEXT_PUBLIC_CASHIER_USER_ID is required.
# Its /api/print route prints through CUPS (lp -d POS-80) on the machine
# itself, so receipts only print where that printer is attached.

FROM node:24-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:24-bookworm-slim AS build
WORKDIR /app
ARG NEXT_PUBLIC_CASHIER_USER_ID
ARG NEXT_PUBLIC_USE_MOCK
ENV NEXT_PUBLIC_CASHIER_USER_ID=$NEXT_PUBLIC_CASHIER_USER_ID \
    NEXT_PUBLIC_USE_MOCK=$NEXT_PUBLIC_USE_MOCK \
    NEXT_OUTPUT=standalone \
    NEXT_TELEMETRY_DISABLED=1
RUN test -n "$NEXT_PUBLIC_CASHIER_USER_ID" || { echo "Set the build variable NEXT_PUBLIC_CASHIER_USER_ID"; exit 1; }
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/').then(()=>process.exit(0)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
