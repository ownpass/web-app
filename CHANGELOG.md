# Changelog

All notable changes to the OwnPass web app are listed here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.5.0] - 2026-12-27

### Added

- Folders, also inside each other. Put your own and shared items in them, and only you see where.
- Export keeps folders, and import makes them: from OwnPass files, LastPass folders and Proton Pass vaults.
- You can turn website icons off for your account, on the page with your details.

### Security

- Releases carry a signed build attestation, so you can check that a download was built from this code.
- The web app sends a strict Content Security Policy and other security headers.
- Changing the e-mail address and turning on two-factor authentication ask for your password. This needs the matching
  server release.

### Fixed

- A long field, such as an SSH key, no longer has large empty spaces around it.

## [0.4.0] - 2026-12-24

### Added

- The profile page shows which version of the web app you are using.

### Fixed

- A very long item name no longer breaks the list of items.

## [0.3.1] - 2026-12-23

### Changed

- The master password, recovery key and vault key pages explain what each one is for and what changing it does.

## [0.3.0] - 2026-12-23

### Changed

- A login starts with the website, then the username and the password.
- Imports make a separate Authenticator item for a one-time code.
- The three-dot menu buttons are smaller and have no border.

### Removed

- The one-time code field of a login. A code saved there before stays, masked, but cannot be edited.

### Fixed

- The items in the three-dot menus have their spacing again.
- Typing "/" in a field, as in a web address, no longer opens the command palette.

## [0.2.0] - 2026-12-22

### Added

- Emergency access and website icons.

### Changed

- Page titles have space above them.

## [0.1.2] - 2026-12-22

### Fixed

- Showing a hidden field in the vault.

## [0.1.1] - 2026-12-21

### Added

- The address of the API can be set on the image with `API_UPSTREAM`.

## [0.1.0] - 2026-12-21

### Changed

- The Angular app is replaced with a new web app.

[Unreleased]: https://github.com/ownpass/web-app/compare/v0.5.0...HEAD
[0.5.0]: https://github.com/ownpass/web-app/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/ownpass/web-app/compare/v0.3.1...v0.4.0
[0.3.1]: https://github.com/ownpass/web-app/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/ownpass/web-app/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/ownpass/web-app/compare/v0.1.2...v0.2.0
[0.1.2]: https://github.com/ownpass/web-app/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/ownpass/web-app/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/ownpass/web-app/releases/tag/v0.1.0
