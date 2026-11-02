FROM node:22-alpine AS dependencies
WORKDIR /app
COPY backend/package.json backend/package-lock.json ./
RUN apk add --no-cache python3 make g++
RUN npm ci --omit=dev

FROM node:22-alpine
WORKDIR /app
COPY backend/package.json ./package.json
COPY --from=dependencies /app/node_modules ./node_modules
COPY backend/src ./src
COPY *.html *.js *.css *.json ./public/
COPY icons ./public/icons
RUN mkdir -p /app/data
ENV WEB_ROOT=/app/public
ENV LEGACY_DB_FILE=/app/data/db.json
ENV DATABASE_FILE=/app/data/otarafiles.sqlite
EXPOSE 4000
CMD ["npm", "start"]
