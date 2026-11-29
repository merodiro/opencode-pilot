# Changelog

## [0.1.4](https://github.com/merodiro/opencode-pilot/compare/opencode-pilot-v0.1.3...opencode-pilot-v0.1.4) (2026-11-29)


### Features

* keep routes on one model to preserve the prompt cache ([594e2c1](https://github.com/merodiro/opencode-pilot/commit/594e2c1e9fc3c23cb3090069e454b90bbd2ac9f8))

## [0.1.3](https://github.com/merodiro/opencode-pilot/compare/opencode-pilot-v0.1.2...opencode-pilot-v0.1.3) (2026-11-28)


### Features

* add Jev 1.14 classifier fallback and escalate off the failing route ([f6c291e](https://github.com/merodiro/opencode-pilot/commit/f6c291e32f68eb8de41aee402c010dd83460336b))
* remove the jev-sub virtual model ([186b8cc](https://github.com/merodiro/opencode-pilot/commit/186b8cce1a26ddc311570136ed97d70996b8e9b4))
* route subagents through a per-profile tier ([93c5a20](https://github.com/merodiro/opencode-pilot/commit/93c5a20ca7b029301ca77d0f8a52e99e42a5df4e))


### Bug Fixes

* scope subagent model failure escalation to the current turn ([1938c60](https://github.com/merodiro/opencode-pilot/commit/1938c60778d80ffe981a0f800b7acf51ec33624f))

## [0.1.2](https://github.com/merodiro/opencode-pilot/compare/opencode-pilot-v0.1.1...opencode-pilot-v0.1.2) (2026-11-27)


### Bug Fixes

* declare UI type dependencies for clean-room typecheck ([e8cb828](https://github.com/merodiro/opencode-pilot/commit/e8cb828e02c6918cab2425654a37bceb828d1acc))
* run vp pack in publish job and gate every push on typecheck plus build ([2d0615d](https://github.com/merodiro/opencode-pilot/commit/2d0615d821a1c586fe17f01e008633e31bc4545a))

## [0.1.1](https://github.com/merodiro/opencode-pilot/compare/opencode-pilot-v0.1.0...opencode-pilot-v0.1.1) (2026-11-27)


### ⚠ BREAKING CHANGES

* publish as @merodiro/opencode-pilot with OIDC trusted publishing

### Features

* publish as @merodiro/opencode-pilot with OIDC trusted publishing ([72659e8](https://github.com/merodiro/opencode-pilot/commit/72659e87686a87272cb06d35c5a319cb82ed9b51))


### Bug Fixes

* build GUI bundle with vp pack via mise ([acf7ec9](https://github.com/merodiro/opencode-pilot/commit/acf7ec9be5872f0e85d5632b0c8df8d3d5fb00f4))
* drop explicit provenance flag, OIDC generates it automatically ([f0a0d16](https://github.com/merodiro/opencode-pilot/commit/f0a0d1643dfd6e39bf44a380ea140d36fa2e5de7))
* drop stale root gui bundle, exports use dist build ([aa478ad](https://github.com/merodiro/opencode-pilot/commit/aa478adf9baf9c335830a479b681b6f240b87ef5))


### Miscellaneous Chores

* release 0.1.1 ([8f815e5](https://github.com/merodiro/opencode-pilot/commit/8f815e54853d4349c1086df3bc574856b6e94012))

## [0.2.0](https://github.com/merodiro/opencode-pilot/compare/opencode-pilot-v0.1.0...opencode-pilot-v0.2.0) (2026-11-27)


### ⚠ BREAKING CHANGES

* publish as @merodiro/opencode-pilot with OIDC trusted publishing

### Features

* publish as @merodiro/opencode-pilot with OIDC trusted publishing ([72659e8](https://github.com/merodiro/opencode-pilot/commit/72659e87686a87272cb06d35c5a319cb82ed9b51))


### Bug Fixes

* drop explicit provenance flag, OIDC generates it automatically ([f0a0d16](https://github.com/merodiro/opencode-pilot/commit/f0a0d1643dfd6e39bf44a380ea140d36fa2e5de7))
* drop stale root gui bundle, exports use dist build ([aa478ad](https://github.com/merodiro/opencode-pilot/commit/aa478adf9baf9c335830a479b681b6f240b87ef5))
