# amazon-paapi-proxy

Cloudflare Workers 上で Amazon Product Advertising API (PAAPI) を呼び出し、Cloudflare Pages に置いた JSON のおすすめ ASIN 一覧と結合して返すプロキシです。

## できること

- クライアントから取得件数 (`count`) を受け取る
- 外部 JSON からおすすめ商品の ASIN とコメントを取得する
- PAAPI の `GetItems` を呼び出して商品情報を取得する
- `title` / `price` / `image_url` と `comment` をまとめて返す

## エンドポイント

- `GET /health`
  - ヘルスチェック
- `GET /api/recommendations?count=2`
  - 件数指定で商品情報を取得
- `POST /api/recommendations`
  - JSON ボディで件数指定
  - 例: `{ "count": 2 }`

`count` は 1 から 10 の整数です。

## レスポンス例

```json
{
  "items": [
    {
      "asin": "B000000000",
      "title": "エナジードリンク24本セット",
      "price": "2000",
      "image_url": "https://example.com/images/B000000000.jpg",
      "comment": "定期的に買ってます"
    }
  ]
}
```

## セットアップ

1. 依存関係をインストール

```bash
npm install
```

2. シークレットと変数を設定

```bash
wrangler secret put PAAPI_ACCESS_KEY
wrangler secret put PAAPI_SECRET_KEY
wrangler secret put PAAPI_PARTNER_TAG
```

`wrangler.jsonc` に平文で書かず、機密情報は必ず `wrangler secret` を使ってください。

3. 非機密な環境変数を設定

`wrangler.jsonc` の `vars` またはダッシュボードで以下を設定します。

- `RECOMMENDED_ITEMS_URL`: Cloudflare Pages に置いた JSON の公開 URL
- `PAAPI_ENDPOINT` (任意): 既定値 `https://webservices.amazon.co.jp/paapi5/getitems`
- `PAAPI_HOST` (任意): 既定値 `webservices.amazon.co.jp`
- `PAAPI_REGION` (任意): 既定値 `us-west-2`
- `PAAPI_MARKETPLACE` (任意): 既定値 `www.amazon.co.jp`

## ローカル実行

```bash
npm run dev
```

## デプロイ

```bash
npm run deploy
```

## おすすめ JSON 形式

```json
{
  "recommended_items": [
    {
      "asin": "B000000000",
      "comment": "定期的に買ってます"
    },
    {
      "asin": "B000000001",
      "comment": "PC周辺機器の定番"
    }
  ]
}
```

## トラブルシューティング

- `missing_env_*`
  - 必須環境変数またはシークレットが未設定です。
- `failed_to_fetch_recommended_items`
  - `RECOMMENDED_ITEMS_URL` が不正、または取得先が 200 を返していません。
- `paapi_request_failed`
  - PAAPI 認証情報、パートナータグ、署名、マーケットプレイス設定を確認してください。
