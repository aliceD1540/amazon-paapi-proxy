# Amazon PAAPI Proxy on Cloudflare

## 概要

Amazon Product Advertising API (PAAPI) を利用して、商品情報を取得するプロキシのCloudflare版です。

## 動作環境

Cloudflare Worker

紹介したい製品の情報はD1やKVではなく、Cloudflare Pagesに置いたJSONファイルから取得する想定です。

## 処理の流れ

1. クライアントから「取得したい件数」を受け取る
2. JSONファイルからオススメ製品のASINを取得する
3. Amazon PAAPIにリクエストを送信し、商品情報を取得
4. 取得した商品情報をクライアントに返却する

## PAAPIで取得する情報

- 製品名
- 価格
- 画像URL

### オススメ製品のJSON形式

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

### 最終的なレスポンス

```json
{
  "items": [
	{
	  "asin": "B000000000",
	  "title": "エナジードリンク24本セット",
	  "price": "2000",
	  "image_url": "https://example.com/images/B000000000.jpg",
	  "comment": "定期的に買ってます"
	},
	{
	  "asin": "B000000001",
	  "title": "ゲーミングマウス",
	  "price": "5000",
	  "image_url": "https://example.com/images/B000000001.jpg",
	  "comment": "PC周辺機器のド定番"
	}
  ]
}
```