# Changelog

## [0.27.0](https://github.com/nativue/nativue/compare/core-v0.26.0...core-v0.27.0) (2026-12-09)


### Features

* clear() on a TextInput ref, and clearing from JS after send works when typed before ([#122](https://github.com/nativue/nativue/issues/122)) ([64b2aa9](https://github.com/nativue/nativue/commit/64b2aa98332669c215d3b2617313c4bfc48a50a1))
* **icons:** update lucide to 1.89.0, and update vue, vite and vue-tsc ([#120](https://github.com/nativue/nativue/issues/120)) ([8e31110](https://github.com/nativue/nativue/commit/8e31110ae7ddbedd56b030f9d2335b075e2995ab))

## [0.26.0](https://github.com/nativue/nativue/compare/core-v0.25.0...core-v0.26.0) (2026-12-07)


### Features

* **android:** run requests with OkHttp: any method, HTTP/2, pooled connections ([#116](https://github.com/nativue/nativue/issues/116)) ([ef2ca2b](https://github.com/nativue/nativue/commit/ef2ca2b5ab5f53ddee270c25ad5372246b72082e))
* **ios:** swipe back on screens without a header, and gestureEnabled ([#114](https://github.com/nativue/nativue/issues/114)) ([a05ba48](https://github.com/nativue/nativue/commit/a05ba4869266692fddc32c49ffb2fcd2254763dc))
* stream fetch response bodies through response.body ([#115](https://github.com/nativue/nativue/issues/115)) ([f38a392](https://github.com/nativue/nativue/commit/f38a39299283de8ca43ac9b84b7f95fc8b12fa97))
* **svg:** bundled fonts in text, through core's BundledFonts ([#112](https://github.com/nativue/nativue/issues/112)) ([269a86d](https://github.com/nativue/nativue/commit/269a86def7db1ceb278cf2570621b80ee491959e))

## [0.25.0](https://github.com/nativue/nativue/compare/core-v0.24.0...core-v0.25.0) (2026-12-05)


### Features

* autoCapitalize, autoCorrect, autoComplete and returnKeyType on TextInput, and focus() from its ref ([#107](https://github.com/nativue/nativue/issues/107)) ([f39571d](https://github.com/nativue/nativue/commit/f39571dd67e0f35658f71309397ca93839d804bc))
* edges on SafeAreaView, and useSafeAreaInsets() ([#111](https://github.com/nativue/nativue/issues/111)) ([1dc5db8](https://github.com/nativue/nativue/commit/1dc5db8db39bbdf1b3c15e0593595bd44ab9d006))
* fontFamily for bundled fonts and fontVariant tabular-nums, font-* and tabular-nums in tailwind ([#110](https://github.com/nativue/nativue/issues/110)) ([68d0af2](https://github.com/nativue/nativue/commit/68d0af20aad53298724f9c9ec0dfb27db64c9c89))
* placeholderTextColor on TextInput, placeholder: variant in tailwind ([#105](https://github.com/nativue/nativue/issues/105)) ([fd8911d](https://github.com/nativue/nativue/commit/fd8911df6abe1f15c79cc523ee265b87f4908631))

## [0.24.0](https://github.com/nativue/nativue/compare/core-v0.23.1...core-v0.24.0) (2026-12-04)


### Features

* @nativue/symbols, sf symbols on ios and material symbols on android ([#98](https://github.com/nativue/nativue/issues/98)) ([4fa7771](https://github.com/nativue/nativue/commit/4fa7771be153a53db1ed4490593531d533da7fa1))
* add commands to inspect and drive the running app ([#96](https://github.com/nativue/nativue/issues/96)) ([2ec62d3](https://github.com/nativue/nativue/commit/2ec62d3bf5e5743725f112774e68827aadc65fbe))

## [0.23.1](https://github.com/nativue/nativue/compare/core-v0.23.0...core-v0.23.1) (2026-12-02)


### Bug Fixes

* **android:** decimal-pad takes a comma and keeps its flags with secureTextEntry ([#93](https://github.com/nativue/nativue/issues/93)) ([c2a66d5](https://github.com/nativue/nativue/commit/c2a66d577b333879e2d68881351d4eb8b534d960))
* **android:** secure TextInput keeps its font weight ([#94](https://github.com/nativue/nativue/issues/94)) ([77ba874](https://github.com/nativue/nativue/commit/77ba8745de6684a8ad232d6939f8d3cbeaf24630))
* release builds bundle the app for production themselves ([#87](https://github.com/nativue/nativue/issues/87)) ([a70afe0](https://github.com/nativue/nativue/commit/a70afe0ba483940e8c507cae0f3fcd8e6ec292a1))


### Performance Improvements

* decode images at the size they're shown ([#90](https://github.com/nativue/nativue/issues/90)) ([1e53b1b](https://github.com/nativue/nativue/commit/1e53b1b87b7bf563aba98a57813174a83ba630ab))

## [0.23.0](https://github.com/nativue/nativue/compare/core-v0.22.0...core-v0.23.0) (2026-11-28)


### Features

* autolink follows peer dependencies, @nativue/svg becomes a peer of @nativue/icons ([#85](https://github.com/nativue/nativue/issues/85)) ([8326ca5](https://github.com/nativue/nativue/commit/8326ca5d275f2a6de8d3cff68f01c0bab8284375))
