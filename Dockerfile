FROM node:20-alpine
WORKDIR /app
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev
COPY backend/src ./src
COPY *.html *.js *.css *.json ./public/
COPY icons ./public/icons
RUN mkdir -p /app/data
ENV WEB_ROOT=/app/public
ENV DB_FILE=/app/data/db.json
EXPOSE 4000
CMD ["npm", "start"]
