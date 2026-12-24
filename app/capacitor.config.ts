import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.mywardrobe.app',
  appName: 'my-wardrobe',
  webDir: 'dist',
  // Android 使用 https://localhost，iOS 使用 capacitor://localhost
  // 两个来源都要加入 CloudBase 控制台「安全配置」的允许来源，否则 SDK 请求被拒
  server: {
    androidScheme: 'https',
  },
  android: {
    allowMixedContent: false,
  },
  ios: {
    scheme: 'capacitor',
  },
}

export default config
