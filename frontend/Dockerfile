FROM node:22-alpine

WORKDIR /app

COPY package*.json ./
# No hay package-lock.json en frontend/ todavia: con npm ci fallaria. Cuando se
# genere y se suba el lockfile, volver a "npm ci" para builds reproducibles.
RUN npm install

COPY . .

EXPOSE 5173
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0"]
