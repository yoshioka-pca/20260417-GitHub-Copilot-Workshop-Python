# ポモドーロタイマー Webアプリケーション アーキテクチャ

## 技術スタック

- **バックエンド**: Flask (Python)
- **フロントエンド**: HTML / CSS / JavaScript

## ディレクトリ構成

```
1.pomodoro/
├── app.py                 # アプリケーションファクトリ（ルーティング）
├── config.py              # 設定値の一元管理
├── static/
│   ├── css/
│   │   └── style.css      # スタイルシート
│   └── js/
│       ├── timer.js       # タイマーの純粋ロジック（DOM非依存）
│       └── ui.js          # DOM操作・イベントバインド
├── templates/
│   └── index.html         # メインページテンプレート
└── tests/
    ├── test_app.py        # Flask ルートのテスト
    └── test_timer.js      # JS タイマーロジックのテスト（任意）
```

## 設計方針

### バックエンド（Flask）— 最小限の役割

- `app.py` は **ページ配信のみ** を担当する
- タイマーのカウントダウンはブラウザ側（JavaScript）で完結させる
- サーバーサイドにタイマー状態を持たせない

#### エンドポイント

| メソッド | パス | 説明 |
|---|---|---|
| GET | `/` | `index.html` を返す |

#### Application Factory パターン

テスト時にアプリの設定変更や再生成を容易にするため、`create_app()` 関数でアプリインスタンスを生成する。

```python
# app.py
from flask import Flask, render_template

def create_app(config=None):
    app = Flask(__name__)
    if config:
        app.config.update(config)

    @app.route("/")
    def index():
        return render_template("index.html")

    return app

if __name__ == "__main__":
    app = create_app()
    app.run(debug=True)
```

### フロントエンド — ロジックとDOMの分離

タイマーロジックをDOM操作と分離し、ユニットテストをしやすくする。

#### `timer.js` — 純粋ロジック層（DOM非依存）

- `PomodoroTimer` クラスとして実装
- コンストラクタで設定値とコールバックを注入可能にする
- `tick()` メソッドを外部から呼び出し可能にし、`setInterval` に依存しないテストを実現

```javascript
class PomodoroTimer {
    constructor(options = {}) {
        this.durations = {
            work: options.workDuration ?? 25 * 60,
            shortBreak: options.shortBreakDuration ?? 5 * 60,
            longBreak: options.longBreakDuration ?? 15 * 60,
        };
        this.mode = "work";
        this.timeRemaining = this.durations.work;
        this.isRunning = false;
        this.onTick = options.onTick ?? (() => {});
        this.onComplete = options.onComplete ?? (() => {});
    }

    start() { /* setInterval で tick() を呼ぶ */ }
    pause() { /* clearInterval で一時停止 */ }
    reset() { /* 現在のモードの初期値にリセット */ }
    switchMode(mode) { /* 作業↔休憩の切り替え */ }
    tick() { /* 1秒減算、0になったら onComplete を呼ぶ */ }
}
```

#### `ui.js` — DOM操作層（薄い層）

- `PomodoroTimer` のインスタンスを生成し、DOM要素とイベントをバインドする
- ユニットテストの対象外とし、E2Eテストで検証する

### 設定値の外出し

マジックナンバーを排除し、設定を `config.py` に一元管理する。

```python
# config.py
POMODORO_DEFAULTS = {
    "work_duration": 25 * 60,
    "short_break_duration": 5 * 60,
    "long_break_duration": 15 * 60,
}
```

テンプレートに渡すことで JS 側でも利用可能にする。

## デフォルト時間設定

| モード | 時間 |
|---|---|
| 作業 (Work) | 25分 |
| 短い休憩 (Short Break) | 5分 |
| 長い休憩 (Long Break) | 15分 |

## データフロー

```
[ユーザー操作] → [JS イベントハンドラ (ui.js)]
                      ↓
              [タイマー状態更新 (timer.js)]
                      ↓
              [コールバック経由で DOM 更新 (ui.js)]
                      ↓
              [タイマー終了 → 通知 + モード切替提案]
```

## テスト戦略

### バックエンド（pytest）

- `create_app({"TESTING": True})` でテスト用アプリを生成
- `app.test_client()` を使ったルートの検証

```python
# tests/test_app.py
import pytest
from app import create_app

@pytest.fixture
def client():
    app = create_app({"TESTING": True})
    return app.test_client()

def test_index_returns_200(client):
    response = client.get("/")
    assert response.status_code == 200
```

### フロントエンド

- `timer.js` の `PomodoroTimer` クラスはDOM非依存のため、ブラウザなしでテスト可能
- コールバック (`onTick`, `onComplete`) をモックして呼び出しを検証
- `tick()` を手動で呼び出してタイマーの状態遷移をテスト
- `ui.js` は E2E テスト（Selenium 等）で検証

### テスタビリティのポイント

| 手法 | 効果 |
|---|---|
| Application Factory | テストごとに独立したアプリインスタンスを生成可能 |
| コンストラクタで設定注入 | テスト時に短い時間値を渡せる |
| コールバック注入 | DOM不要でモックによる検証が可能 |
| `tick()` の切り出し | `setInterval` に依存しないテストが可能 |
| ロジックとDOMの分離 | 純粋ロジックのユニットテストが容易 |

## UI 設計メモ

- CSS でモードごとの視覚変化（作業中は赤系、休憩中は緑/青系など）
- レスポンシブ対応（`viewport` 設定と柔軟なレイアウト）
- タイマー終了時の音声通知・ブラウザ通知
