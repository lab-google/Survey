# 問卷所前端

React + Vite 靜態前端，部署至 GitHub Pages；資料與權限由 Google Apps Script API 處理。

## 本機開發

1. 在 `.env` 設定 `VITE_GAS_API_URL`。
2. 執行 `npm install`。
3. 執行 `npm run dev`。

## 建置與檢查

```bash
npm run lint
npm run build
```

推送至 `lab-google/Survey` 的 `main` 後，GitHub Actions 會建置並部署到 <https://lab-google.github.io/Survey/>。

## 後端部署

Windows 可在專案根目錄執行 `deploy.bat` 推送 GitHub Pages 更新。前端繼續使用既有 Google Apps Script Web App；本機可透過未納入版本控制的 `frontend/.env` 覆寫 `VITE_GAS_API_URL`。

`deploy.bat --backend` 使用本機 clasp 授權單獨更新 Apps Script。此指令會以本機 `backend` 取代 Apps Script 專案原始碼，執行前請先同步線上版本。

全新安裝時，先在 Apps Script 專案設定加入 `INITIAL_ADMIN_PASSWORD`，再執行 `initializeSystem()`。既有安裝可從 Apps Script 專案設定更新 `FRONTEND_URL`，讓新建問卷網址及密碼重設信使用新站址。
