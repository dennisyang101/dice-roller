# 骰子投擲器

可在瀏覽器中自由組合並投擲標準 RPG 骰子的 3D 小工具。

## 功能

- 支援 D4、D6、D8、D12、D20；D4 讀取最上方頂點旁的數字
- 可混合不同骰型與數量，例如 `1 × D20 + 2 × D6`
- 顯示 3D 滾動與碰撞過程
- 顯示總點數；展開計算過程可查看各骰型的每顆點數與小計（同型骰跨組彙整）
- 一次最多投擲 20 顆骰子
- 響應式介面，可在桌面與手機瀏覽器使用

## 開始使用

需要 Node.js 20.19 以上版本。

```bash
npm install
npm run dev
```

開啟終端顯示的本機網址。

## 驗證

```bash
npm test
npm run build
```

安裝 Chrome 並使用 Node.js 22 以上，可在 build 後執行 `npm run test:browser`，驗證手機視窗中投擲完成後可直接看到總點數。Chrome 不在預設位置時，可用 `CHROME` 指定執行檔。

## Android

Android 版使用 Capacitor 重用相同的網頁介面，支援 Android 7（API 24）以上版本，package ID 為 `app.diceroller.mobile`。

準備好 JDK 21 與 Android SDK 36 後執行：

```bash
npm run android:sync
cd android
./gradlew assembleDebug
```

APK 會產生在 `android/app/build/outputs/apk/debug/app-debug.apk`。

## 技術

- 原生 JavaScript、HTML、CSS
- Vite
- Capacitor（Android）
- `aether-dice@0.3.0` 提供 3D 骰型與物理模擬；點數由瀏覽器的加密亂數產生
