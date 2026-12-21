FROM node:24-alpine AS dev
WORKDIR /app
# git fetches @ownpass/design-system, which is installed from a tag of its repository.
RUN apk add --no-cache git
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
EXPOSE 5173
CMD ["npx", "vite", "--host", "0.0.0.0"]

FROM dev AS build
RUN npm run build

FROM nginx:alpine AS prod
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
