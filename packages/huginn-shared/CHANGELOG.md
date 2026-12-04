# Changelog

## [0.51.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.50.1...shared@v0.51.0) (2026-12-04)


### Features

* **shared:** add analytics metric recording helpers ([3deb0d6](https://github.com/WerdoxDev/Huginn/commit/3deb0d60cc3047330d01c8e1102f520911573ad5))
* **shared:** add helpers for instance message links ([175bd1a](https://github.com/WerdoxDev/Huginn/commit/175bd1a57058104b737fc57990c40ab975159f3a))
* **shared:** define embed providers and resolve site player URLs ([7c4fd78](https://github.com/WerdoxDev/Huginn/commit/7c4fd78fcba88871e79c8cfb814ae875d512603c))
* **shared:** define rich metadata and X URLs for embeds ([9dcb909](https://github.com/WerdoxDev/Huginn/commit/9dcb909b96e14b62bd0c653769460768e5b2cd2a))
* **shared:** define the roaming Huginn click route ([5fb876b](https://github.com/WerdoxDev/Huginn/commit/5fb876b72025b4d09942e888d619207d2c6f246e))
* **shared:** export telemetry and metrics through PostHog ([c450791](https://github.com/WerdoxDev/Huginn/commit/c45079117f27da8f52bcc961408ab4c9bcf7526f))
* **shared:** support custom telemetry resource attributes ([7378f59](https://github.com/WerdoxDev/Huginn/commit/7378f59cfa56252474875632381c1f074273c15b))

## [0.50.1](https://github.com/WerdoxDev/Huginn/compare/shared@v0.50.0...shared@v0.50.1) (2026-11-24)


### Bug Fixes

* **shared:** add voice message summary ([41d4b01](https://github.com/WerdoxDev/Huginn/commit/41d4b01b42388d0ff60975f67da39c49c1512831))
* **shared:** better abstraction of analytics to reduce bundle size ([8aea3d9](https://github.com/WerdoxDev/Huginn/commit/8aea3d94d3583e74a48357c2156b7884d9eaaf80))

## [0.50.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.49.0...shared@v0.50.0) (2026-11-19)


### Features

* **shared:** add types and constants for stickers ([9fd8232](https://github.com/WerdoxDev/Huginn/commit/9fd8232c68d0e63af04572b705c158e7472e22b0))
* **shared:** bunch of new types and utilities for expressions ([18075c1](https://github.com/WerdoxDev/Huginn/commit/18075c17ec5a31199a31cb394ba380b82cef9fb9))

## [0.49.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.48.0...shared@v0.49.0) (2026-10-25)


### Features

* **shared:** search types + snowflake min & max from timestamp generation ([d7203d2](https://github.com/WerdoxDev/Huginn/commit/d7203d2ce2c54fedb8a45cf0c2ca3b025c5d3b35))

## [0.48.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.47.0...shared@v0.48.0) (2026-10-16)


### Features

* **auth:** switch device sessions to Snowflake IDs ([2f8eb72](https://github.com/WerdoxDev/Huginn/commit/2f8eb7297ee354480bd497293a1b008fc33d4c4b))
* **shared:** add transport error codes ([a0110a7](https://github.com/WerdoxDev/Huginn/commit/a0110a739a348c91b00cf2e2bf0ac25041e6af99))
* **shared:** define account sign-in method routes ([d13bcbd](https://github.com/WerdoxDev/Huginn/commit/d13bcbd78c8ebfd08185972e808954691bb10712))
* **shared:** define device session contracts ([7ce09fa](https://github.com/WerdoxDev/Huginn/commit/7ce09fad2d0f2a114424b51ae8db54d37b97444d))
* **shared:** new oauth related types ([48c43a2](https://github.com/WerdoxDev/Huginn/commit/48c43a2d968847f9719e121d9bb0b7a3867bd4ce))
* **shared:** new types for oauth handoff ([587de63](https://github.com/WerdoxDev/Huginn/commit/587de631e5a21e771e98a65d11494393805de49a))
* **shared:** new types for password resetting ([b5480cd](https://github.com/WerdoxDev/Huginn/commit/b5480cdc51c5c247a6ab8364d7d14165ecdc1e8f))


### Bug Fixes

* **shared:** increase password length requirement ([2519c22](https://github.com/WerdoxDev/Huginn/commit/2519c220aa69d6204cca682ff51441b677abbc0e))
* **shared:** reset default attributes when analytics is reset ([863c83e](https://github.com/WerdoxDev/Huginn/commit/863c83e83a377d0ca4202d830b88ecf8ce16849c))
* **shared:** tag browser request spans with user id ([f28d9e1](https://github.com/WerdoxDev/Huginn/commit/f28d9e15ed14e0389e6e78721fac074ae9045fd0))

## [0.47.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.46.0...shared@v0.47.0) (2026-10-08)


### Features

* **shared:** new routes and types ([01745c7](https://github.com/WerdoxDev/Huginn/commit/01745c71a8f96da1693b951afa211771f2eb2928))
* **shared:** new types, some web instrumentation fixes + new constants ([77b114d](https://github.com/WerdoxDev/Huginn/commit/77b114d554f64800c51a32d1b14de6b972229f81))


### Bug Fixes

* **app:** bunch of import fixes ([449a634](https://github.com/WerdoxDev/Huginn/commit/449a63469c9ccd51af1a87d4e5ac4d33cee5cde8))

## [0.46.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.45.0...shared@v0.46.0) (2026-09-16)


### Features

* **server:** add duration field for all supported media types ([1932f30](https://github.com/WerdoxDev/Huginn/commit/1932f3040d13bc108015a6522f5be74473b212ce))

## [0.45.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.44.0...shared@v0.45.0) (2026-08-24)


### Features

* **shared:** new constants, errors and route for cdn external proxy ([3d92754](https://github.com/WerdoxDev/Huginn/commit/3d9275489e2017658e2211ac296a1c942319d25f))

## [0.44.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.43.0...shared@v0.44.0) (2026-08-19)


### Features

* **shared:** new types for global channel background ([9d92cb6](https://github.com/WerdoxDev/Huginn/commit/9d92cb67aec686ff746fea071a00355231a0d1d6))

## [0.43.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.42.0...shared@v0.43.0) (2026-08-08)


### Features

* **shared:** chat background types ([f0baf20](https://github.com/WerdoxDev/Huginn/commit/f0baf20ed10dc5e16c848666c27f27c0ff425a0f))

## [0.42.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.41.0...shared@v0.42.0) (2026-08-02)


### Features

* rename @huginn/shared to @huginnjs/shared + fix @huginnjs/api dependencies for npm ([7c0cb4c](https://github.com/WerdoxDev/Huginn/commit/7c0cb4c04be00fd8dc3fc23907dfaf368461cd1c))


### Bug Fixes

* remove @std/encoding from api and shared ([87903a3](https://github.com/WerdoxDev/Huginn/commit/87903a33f86904f37192221b729db7d78bc1b0dd))
* **shared:** don't mask all text ([fee6002](https://github.com/WerdoxDev/Huginn/commit/fee600218822e367e913c39a54ec3c8c60424583))

## [0.41.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.40.0...shared@v0.41.0) (2026-07-05)


### Features

* **shared:** add theme types + oklch utilities ([13c84cb](https://github.com/WerdoxDev/Huginn/commit/13c84cbd9b03b98d528b4352b4e0332227e67f5b))

## [0.40.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.39.0...shared@v0.40.0) (2026-07-02)


### Features

* **backend-shared:** a failed but good attempt at using drizzle with better-drizzle ([43b0564](https://github.com/WerdoxDev/Huginn/commit/43b0564e79c80e4e489521cd7d11066a73d32d75))
* **backend-shared:** a failed but good attempt at using drizzle with better-drizzle ([e98ef3b](https://github.com/WerdoxDev/Huginn/commit/e98ef3bc0ba906f0a592601760885bb8c5f04125))
* **server:** better run method + bunch of test fixes / touchups ([b1f572a](https://github.com/WerdoxDev/Huginn/commit/b1f572a408c9ae75ef5519bb11caf46139d4c398))
* **shared:** add reaction specific types ([b4e1fd7](https://github.com/WerdoxDev/Huginn/commit/b4e1fd77cb7e3f2062900871a02a6fdda13968ae))
* **shared:** move emoji stuff to a new file ([169fe93](https://github.com/WerdoxDev/Huginn/commit/169fe93994e7ee03085642258313415a3ba9fe00))


### Bug Fixes

* **app:** revert emojis having id ([d85b6bd](https://github.com/WerdoxDev/Huginn/commit/d85b6bdf41a451e37be40ae38f10294353ea5ad0))
* **assets:** get emoji codepoint from shared pacakge ([0ab4a64](https://github.com/WerdoxDev/Huginn/commit/0ab4a644da9960bcace23cd71034e767184efa7e))
* **shared:** add console log to both analytic .log() ([db69d43](https://github.com/WerdoxDev/Huginn/commit/db69d43827c8c7d9af9d15069eb3df57b929d9e1))

## [0.39.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.38.0...shared@v0.39.0) (2026-06-27)

### Features

- **shared:** new pino intrumentation and posthog log/trace sending ([ae3bb0d](https://github.com/WerdoxDev/Huginn/commit/ae3bb0de2d80782d70e3f88cb6191234bee87652))

## [0.38.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.37.0...shared@v0.38.0) (2026-06-19)

### Features

- **shared:** add types for push notification token ([760c97e](https://github.com/WerdoxDev/Huginn/commit/760c97e7c8c86a7fbe5d304bbab77071ccf0b9d5))

## [0.37.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.36.0...shared@v0.37.0) (2026-06-10)

### Features

- **shared:** add helper functions for emoji processing ([8bb7015](https://github.com/WerdoxDev/Huginn/commit/8bb701500440058b4059e10e86d5ee91594a659a))
- **shared:** add log exporter for web-analytics ([5c9b0b6](https://github.com/WerdoxDev/Huginn/commit/5c9b0b605ecec67431e98788a037c076070de1b6))
- **shared:** implement getting traceparent in otel ([30a9287](https://github.com/WerdoxDev/Huginn/commit/30a92872e84c3f02f28b3715abd7f024dd5e1335))
- **shared:** type changes for emojis ([bd0d76f](https://github.com/WerdoxDev/Huginn/commit/bd0d76fd5de4dc5c0c66dfb7e6448bf4d6d6b8eb))

## [0.36.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.35.0...shared@v0.36.0) (2026-06-05)

### Features

- **shared:** add new analytics method to reset context ([94520e8](https://github.com/WerdoxDev/Huginn/commit/94520e873848705c3e439d23afa1ce70bb5ac15a))
- **shared:** add new recordSpanError function ([17cb912](https://github.com/WerdoxDev/Huginn/commit/17cb91290cee4efbdfaaea5a7903f1c698f1290d))
- **shared:** implement runtime and web opentelemetry ([26cf4ab](https://github.com/WerdoxDev/Huginn/commit/26cf4ab0d0b45394c53864cccc903b33282d4afe))

### Bug Fixes

- **backend-shared:** missing package ([1cec8af](https://github.com/WerdoxDev/Huginn/commit/1cec8af309c18453e0d40c7190e08fef159678f8))

## [0.35.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.34.1...shared@v0.35.0) (2026-05-31)

### Features

- migrate package manager to pnpm ([8188033](https://github.com/WerdoxDev/Huginn/commit/8188033434162474b72cf4e446100b2f654c6514))
- migrate package manager to pnpm ([36dd56b](https://github.com/WerdoxDev/Huginn/commit/36dd56b34d864e393992b7bd50130529ff314574))

## [0.34.1](https://github.com/WerdoxDev/Huginn/compare/shared@v0.34.0...shared@v0.34.1) (2026-05-27)

### Bug Fixes

- **app:** better mobile friends tab layout + non nullable active preset + 3 letter username ([c8a4ac0](https://github.com/WerdoxDev/Huginn/commit/c8a4ac08b09be916d171f289ff18af807d0fb6fa))

## [0.34.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.33.0...shared@v0.34.0) (2026-05-26)

### Features

- **shared:** add new changelog types ([174e98c](https://github.com/WerdoxDev/Huginn/commit/174e98cba042cad0e11086d41788194d8f949b68))

### Bug Fixes

- **app:** channel recipient and name bug fixes + vite 8 update ([bb8b04e](https://github.com/WerdoxDev/Huginn/commit/bb8b04e85d6571183e4b28dd7ce751a997fbefea))

## [0.33.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.32.0...shared@v0.33.0) (2026-05-21)

### Features

- migrate prettier to oxfmt and full format ([#237](https://github.com/WerdoxDev/Huginn/issues/237)) ([62481be](https://github.com/WerdoxDev/Huginn/commit/62481beb58232bc373358338fa9bc19c889bddc8))
- **shared:** add bannerColor to types ([762be07](https://github.com/WerdoxDev/Huginn/commit/762be076965c669e299dddc223430370c9746454))
- **shared:** add types for pinned channels ([35029fb](https://github.com/WerdoxDev/Huginn/commit/35029fb488d477f2c2d176babd0b0053a2c93804))
- **shared:** new types and constants for badges and profile ([c1313aa](https://github.com/WerdoxDev/Huginn/commit/c1313aa656ff0d9246d3c52fa5e3291cc7c868c7))
- **shared:** new types for banner image and bio ([280a02f](https://github.com/WerdoxDev/Huginn/commit/280a02fca0c451b0ed7b19b48cd5673fdac1d8ef))

## [0.32.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.31.1...shared@v0.32.0) (2026-01-04)

### Features

- **shared:** add event-emitter from api + add events to logger instead of manual ones ([6e9d486](https://github.com/WerdoxDev/Huginn/commit/6e9d48691d7e2381de38edbc6376461c16a4a1ec))

## [0.31.1](https://github.com/WerdoxDev/Huginn/compare/shared@v0.31.0...shared@v0.31.1) (2025-12-26)

### Bug Fixes

- **shared:** missing nonce for restart ice result ([2239ef2](https://github.com/WerdoxDev/Huginn/commit/2239ef29499977d85833daa00a894c3183f5eb2e))

## [0.31.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.30.0...shared@v0.31.0) (2025-12-21)

### Features

- **shared:** add resume types ([efa99e4](https://github.com/WerdoxDev/Huginn/commit/efa99e408271bcf563a9cdf5c1feffc68fb7e094))

## [0.30.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.29.0...shared@v0.30.0) (2025-12-09)

### Features

- **shared:** name changes for new voice error handlings ([c572644](https://github.com/WerdoxDev/Huginn/commit/c572644e6f091e15e505d9e8d4abac40c34f14fe))

## [0.29.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.28.0...shared@v0.29.0) (2025-11-05)

### Features

- a complete voice refactor that I don't want to split in smaller commits ([69c76bc](https://github.com/WerdoxDev/Huginn/commit/69c76bc831bfea4fd3a9429ab2c62287d21e82a8))

### Bug Fixes

- **shared:** change ' to " for an error ([3c44303](https://github.com/WerdoxDev/Huginn/commit/3c44303cec47b8c13fd79ef66380a18ac40d1059))

## [0.28.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.27.0...shared@v0.28.0) (2025-09-24)

### Features

- **shared:** convert logger to class + add cache storage class ([616d53c](https://github.com/WerdoxDev/Huginn/commit/616d53c44049b111d7faa0c156cd835f7bd2d88c))

## [0.27.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.26.0...shared@v0.27.0) (2025-09-14)

### Features

- **shared:** add activity types and cdn application icon routes ([1f76a43](https://github.com/WerdoxDev/Huginn/commit/1f76a43123ac1535c17ef1d4da8777af843874dc))
- **shared:** add api types for post KnownApplication + new constant and errors ([2000e28](https://github.com/WerdoxDev/Huginn/commit/2000e28d528a6f14328597469605f7087e2d0249))
- **shared:** add list of excluded logs for onLog event ([229c4d1](https://github.com/WerdoxDev/Huginn/commit/229c4d184f7a858e7f53b94c8515ddba5a1abee9))
- **shared:** add string similarity percentage util ([f8eb1c3](https://github.com/WerdoxDev/Huginn/commit/f8eb1c3089fe3171b6567aed2a4a4b945eeb2953))

### Bug Fixes

- **shared:** lastmessageid for group and dm should not be undefinable ([053a7d3](https://github.com/WerdoxDev/Huginn/commit/053a7d313b1d5d5c49417c16273f91f7943a59ad))

## [0.26.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.25.1...shared@v0.26.0) (2025-09-06)

### Features

- **app:** add scarlet theme + update old icons ([fb8ea1c](https://github.com/WerdoxDev/Huginn/commit/fb8ea1cee75db53a29d9ff451f107a08ce3369a2))
- **shared:** add types for known games route ([e77af2d](https://github.com/WerdoxDev/Huginn/commit/e77af2dc8f4d71ec92aefac5f5f3ee0a73304107))

### Bug Fixes

- **shared:** fix changeurlbase function not keeping search arams + new constant ([074c9f6](https://github.com/WerdoxDev/Huginn/commit/074c9f6ca234cc68ee0ec2900e2f746bb92b4dfd))

## [0.25.1](https://github.com/WerdoxDev/Huginn/compare/shared@v0.25.0...shared@v0.25.1) (2025-08-19)

### Bug Fixes

- **shared:** nonce should only be string ([515fe05](https://github.com/WerdoxDev/Huginn/commit/515fe0571439f8c1a56b1ff9bb828c7c3228e755))

## [0.25.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.24.0...shared@v0.25.0) (2025-07-24)

### Features

- **shared:** add string comparison utility ([2260d63](https://github.com/WerdoxDev/Huginn/commit/2260d6326df63d143c8d3ea5c1a477dbe208bc56))

## [0.24.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.23.1...shared@v0.24.0) (2025-07-20)

### Features

- **shared:** add close consumer types ([56b2f87](https://github.com/WerdoxDev/Huginn/commit/56b2f878fafb30645c20efa2bd71616fa057eb3e))
- **shared:** add log route + event handlers for logger ([69dc33d](https://github.com/WerdoxDev/Huginn/commit/69dc33da323a72875100ef0ac575dda2e64c28d5))

## [0.23.1](https://github.com/WerdoxDev/Huginn/compare/shared@v0.23.0...shared@v0.23.1) (2025-07-16)

### Bug Fixes

- **shared:** add voice token expire time to constants ([a44bcf3](https://github.com/WerdoxDev/Huginn/commit/a44bcf354c47ef252c86f469a3bd57bb7c5417a6))

## [0.23.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.22.0...shared@v0.23.0) (2025-07-04)

### Features

- **shared:** make gateway/voice types way more strong + new logger implementation with type checking ([c93e84b](https://github.com/WerdoxDev/Huginn/commit/c93e84bf675bd5ca15b1a7df03fe027d6b121365))

## [0.22.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.21.0...shared@v0.22.0) (2025-06-19)

### Features

- **shared:** add extensive custom logging function ([0e4a05d](https://github.com/WerdoxDev/Huginn/commit/0e4a05d03fd11ed38b52b00c80bbdc4a0b5c41be))

## [0.21.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.20.0...shared@v0.21.0) (2025-06-14)

### Features

- **shared:** move deep partial to shared & add local_producer_change type ([9848454](https://github.com/WerdoxDev/Huginn/commit/984845413812b6dc3527b85bcff27220332e9327))

## [0.20.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.19.0...shared@v0.20.0) (2025-06-09)

### Features

- **app:** add voice screenshare fps, resolution and audio indicators ([9baca3a](https://github.com/WerdoxDev/Huginn/commit/9baca3aeb336c50a7bce19297282bb40ab1e9e9b))

## [0.19.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.18.0...shared@v0.19.0) (2025-05-31)

### Features

- **shared:** add media kind ([abab18c](https://github.com/WerdoxDev/Huginn/commit/abab18c863bdfb4042ab9dc8209d27e282c50cc0))

## [0.18.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.17.1...shared@v0.18.0) (2025-05-16)

### Features

- **shared:** add local voice state change event ([ed30092](https://github.com/WerdoxDev/Huginn/commit/ed3009283881ef9f8ce947c0843b18f3c752d980))

## [0.17.1](https://github.com/WerdoxDev/Huginn/compare/shared@v0.17.0...shared@v0.17.1) (2025-05-12)

### Bug Fixes

- **shared:** a bit of name changes to make more sense ([3b21b4c](https://github.com/WerdoxDev/Huginn/commit/3b21b4cee876f3d008ad368dae9c2aee6b7896d1))

## [0.17.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.16.0...shared@v0.17.0) (2025-05-07)

### Features

- **shared:** add message editing api types ([c04b6d4](https://github.com/WerdoxDev/Huginn/commit/c04b6d4f09ac9c90c16fa2a5bc650269fe58c434))

## [0.16.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.15.0...shared@v0.16.0) (2025-04-30)

### Features

- **shared:** add ping and pong voice operation types ([1f6b9d1](https://github.com/WerdoxDev/Huginn/commit/1f6b9d1f85a2f09babb8e24a6ff0cd0d6a977b00))

## [0.15.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.14.0...shared@v0.15.0) (2025-04-26)

### Features

- **shared:** add remap util and disconnected event to voice ([d77e9e5](https://github.com/WerdoxDev/Huginn/commit/d77e9e58d9fb97781d7ebc3585f8864bc74a5a73))

## [0.14.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.13.0...shared@v0.14.0) (2025-04-14)

### Features

- **shared:** add call gateway types ([aea7fb9](https://github.com/WerdoxDev/Huginn/commit/aea7fb96c9dc82dad860dc32dd0766a4e785dc26))

## [0.13.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.12.0...shared@v0.13.0) (2025-04-04)

### Features

- **shared:** add all missing voice gateway types ([9965509](https://github.com/WerdoxDev/Huginn/commit/99655096b1c8925fcc34c8429724efdafc248046))
- **shared:** add api & gateway types for voice state updating ([090b790](https://github.com/WerdoxDev/Huginn/commit/090b79053fafab7591ce4c3867c775fac8a8a352))
- **shared:** add new voice operation types ([12ae0b7](https://github.com/WerdoxDev/Huginn/commit/12ae0b7eee83c0443095beb5385f17df4abeb399))
- **shared:** few type changes relating to voice ([fc3385c](https://github.com/WerdoxDev/Huginn/commit/fc3385c0a16669d0bb8a5e021d6a6c3b0b0bb231))

## [0.12.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.11.0...shared@v0.12.0) (2025-03-03)

### Features

- **shared:** do little name changes + new APIVideo type ([59b0a3c](https://github.com/WerdoxDev/Huginn/commit/59b0a3c64c9eda8c2aa3a0c94b406673f38d09da))

## [0.11.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.10.0...shared@v0.11.0) (2025-03-02)

### Features

- **shared:** add signal to xhr options ([0e081c6](https://github.com/WerdoxDev/Huginn/commit/0e081c63d3450c73a512880610bedd7588a1a457))

## [0.10.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.9.0...shared@v0.10.0) (2025-02-25)

### Features

- **shared:** add video related types ([ba6da2a](https://github.com/WerdoxDev/Huginn/commit/ba6da2a353dec7e2862b5c2d8eba977bb2232179))

## [0.9.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.8.0...shared@v0.9.0) (2025-02-23)

### Features

- **shared:** add changeUrlBase utility ([756b858](https://github.com/WerdoxDev/Huginn/commit/756b8583d05713062455b240605dc7c9f293dfa2))

## [0.8.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.7.1...shared@v0.8.0) (2025-02-19)

### Features

- **shared:** add new utility and increase access token expiree ([9587456](https://github.com/WerdoxDev/Huginn/commit/9587456ba062a01a1ea8d8625d706e05db4dd038))

### Bug Fixes

- **shared:** fix some name issues ([809070e](https://github.com/WerdoxDev/Huginn/commit/809070ec05347ccbd4d7883ab13908b53b3df987))

## [0.7.1](https://github.com/WerdoxDev/Huginn/compare/shared@v0.7.0...shared@v0.7.1) (2025-02-18)

### Bug Fixes

- **api:** add the browser checking function to utils ([45b6851](https://github.com/WerdoxDev/Huginn/commit/45b6851743e4ca6e2ae32a689b139f3d9af70bbe))

## [0.7.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.6.0...shared@v0.7.0) (2025-02-15)

### Features

- **shared:** add a new gateway close code ([c13e95d](https://github.com/WerdoxDev/Huginn/commit/c13e95d0021d94bd1a8b6c3567c53717e4560821))
- **shared:** add utility function for detecting an image from mime-type ([e5323d4](https://github.com/WerdoxDev/Huginn/commit/e5323d4cce126437189ce4a7b1064cb52eed31c9))
- **shared:** add xhr option types + small type fix ([7fcaafd](https://github.com/WerdoxDev/Huginn/commit/7fcaafd42e2318221765828b5caf494f1eeeb5be))

## [0.6.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.5.0...shared@v0.6.0) (2025-02-11)

### Features

- **shared:** add attachment related types and utils ([6740b38](https://github.com/WerdoxDev/Huginn/commit/6740b387b2f7de990fe9bd3f0a72dd1ff7ab99e5))

## [0.5.0](https://github.com/WerdoxDev/Huginn/compare/shared@v0.4.0...shared@v0.5.0) (2025-01-09)

### Features

- **shared:** add arrayEqual utility ([3a7860e](https://github.com/WerdoxDev/Huginn/commit/3a7860e8d6426a251f260f1608a7d4f010b4759a))

## [0.4.0](https://github.com/WerdoxDev/Huginn/compare/shared-v0.3.0...shared@v0.4.0) (2025-01-07)

### Features

- **app,server,shared:** remove timestamp from read state + message ack ws ([2e53347](https://github.com/WerdoxDev/Huginn/commit/2e53347aadde0f28a623b9c2fac94c6ede034efe))
- prepare packages for release-please ([03aecca](https://github.com/WerdoxDev/Huginn/commit/03aeccaf204a18a4b0f4764689623806f3d7b1fd))
- **server:** add lots of db optimization and better prisma arg handling ([c97c7e3](https://github.com/WerdoxDev/Huginn/commit/c97c7e3970fc8db980bf760852850d9c75928484))
- **server:** message generated embeds now process after the response ([94e2514](https://github.com/WerdoxDev/Huginn/commit/94e2514289d6e4a11595dd86d829b57eaa7844f6))
- **shared:** add embed api types ([4da9ed6](https://github.com/WerdoxDev/Huginn/commit/4da9ed60cf56a83952c69465ddef05d9fd55cb33))

### Bug Fixes

- action config change [#10](https://github.com/WerdoxDev/Huginn/issues/10) ([a01ed84](https://github.com/WerdoxDev/Huginn/commit/a01ed84645f931bd09fd2351df72c089547ddd9d))
- action config change [#2](https://github.com/WerdoxDev/Huginn/issues/2) ([bbe926e](https://github.com/WerdoxDev/Huginn/commit/bbe926e2b8a68a3a876f1b5422111c5ff0d3c93d))
- action config change [#4](https://github.com/WerdoxDev/Huginn/issues/4) ([b1e4101](https://github.com/WerdoxDev/Huginn/commit/b1e4101f5d89d4f3c8997152163e53b3a59cc072))
- **shared:** remove unused import ([6622d39](https://github.com/WerdoxDev/Huginn/commit/6622d39b4d64691c916f744645f212e91d39edb6))
