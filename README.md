# OwnPass web app

The web app of [OwnPass](https://github.com/ownpass), a self-hosted, zero-knowledge password manager. Items are encrypted on
your device before they reach the server. It is Lit and TypeScript, built with Vite, and it uses
[`@ownpass/design-system`](https://github.com/ownpass/design-system) for its components and
[`@ownpass/web-core`](https://github.com/ownpass/web-core) for the API client, the cryptography, the vault logic and the
screens it shares with the Chrome extension.

You do not need this repository to run OwnPass. The image `ghcr.io/ownpass/web-app` is published from here, and the
server setup is described in [INSTALL.md](https://github.com/ownpass/ownpass/blob/master/INSTALL.md).

The image serves the app and passes `/v1/` on to the API, at `api:8080`. If another container on a shared network is also
called `api`, set `API_UPSTREAM` to the host and port of yours, such as `API_UPSTREAM=ownpass-api:8080`.

## Develop

Everything runs in Docker. The app needs a server: start the API from `ownpass/api-server`, or use the compose files of the
deployment repository, which run both.

    docker compose up web        # http://localhost:5173

## Tests

    docker build --target dev -t ownpass-web .
    docker run --rm ownpass-web sh -c "npx vitest run && npx tsc --noEmit"

## Layout

- `src/ui`: the screens of the signed-in app (items, sharing, groups, devices, accounts, profile, import, types). They render into
  the light DOM, so the stylesheet of `web-core` applies.
- `src/main.ts`: the entry point.
- The login, unlock and password generator screens come from `@ownpass/web-core/ui`.

## Licence

See [LICENSE.md](LICENSE.md). It is an interim licence.
