# Copilot Web Relay

GitHub Copilot SDK を使って、ブラウザ上で動作する AI チャット Web アプリケーションです。

## 構成

- `server/` — Node.js + Express + WebSocket + `@github/copilot-sdk`
- `client/` — React + TypeScript + Vite（Markdown レンダリング対応）

## セットアップ

```bash
npm run install:all
```

## 開発サーバーの起動

バックエンド (ws://localhost:3001) とフロントエンド (http://localhost:5173) を同時に起動します:

```bash
npm run dev
```

ブラウザで `http://localhost:5173` を開いてチャットを試してください。

## 使用モデル

- モデル: `gpt-5`
- `onPermissionRequest`: `approveAll`
- ストリーミング: `assistant.message_delta` を WebSocket で中継
- 完了通知: `session.idle`
