FROM node:18-alpine
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install
COPY src ./src
ENV UPLOAD_DIR=/app/data/uploads
RUN mkdir -p /app/data/uploads
EXPOSE 8000
CMD ["node", "src/app.js"]
