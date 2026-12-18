FROM node:24-alpine
WORKDIR /app
COPY index.html style.css app.js ./
COPY backend/node-server.mjs backend/worker.mjs backend/stage.mjs backend/backup.mjs ./backend/
COPY backend/migrations/ ./backend/migrations/
RUN node backend/stage.mjs && mkdir -p /app/data && chown -R node:node /app/data
USER node
ENV PORT=8080 DATA_DIR=/app/data
EXPOSE 8080
CMD ["node","backend/node-server.mjs"]
