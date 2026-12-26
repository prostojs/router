## [0.3.10](https://github.com/prostojs/router/compare/v0.3.9...v0.3.10) (2026-12-26)


### Bug Fixes

* a wildcard matches line breaks; getPath() leaves out a missing optional value ([846b310](https://github.com/prostojs/router/commit/846b31009cc94e31b233d91ea78b06342ea4c7c3))



## [0.3.9](https://github.com/prostojs/router/compare/v0.3.8...v0.3.9) (2026-12-24)


### Bug Fixes

* a param with a regex competes with other params in registration order ([e900978](https://github.com/prostojs/router/commit/e900978e5fbde8e18428ea1723d7fe8b6b9c3097))



## [0.3.8](https://github.com/prostojs/router/compare/v0.3.7...v0.3.8) (2026-12-21)


### Bug Fixes

* client-chosen method or path names never reach inherited members; optional separators; no polynomial time for several params in a segment ([a499dc3](https://github.com/prostojs/router/commit/a499dc323c3bff9f77b0c0f826d9336b8c8b18ed))



## [0.3.7](https://github.com/prostojs/router/compare/v0.3.6...v0.3.7) (2026-11-26)


### Bug Fixes

* silent silences all output; route keys honour case, optional marker and wildcard regex; consistent empty-value matching ([a727a69](https://github.com/prostojs/router/commit/a727a692b3ca52d886d4735a1984bcd148823fac))



## [0.3.6](https://github.com/prostojs/router/compare/v0.3.5...v0.3.6) (2026-10-10)



## [0.3.5](https://github.com/prostojs/router/compare/v0.3.4...v0.3.5) (2026-10-09)


### Performance Improvements

* sub-bucket parametric routes; fix: fresh params per lookup, per-call trailing slash ([ce1b8fe](https://github.com/prostojs/router/commit/ce1b8fe7fb3fcc7defb351f80cbb392447e3d1b7))



## [0.3.4](https://github.com/prostojs/router/compare/v0.3.3...v0.3.4) (2026-05-15)


### Bug Fixes

* dye consts leak fixed ([6d6d96b](https://github.com/prostojs/router/commit/6d6d96b60d8b07ab153ef16cf66741646f7bd748))



## [0.3.3](https://github.com/prostojs/router/compare/v0.3.2...v0.3.3) (2026-02-27)



## [0.3.2](https://github.com/prostojs/router/compare/v0.3.1...v0.3.2) (2026-02-24)



## [0.3.1](https://github.com/prostojs/router/compare/v0.3.0...v0.3.1) (2026-02-23)


### Performance Improvements

* optimizations ([41b9e92](https://github.com/prostojs/router/commit/41b9e920842a74528bf726540bfbd270dbea382e))



# [0.3.0](https://github.com/prostojs/router/compare/v0.2.1...v0.3.0) (2026-02-23)



## [0.2.1](https://github.com/prostojs/router/compare/v0.2.0...v0.2.1) (2023-07-30)

### Bug Fixes

- ignore trailing slash before optional params ([8492e9e](https://github.com/prostojs/router/commit/8492e9e93c3ca2342aee64aef25b753c853640eb))

# [0.2.0](https://github.com/prostojs/router/compare/v0.1.1...v0.2.0) (2023-07-29)

### Features

- add optional params support ([da3c2c3](https://github.com/prostojs/router/commit/da3c2c3152d41ef8556bdf01b684856b1d3427b5))

## [0.1.1](https://github.com/prostojs/router/compare/v0.1.0...v0.1.1) (2023-06-07)

### Features

- add optional ignoreTrailingSlash on lookup ([27077ff](https://github.com/prostojs/router/commit/27077ff041d88aa1facf83fbcca261fbbe100fa5))

# [0.1.0](https://github.com/prostojs/router/compare/v0.0.16...v0.1.0) (2023-05-15)

### Bug Fixes

- fix test ([d5ae378](https://github.com/prostojs/router/commit/d5ae3787aee3a4e62b267d0eb2b911692345e4e5))

### Features

- add more options for path handle ([323f6a7](https://github.com/prostojs/router/commit/323f6a70d7ecbff57baf07cca2dd6b641454eaf7))

## [0.0.16](https://github.com/prostojs/router/compare/v0.0.15...v0.0.16) (2022-11-23)

### Features

- add silent to options ([f6c20c3](https://github.com/prostojs/router/commit/f6c20c3af82a6e3b95b355199252dc782939213f))

## [0.0.15](https://github.com/prostojs/router/compare/v0.0.14...v0.0.15) (2022-11-23)

### Bug Fixes

- ignore cache for unknown methods cache ([01d02e4](https://github.com/prostojs/router/commit/01d02e4d9315c7dc2aa0b404abb522404c82f5e3))

## [0.0.14](https://github.com/prostojs/router/compare/v0.0.13...v0.0.14) (2022-10-31)

### Bug Fixes

- fix tree view and static+param routes ([5edf195](https://github.com/prostojs/router/commit/5edf195bcab77e731a5613fb6e75a757dee3adbc))

## [0.0.13](https://github.com/prostojs/router/compare/v0.0.12...v0.0.13) (2022-08-29)

### Bug Fixes

- fix empty path (root) ([b62300f](https://github.com/prostojs/router/commit/b62300fbbb5077d2c5b33b586948eabf3a9fa986))

## [0.0.12](https://github.com/prostojs/router/compare/v0.0.11...v0.0.12) (2022-06-22)

### Features

- **cache:** add refresh cache method ([b99485e](https://github.com/prostojs/router/commit/b99485ec74648f08e8d5a55bf67c3b79acbc9667))

## [0.0.11](https://github.com/prostojs/router/compare/v0.0.10...v0.0.11) (2022-05-12)

### Bug Fixes

- change prc replacer ([5e2029e](https://github.com/prostojs/router/commit/5e2029e0a8f803adfca582356c30b5b3fe5216ca))
- get rid of percent replacer ([33facfd](https://github.com/prostojs/router/commit/33facfdba574125c1bf77c6411eb39505dc759c1))

## [0.0.10](https://github.com/prostojs/router/compare/v0.0.9...v0.0.10) (2022-05-12)

### Bug Fixes

- fix double encoding routing ([a5e996e](https://github.com/prostojs/router/commit/a5e996e0d04410bf4d8520f8a8a6cb29cb5a42ea))

## [0.0.9](https://github.com/prostojs/router/compare/v0.0.8...v0.0.9) (2022-05-10)

### Bug Fixes

- avoid double decoding on route params ([e5e4694](https://github.com/prostojs/router/commit/e5e46940b0af2846a5d4464b243be7381fa4fe4d))
- fix decoding/encoding logic ([910c13b](https://github.com/prostojs/router/commit/910c13b037c753813dca04eac8007ef6ab983902))

## [0.0.8](https://github.com/prostojs/router/compare/v0.0.7...v0.0.8) (2021-11-20)

### Bug Fixes

- add export for decode and regex ([dd9b4cd](https://github.com/prostojs/router/commit/dd9b4cdfa69f16bfc3c9184d17f1661a52ab7921))

## [0.0.7](https://github.com/prostojs/router/compare/v0.0.6...v0.0.7) (2021-11-08)

## [0.0.6](https://github.com/prostojs/router/compare/v0.0.5...v0.0.6) (2021-11-04)

## [0.0.5](https://github.com/prostojs/router/compare/v0.0.4...v0.0.5) (2021-10-31)

## [0.0.4](https://github.com/prostojs/router/compare/v0.0.3...v0.0.4) (2021-10-24)

## [0.0.3](https://github.com/prostojs/router/compare/v0.0.2...v0.0.3) (2021-10-24)

### Bug Fixes

- **index.js:** proper file name ([872b2fc](https://github.com/prostojs/router/commit/872b2fc0fbce42780cd4a88862612a1b72e81ddd))

## [0.0.2](https://github.com/prostojs/router/compare/v0.0.1...v0.0.2) (2021-10-24)

## 0.0.1 (2021-10-24)

### Features

- **tree:** tree implemented ([6406b56](https://github.com/prostojs/router/commit/6406b563a34b0db6f02180d4d663d2cf6f863c01))
