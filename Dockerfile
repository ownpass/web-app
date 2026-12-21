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
# The image of nginx fills in the variables of this template when it starts. Where the API is: change it when "api" is
# also the name of another container on a network that this one shares.
ENV API_UPSTREAM=api:8080
COPY nginx.conf.template /etc/nginx/templates/default.conf.template
