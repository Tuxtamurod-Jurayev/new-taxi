FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev
COPY . .
RUN npm install && npm run build
EXPOSE 3001
CMD ["node", "dist/main.js"]
