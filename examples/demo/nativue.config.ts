import { defineConfig } from '@nativue/core/config'
import location from '@nativue/location/plugin'
import maps from '@nativue/maps/plugin'
import tailwind from '@nativue/tailwind'
import video from '@nativue/video/plugin'

export default defineConfig({
  name: 'Demo',
  scheme: 'nativue',
  ios: { bundleIdentifier: 'dev.nativue.app' },
  android: { package: 'dev.nativue.app' },
  plugins: [
    tailwind(),
    location({ background: true }),
    maps({ provider: { android: '@nativue/maps-maplibre' } }),
    video({ pictureInPicture: true }),
  ],
})
