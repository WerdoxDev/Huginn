# Changelog

## [0.22.0](https://github.com/WerdoxDev/Huginn/compare/voice@v0.21.0...voice@v0.22.0) (2026-12-04)


### Features

* **voice:** add signaling and transport telemetry ([2cf2e47](https://github.com/WerdoxDev/Huginn/commit/2cf2e474b602e6c5838397ccc073161f791972c2))

## [0.21.0](https://github.com/WerdoxDev/Huginn/compare/voice@v0.20.1...voice@v0.21.0) (2026-10-16)


### Features

* **voice:** add ice server fetch route ([8186bfa](https://github.com/WerdoxDev/Huginn/commit/8186bfad9691a1ecd380be17ecbfa09a8e44a43c))


### Bug Fixes

* **voice:** simplify ice servers endpoint ([51658cb](https://github.com/WerdoxDev/Huginn/commit/51658cbdf1264a9d3eb83983257591754d066dd4))

## [0.20.1](https://github.com/WerdoxDev/Huginn/compare/voice@v0.20.0...voice@v0.20.1) (2026-09-18)


### Bug Fixes

* **voice:** incorrect websocket path ([a0f9bdf](https://github.com/WerdoxDev/Huginn/commit/a0f9bdfa3a1c01b0ef33d6fab798cb7452ab9b4f))

## [0.20.0](https://github.com/WerdoxDev/Huginn/compare/voice@v0.19.1...voice@v0.20.0) (2026-08-02)


### Features

* rename @huginn/shared to @huginnjs/shared + fix @huginnjs/api dependencies for npm ([7c0cb4c](https://github.com/WerdoxDev/Huginn/commit/7c0cb4c04be00fd8dc3fc23907dfaf368461cd1c))

## [0.19.1](https://github.com/WerdoxDev/Huginn/compare/voice@v0.19.0...voice@v0.19.1) (2026-07-20)


### Bug Fixes

* **voice:** analytic name changes ([6103b4d](https://github.com/WerdoxDev/Huginn/commit/6103b4da5db826cde5f3f777ac5579c7973fe352))

## [0.19.0](https://github.com/WerdoxDev/Huginn/compare/voice@v0.18.1...voice@v0.19.0) (2026-07-17)


### Features

* **voice:** add limit to client sent messages ([96c2b21](https://github.com/WerdoxDev/Huginn/commit/96c2b2172aa6813c5260d912dd9d9229918c733b))

## [0.18.1](https://github.com/WerdoxDev/Huginn/compare/voice@v0.18.0...voice@v0.18.1) (2026-07-11)


### Bug Fixes

* **voice:** incorrect consumer closed message being sent ([327a7a5](https://github.com/WerdoxDev/Huginn/commit/327a7a5ca1ad83452bb279dfec28a9cc9098a33d))

## [0.18.0](https://github.com/WerdoxDev/Huginn/compare/voice@v0.17.1...voice@v0.18.0) (2026-07-02)


### Features

* **shared:** move emoji stuff to a new file ([169fe93](https://github.com/WerdoxDev/Huginn/commit/169fe93994e7ee03085642258313415a3ba9fe00))


### Bug Fixes

* **app:** revert emojis having id ([d85b6bd](https://github.com/WerdoxDev/Huginn/commit/d85b6bdf41a451e37be40ae38f10294353ea5ad0))

## [0.17.1](https://github.com/WerdoxDev/Huginn/compare/voice@v0.17.0...voice@v0.17.1) (2026-06-27)

### Bug Fixes

- **voice:** migrate to new logging ([7f791af](https://github.com/WerdoxDev/Huginn/commit/7f791af56ed18d7f2d51796f4b2278c25ff90d03))

## [0.17.0](https://github.com/WerdoxDev/Huginn/compare/voice@v0.16.1...voice@v0.17.0) (2026-06-05)

### Features

- **voice:** implement full OTel in voice websocket ([654f19e](https://github.com/WerdoxDev/Huginn/commit/654f19e0f526816de27ac3b812a523644d64ef41))

### Bug Fixes

- **voice:** use dotenv ([f61529f](https://github.com/WerdoxDev/Huginn/commit/f61529f4c2aae4c5ddfd8fa235ca5c31ee0de596))

## [0.16.1](https://github.com/WerdoxDev/Huginn/compare/voice@v0.16.0...voice@v0.16.1) (2026-05-31)

### Bug Fixes

- dep updates and fixes ([a9db204](https://github.com/WerdoxDev/Huginn/commit/a9db204afcb781675209a7724ca1acd8f797121e))

## [0.16.0](https://github.com/WerdoxDev/Huginn/compare/voice@v0.15.1...voice@v0.16.0) (2026-05-21)

### Features

- migrate prettier to oxfmt and full format ([#237](https://github.com/WerdoxDev/Huginn/issues/237)) ([62481be](https://github.com/WerdoxDev/Huginn/commit/62481beb58232bc373358338fa9bc19c889bddc8))

## [0.15.1](https://github.com/WerdoxDev/Huginn/compare/voice@v0.15.0...voice@v0.15.1) (2026-01-24)

### Bug Fixes

- **voice:** incorrect media codec parameters for h264 ([cf72108](https://github.com/WerdoxDev/Huginn/commit/cf72108c484038227a0829772668045dab4ae993))

## [0.15.0](https://github.com/WerdoxDev/Huginn/compare/voice@v0.14.0...voice@v0.15.0) (2025-12-24)

### Features

- **voice:** add restart ice message + separate messages for broadcast and targeted producers and consumers ([87a098c](https://github.com/WerdoxDev/Huginn/commit/87a098c07bb1f893381d512dd386cb225f9edee6))

## [0.14.0](https://github.com/WerdoxDev/Huginn/compare/voice@v0.13.1...voice@v0.14.0) (2025-12-21)

### Features

- **voice:** add resuming logic ([7aa8c27](https://github.com/WerdoxDev/Huginn/commit/7aa8c2749cb9e88b7bd5efd61265feb8a74c4c37))

## [0.13.1](https://github.com/WerdoxDev/Huginn/compare/voice@v0.13.0...voice@v0.13.1) (2025-12-13)

### Bug Fixes

- **voice:** only allow vp8 + rare bug fix ([ab3c52a](https://github.com/WerdoxDev/Huginn/commit/ab3c52aaeb014adb1643ec31c079c7f681fc5b03))

## [0.13.0](https://github.com/WerdoxDev/Huginn/compare/voice@v0.12.1...voice@v0.13.0) (2025-12-09)

### Features

- **voice:** add error handling for every message ([4540b47](https://github.com/WerdoxDev/Huginn/commit/4540b479cde59fbd0d16cbe286d2474db9a90a07))

## [0.12.1](https://github.com/WerdoxDev/Huginn/compare/voice@v0.12.0...voice@v0.12.1) (2025-11-22)

### Bug Fixes

- **voice:** call consumers should be sent on "identify" just like producers ([9f66e48](https://github.com/WerdoxDev/Huginn/commit/9f66e48b19b1f425a1ee7eed313d483cd87cb2d8))

## [0.12.0](https://github.com/WerdoxDev/Huginn/compare/voice@v0.11.0...voice@v0.12.0) (2025-11-18)

### Features

- **voice:** remove redundant messages that should be handles on client ([514a8b7](https://github.com/WerdoxDev/Huginn/commit/514a8b755dbb6f0d26690cf6bfb49d3fc7d59336))

## [0.11.0](https://github.com/WerdoxDev/Huginn/compare/voice@v0.10.3...voice@v0.11.0) (2025-11-05)

### Features

- a complete voice refactor that I don't want to split in smaller commits ([69c76bc](https://github.com/WerdoxDev/Huginn/commit/69c76bc831bfea4fd3a9429ab2c62287d21e82a8))
- **voice:** remove unnecessary http server for a websocket only server ([4146808](https://github.com/WerdoxDev/Huginn/commit/414680877d7ce4e60ce95926da040d76171c3f7e))

## [0.10.3](https://github.com/WerdoxDev/Huginn/compare/voice@v0.10.2...voice@v0.10.3) (2025-09-06)

### Bug Fixes

- **voice:** use new verifyToken ([ffde1f7](https://github.com/WerdoxDev/Huginn/commit/ffde1f742566d5ba7ea753c1f6acd060729f306e))

## [0.10.2](https://github.com/WerdoxDev/Huginn/compare/voice@v0.10.1...voice@v0.10.2) (2025-07-29)

### Bug Fixes

- **voice:** send producer kind when it's created ([c17b3c9](https://github.com/WerdoxDev/Huginn/commit/c17b3c98fcf7f538a508c625f30d101178c5d077))

## [0.10.1](https://github.com/WerdoxDev/Huginn/compare/voice@v0.10.0...voice@v0.10.1) (2025-07-23)

### Bug Fixes

- **voice:** producers of a closed connection should be sent to be closed for others ([a8526ff](https://github.com/WerdoxDev/Huginn/commit/a8526ff5dd385ad592f8ad94272ce6f87fa11a6b))

## [0.10.0](https://github.com/WerdoxDev/Huginn/compare/voice@v0.9.0...voice@v0.10.0) (2025-07-20)

### Features

- **voice:** add close consumer handling ([12ddb13](https://github.com/WerdoxDev/Huginn/commit/12ddb137baa58ae43464bb52f66ea16c87467964))

## [0.9.0](https://github.com/WerdoxDev/Huginn/compare/voice@v0.8.0...voice@v0.9.0) (2025-07-15)

### Features

- **voice:** add multiple hostname support ([f053bbd](https://github.com/WerdoxDev/Huginn/commit/f053bbd5b351762a87da3b6966d5b142b86044db))

## [0.8.0](https://github.com/WerdoxDev/Huginn/compare/voice@v0.7.0...voice@v0.8.0) (2025-07-04)

### Features

- **voice:** use new shared websocket implementation + bunch of renames ([fc89f9e](https://github.com/WerdoxDev/Huginn/commit/fc89f9e955984276d18a7243b726cd827b13b629))

## [0.7.0](https://github.com/WerdoxDev/Huginn/compare/voice@v0.6.0...voice@v0.7.0) (2025-06-09)

### Features

- **app:** add voice screenshare fps, resolution and audio indicators ([9baca3a](https://github.com/WerdoxDev/Huginn/commit/9baca3aeb336c50a7bce19297282bb40ab1e9e9b))

## [0.6.0](https://github.com/WerdoxDev/Huginn/compare/voice@v0.5.0...voice@v0.6.0) (2025-06-08)

### Features

- **app:** add specific application audio loopback ([0214b2c](https://github.com/WerdoxDev/Huginn/commit/0214b2ce69e5ecd53f94a08a65777167fdf813ef))

## [0.5.0](https://github.com/WerdoxDev/Huginn/compare/voice@v0.4.0...voice@v0.5.0) (2025-05-31)

### Features

- **voice:** add distinct producer & consumer types ([f32963d](https://github.com/WerdoxDev/Huginn/commit/f32963d843ea18908f197c4bc2afc9c4405d11a6))

## [0.4.0](https://github.com/WerdoxDev/Huginn/compare/voice@v0.3.0...voice@v0.4.0) (2025-05-18)

### Features

- **voice:** add producer closing ([7808791](https://github.com/WerdoxDev/Huginn/commit/780879159dea11a180b3187fc5db919a66053193))

## [0.3.0](https://github.com/WerdoxDev/Huginn/compare/voice@v0.2.0...voice@v0.3.0) (2025-05-12)

### Features

- **voice:** send the userid of the user who left ([0ad7650](https://github.com/WerdoxDev/Huginn/commit/0ad76504b7c1f1898480b0b83df575f2ed22b560))

## [0.2.0](https://github.com/WerdoxDev/Huginn/compare/voice@v0.1.0...voice@v0.2.0) (2025-04-30)

### Features

- **voice:** add ping and pong message handling ([ffbf007](https://github.com/WerdoxDev/Huginn/commit/ffbf0073e27b15fe4465566df4735df934f1a0d7))

## 0.1.0 (2025-04-04)

### Features

- **voice:** add all required events for a connection ([cec11c4](https://github.com/WerdoxDev/Huginn/commit/cec11c436725daca5ea13857171c0efe25279876))
- **voice:** add environment variables for all ip/port related stuff ([aaa183e](https://github.com/WerdoxDev/Huginn/commit/aaa183e4a60956a88a9dc5e288f53ebe659f6cc1))
- **voice:** add initial identifying procedure for websocket ([2f81076](https://github.com/WerdoxDev/Huginn/commit/2f81076055da43bcb3b5545a8b00b1170726a05d))
- **voice:** add send and recv transport creation ([0d42318](https://github.com/WerdoxDev/Huginn/commit/0d423188babb6eaa5d7151b994f2dcfea8e5b099))
- **voice:** make voice server use only one port ([65f7642](https://github.com/WerdoxDev/Huginn/commit/65f76420c62e38bf180a6c46dece6d013f643f03))

### Bug Fixes

- add voice server to release-please config ([75a750f](https://github.com/WerdoxDev/Huginn/commit/75a750fb9cfd952d1c2649245b00cb1b22d6f6a3))
