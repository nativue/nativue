# Changelog

## [0.29.0](https://github.com/nativue/nativue/compare/core-v0.28.0...core-v0.29.0) (2026-12-21)


### ⚠ BREAKING CHANGES

* usePathname() returns a ref (templates unwrap it; in script, read .value). A query key repeated (?tag=a&tag=b) is now an array, where the last value used to win. useLocalSearchParams() is now useParams(); the old name still works, with a warning in development.

### Features

* @nativue/audio, sound playback, microphone recording and the audio mode ([#149](https://github.com/nativue/nativue/issues/149)) ([f8c6d48](https://github.com/nativue/nativue/commit/f8c6d4883f560517be1d1d53e407d305d0276f35))
* @nativue/symbols, sf symbols on ios and material symbols on android ([#98](https://github.com/nativue/nativue/issues/98)) ([4fa7771](https://github.com/nativue/nativue/commit/4fa7771be153a53db1ed4490593531d533da7fa1))
* @nativue/video, video playback with the system's controls, fullscreen and picture in picture ([#148](https://github.com/nativue/nativue/issues/148)) ([70ac8f5](https://github.com/nativue/nativue/commit/70ac8f5b511b8803db6bdc52306a0250479a726e))
* &lt;Drawer&gt; navigator, its panel customizable whole, nested drawers by id ([#129](https://github.com/nativue/nativue/issues/129)) ([d81e5ec](https://github.com/nativue/nativue/commit/d81e5ec97775dadee4fad5005153a3b10243cdea))
* &lt;TopTabs&gt;, tabs across the top over pages swiped side by side ([#144](https://github.com/nativue/nativue/issues/144)) ([312c49b](https://github.com/nativue/nativue/commit/312c49bba714afcdec93bc79924748185ec987c8))
* a JavaScript debugger, Chrome DevTools attached to Hermes on iOS and Android ([#151](https://github.com/nativue/nativue/issues/151)) ([85a30bb](https://github.com/nativue/nativue/commit/85a30bbd76749f2df4df780f1c3437fcdefdb673))
* add commands to inspect and drive the running app ([#96](https://github.com/nativue/nativue/issues/96)) ([2ec62d3](https://github.com/nativue/nativue/commit/2ec62d3bf5e5743725f112774e68827aadc65fbe))
* Alert.alert, the system's alert ([#132](https://github.com/nativue/nativue/issues/132)) ([bbd6de9](https://github.com/nativue/nativue/commit/bbd6de9351a7b66a8606b356b9ca6f7f53de919a))
* **android:** run requests with OkHttp: any method, HTTP/2, pooled connections ([#116](https://github.com/nativue/nativue/issues/116)) ([ef2ca2b](https://github.com/nativue/nativue/commit/ef2ca2b5ab5f53ddee270c25ad5372246b72082e))
* autoCapitalize, autoCorrect, autoComplete and returnKeyType on TextInput, and focus() from its ref ([#107](https://github.com/nativue/nativue/issues/107)) ([f39571d](https://github.com/nativue/nativue/commit/f39571dd67e0f35658f71309397ca93839d804bc))
* autolink follows peer dependencies, @nativue/svg becomes a peer of @nativue/icons ([#85](https://github.com/nativue/nativue/issues/85)) ([8326ca5](https://github.com/nativue/nativue/commit/8326ca5d275f2a6de8d3cff68f01c0bab8284375))
* clear() on a TextInput ref, and clearing from JS after send works when typed before ([#122](https://github.com/nativue/nativue/issues/122)) ([64b2aa9](https://github.com/nativue/nativue/commit/64b2aa98332669c215d3b2617313c4bfc48a50a1))
* **cli:** i and a in the dev server build and open the app, and a clearer header ([#147](https://github.com/nativue/nativue/issues/147)) ([21bdcd3](https://github.com/nativue/nativue/commit/21bdcd36a5a7fa87f3a43de6fff506e3be042a94))
* **cli:** j in the dev server opens DevTools on the connected apps ([#156](https://github.com/nativue/nativue/issues/156)) ([746fe3e](https://github.com/nativue/nativue/commit/746fe3e3ee7a23fe3d105f937bb56a745e0bc7d1))
* **cli:** point error stacks in DevTools at the source files ([#158](https://github.com/nativue/nativue/issues/158)) ([2ba68cc](https://github.com/nativue/nativue/commit/2ba68cc68a15eb5e93e5debe2f8014c1ec72d711))
* custom header through the header screen option or &lt;Stack&gt;' header slot ([#125](https://github.com/nativue/nativue/issues/125)) ([d93a28e](https://github.com/nativue/nativue/commit/d93a28efc7b46ce5cd66405c6cf72c7616f57d3c))
* custom tab bar through &lt;Tabs&gt;' tabBar slot or prop ([#123](https://github.com/nativue/nativue/issues/123)) ([753b153](https://github.com/nativue/nativue/commit/753b1531796cb6b446672929e71701f4b239ab11))
* edges on SafeAreaView, and useSafeAreaInsets() ([#111](https://github.com/nativue/nativue/issues/111)) ([1dc5db8](https://github.com/nativue/nativue/commit/1dc5db8db39bbdf1b3c15e0593595bd44ab9d006))
* fontFamily for bundled fonts and fontVariant tabular-nums, font-* and tabular-nums in tailwind ([#110](https://github.com/nativue/nativue/issues/110)) ([68d0af2](https://github.com/nativue/nativue/commit/68d0af20aad53298724f9c9ec0dfb27db64c9c89))
* headerSearchBar, a search bar in the native header ([#139](https://github.com/nativue/nativue/issues/139)) ([15195a3](https://github.com/nativue/nativue/commit/15195a30490e9d6be292e365de4b1b6ec48c1ab6))
* **icons:** update lucide to 1.89.0, and update vue, vite and vue-tsc ([#120](https://github.com/nativue/nativue/issues/120)) ([8e31110](https://github.com/nativue/nativue/commit/8e31110ae7ddbedd56b030f9d2335b075e2995ab))
* **ios:** swipe back on screens without a header, and gestureEnabled ([#114](https://github.com/nativue/nativue/issues/114)) ([a05ba48](https://github.com/nativue/nativue/commit/a05ba4869266692fddc32c49ffb2fcd2254763dc))
* placeholderTextColor on TextInput, placeholder: variant in tailwind ([#105](https://github.com/nativue/nativue/issues/105)) ([fd8911d](https://github.com/nativue/nativue/commit/fd8911df6abe1f15c79cc523ee265b87f4908631))
* scrollTo and scrollToEnd on ScrollView, and scrollToIndex on FlatList ([#145](https://github.com/nativue/nativue/issues/145)) ([5d05be3](https://github.com/nativue/nativue/commit/5d05be3ce03d05644c7d430e786e12bea2da404b))
* SectionList, a FlatList grouped in sections with sticky headers ([#157](https://github.com/nativue/nativue/issues/157)) ([ddf6596](https://github.com/nativue/nativue/commit/ddf65968cbe625612ae5ed4b0dcb99781b0bbf9b))
* sheetDetents, a formSheet's heights to stop at and drag between ([#136](https://github.com/nativue/nativue/issues/136)) ([84003ec](https://github.com/nativue/nativue/commit/84003ec6bd956bcddb5c0f6158c69432680ff038))
* stream fetch response bodies through response.body ([#115](https://github.com/nativue/nativue/issues/115)) ([f38a392](https://github.com/nativue/nativue/commit/f38a39299283de8ca43ac9b84b7f95fc8b12fa97))
* **svg:** bundled fonts in text, through core's BundledFonts ([#112](https://github.com/nativue/nativue/issues/112)) ([269a86d](https://github.com/nativue/nativue/commit/269a86def7db1ceb278cf2570621b80ee491959e))
* the animation screen option, how a screen comes in and goes out ([#141](https://github.com/nativue/nativue/issues/141)) ([3b1325d](https://github.com/nativue/nativue/commit/3b1325d61d82897e87b064bd632ed511f6e1edd3))
* typed routes, hrefs as objects, and Link to external URLs ([#143](https://github.com/nativue/nativue/issues/143)) ([6c0a110](https://github.com/nativue/nativue/commit/6c0a1102761534d3f20a92f73749149e5eb14e82))
* useParams and router.setParams, a reactive usePathname, useSegments ([#142](https://github.com/nativue/nativue/issues/142)) ([2caa170](https://github.com/nativue/nativue/commit/2caa1701c4092c6212d814508008d961725af970))
* usePreventRemove, to ask before leaving a screen with unsaved changes ([#133](https://github.com/nativue/nativue/issues/133)) ([1f721c2](https://github.com/nativue/nativue/commit/1f721c20376167594583e06995589189431b607a))


### Bug Fixes

* **android:** decimal-pad takes a comma and keeps its flags with secureTextEntry ([#93](https://github.com/nativue/nativue/issues/93)) ([c2a66d5](https://github.com/nativue/nativue/commit/c2a66d577b333879e2d68881351d4eb8b534d960))
* **android:** draw the header's built-in icons with Material Symbols ([#140](https://github.com/nativue/nativue/issues/140)) ([d526304](https://github.com/nativue/nativue/commit/d526304f9e9cd5e53446cead3323d9a89839618b))
* **android:** secure TextInput keeps its font weight ([#94](https://github.com/nativue/nativue/issues/94)) ([77ba874](https://github.com/nativue/nativue/commit/77ba8745de6684a8ad232d6939f8d3cbeaf24630))
* build without warnings on iOS and Android ([#146](https://github.com/nativue/nativue/issues/146)) ([c09088e](https://github.com/nativue/nativue/commit/c09088e7a7477f1d9418a889537d15ef59c74284))
* clear() empties a TextInput's model right away, and a value set in the same tick wins ([#127](https://github.com/nativue/nativue/issues/127)) ([e1c3232](https://github.com/nativue/nativue/commit/e1c3232764cef925215456078bb05aa80e74fe13))
* **cli:** ctrl+c stops the dev server without npm reporting a failure ([#153](https://github.com/nativue/nativue/issues/153)) ([02bb471](https://github.com/nativue/nativue/commit/02bb4716d74849542027d7da481156f960101f02))
* **ios:** build without the capture warnings scrollTo brought ([#150](https://github.com/nativue/nativue/issues/150)) ([632ac25](https://github.com/nativue/nativue/commit/632ac254a0a0b5efcc27734e84386016afa8c084))
* **ios:** close a modal with an alert over it, the alert first ([#134](https://github.com/nativue/nativue/issues/134)) ([575908d](https://github.com/nativue/nativue/commit/575908d8a2543ab64d1192ef512839a6a12e50d1))
* keep a static style on &lt;StatusBar&gt; as its style, not parsed CSS ([#126](https://github.com/nativue/nativue/issues/126)) ([b9f3c33](https://github.com/nativue/nativue/commit/b9f3c3359fb04857ac7354223d65468b5663d1ff))
* open the deep link that launches the app, also across the dev server's reload ([#137](https://github.com/nativue/nativue/issues/137)) ([22fbf88](https://github.com/nativue/nativue/commit/22fbf88827cbf1e449c2f73c81a3a9a69ad152d3))
* release builds bundle the app for production themselves ([#87](https://github.com/nativue/nativue/issues/87)) ([a70afe0](https://github.com/nativue/nativue/commit/a70afe0ba483940e8c507cae0f3fcd8e6ec292a1))
* show unhandled promise rejections on the error screen ([#135](https://github.com/nativue/nativue/issues/135)) ([c354ebf](https://github.com/nativue/nativue/commit/c354ebfc4e74136ff507fd7437a1a5a3e025b848))


### Performance Improvements

* decode images at the size they're shown ([#90](https://github.com/nativue/nativue/issues/90)) ([1e53b1b](https://github.com/nativue/nativue/commit/1e53b1b87b7bf563aba98a57813174a83ba630ab))

## [0.28.0](https://github.com/nativue/nativue/compare/core-v0.27.0...core-v0.28.0) (2026-12-11)


### ⚠ BREAKING CHANGES

* usePathname() returns a ref (templates unwrap it; in script, read .value). A query key repeated (?tag=a&tag=b) is now an array, where the last value used to win. useLocalSearchParams() is now useParams(); the old name still works, with a warning in development.

### Features

* @nativue/audio, sound playback, microphone recording and the audio mode ([#149](https://github.com/nativue/nativue/issues/149)) ([f8c6d48](https://github.com/nativue/nativue/commit/f8c6d4883f560517be1d1d53e407d305d0276f35))
* @nativue/video, video playback with the system's controls, fullscreen and picture in picture ([#148](https://github.com/nativue/nativue/issues/148)) ([70ac8f5](https://github.com/nativue/nativue/commit/70ac8f5b511b8803db6bdc52306a0250479a726e))
* &lt;Drawer&gt; navigator, its panel customizable whole, nested drawers by id ([#129](https://github.com/nativue/nativue/issues/129)) ([d81e5ec](https://github.com/nativue/nativue/commit/d81e5ec97775dadee4fad5005153a3b10243cdea))
* &lt;TopTabs&gt;, tabs across the top over pages swiped side by side ([#144](https://github.com/nativue/nativue/issues/144)) ([312c49b](https://github.com/nativue/nativue/commit/312c49bba714afcdec93bc79924748185ec987c8))
* a JavaScript debugger, Chrome DevTools attached to Hermes on iOS and Android ([#151](https://github.com/nativue/nativue/issues/151)) ([85a30bb](https://github.com/nativue/nativue/commit/85a30bbd76749f2df4df780f1c3437fcdefdb673))
* Alert.alert, the system's alert ([#132](https://github.com/nativue/nativue/issues/132)) ([bbd6de9](https://github.com/nativue/nativue/commit/bbd6de9351a7b66a8606b356b9ca6f7f53de919a))
* **cli:** i and a in the dev server build and open the app, and a clearer header ([#147](https://github.com/nativue/nativue/issues/147)) ([21bdcd3](https://github.com/nativue/nativue/commit/21bdcd36a5a7fa87f3a43de6fff506e3be042a94))
* **cli:** j in the dev server opens DevTools on the connected apps ([#156](https://github.com/nativue/nativue/issues/156)) ([746fe3e](https://github.com/nativue/nativue/commit/746fe3e3ee7a23fe3d105f937bb56a745e0bc7d1))
* **cli:** point error stacks in DevTools at the source files ([#158](https://github.com/nativue/nativue/issues/158)) ([2ba68cc](https://github.com/nativue/nativue/commit/2ba68cc68a15eb5e93e5debe2f8014c1ec72d711))
* custom header through the header screen option or &lt;Stack&gt;' header slot ([#125](https://github.com/nativue/nativue/issues/125)) ([d93a28e](https://github.com/nativue/nativue/commit/d93a28efc7b46ce5cd66405c6cf72c7616f57d3c))
* custom tab bar through &lt;Tabs&gt;' tabBar slot or prop ([#123](https://github.com/nativue/nativue/issues/123)) ([753b153](https://github.com/nativue/nativue/commit/753b1531796cb6b446672929e71701f4b239ab11))
* headerSearchBar, a search bar in the native header ([#139](https://github.com/nativue/nativue/issues/139)) ([15195a3](https://github.com/nativue/nativue/commit/15195a30490e9d6be292e365de4b1b6ec48c1ab6))
* scrollTo and scrollToEnd on ScrollView, and scrollToIndex on FlatList ([#145](https://github.com/nativue/nativue/issues/145)) ([5d05be3](https://github.com/nativue/nativue/commit/5d05be3ce03d05644c7d430e786e12bea2da404b))
* sheetDetents, a formSheet's heights to stop at and drag between ([#136](https://github.com/nativue/nativue/issues/136)) ([84003ec](https://github.com/nativue/nativue/commit/84003ec6bd956bcddb5c0f6158c69432680ff038))
* the animation screen option, how a screen comes in and goes out ([#141](https://github.com/nativue/nativue/issues/141)) ([3b1325d](https://github.com/nativue/nativue/commit/3b1325d61d82897e87b064bd632ed511f6e1edd3))
* typed routes, hrefs as objects, and Link to external URLs ([#143](https://github.com/nativue/nativue/issues/143)) ([6c0a110](https://github.com/nativue/nativue/commit/6c0a1102761534d3f20a92f73749149e5eb14e82))
* useParams and router.setParams, a reactive usePathname, useSegments ([#142](https://github.com/nativue/nativue/issues/142)) ([2caa170](https://github.com/nativue/nativue/commit/2caa1701c4092c6212d814508008d961725af970))
* usePreventRemove, to ask before leaving a screen with unsaved changes ([#133](https://github.com/nativue/nativue/issues/133)) ([1f721c2](https://github.com/nativue/nativue/commit/1f721c20376167594583e06995589189431b607a))


### Bug Fixes

* **android:** draw the header's built-in icons with Material Symbols ([#140](https://github.com/nativue/nativue/issues/140)) ([d526304](https://github.com/nativue/nativue/commit/d526304f9e9cd5e53446cead3323d9a89839618b))
* build without warnings on iOS and Android ([#146](https://github.com/nativue/nativue/issues/146)) ([c09088e](https://github.com/nativue/nativue/commit/c09088e7a7477f1d9418a889537d15ef59c74284))
* clear() empties a TextInput's model right away, and a value set in the same tick wins ([#127](https://github.com/nativue/nativue/issues/127)) ([e1c3232](https://github.com/nativue/nativue/commit/e1c3232764cef925215456078bb05aa80e74fe13))
* **cli:** ctrl+c stops the dev server without npm reporting a failure ([#153](https://github.com/nativue/nativue/issues/153)) ([02bb471](https://github.com/nativue/nativue/commit/02bb4716d74849542027d7da481156f960101f02))
* **ios:** build without the capture warnings scrollTo brought ([#150](https://github.com/nativue/nativue/issues/150)) ([632ac25](https://github.com/nativue/nativue/commit/632ac254a0a0b5efcc27734e84386016afa8c084))
* **ios:** close a modal with an alert over it, the alert first ([#134](https://github.com/nativue/nativue/issues/134)) ([575908d](https://github.com/nativue/nativue/commit/575908d8a2543ab64d1192ef512839a6a12e50d1))
* keep a static style on &lt;StatusBar&gt; as its style, not parsed CSS ([#126](https://github.com/nativue/nativue/issues/126)) ([b9f3c33](https://github.com/nativue/nativue/commit/b9f3c3359fb04857ac7354223d65468b5663d1ff))
* open the deep link that launches the app, also across the dev server's reload ([#137](https://github.com/nativue/nativue/issues/137)) ([22fbf88](https://github.com/nativue/nativue/commit/22fbf88827cbf1e449c2f73c81a3a9a69ad152d3))
* show unhandled promise rejections on the error screen ([#135](https://github.com/nativue/nativue/issues/135)) ([c354ebf](https://github.com/nativue/nativue/commit/c354ebfc4e74136ff507fd7437a1a5a3e025b848))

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
